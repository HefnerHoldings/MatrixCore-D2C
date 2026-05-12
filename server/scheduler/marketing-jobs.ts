import { db } from "../db";
import { eq, gte, and, sql } from "drizzle-orm";
import { adPlatformConnections, adLevelPerformance, adOptimizationReports, portalAlerts, alertEvents, portalUsers, adCampaigns, adCreativeVariants, adSpend, inboxSignals } from "@shared/schema";
import { logger } from "../logger";

let lastAdSyncHour: number | null = null;
const AD_SYNC_HOURS = [7, 12, 19];
let lastDemographicSyncDate: string | null = null;
let lastWeeklyReportKey: string | null = null;

export async function processAdSync(force: boolean = false): Promise<{ synced: string[]; errors: string[] }> {
  const synced: string[] = [];
  const errors: string[] = [];

  try {
    const now = new Date();
    const norwayHour = parseInt(now.toLocaleString("en-US", { timeZone: "Europe/Oslo", hour: "numeric", hour12: false }));

    if (!force) {
      if (!AD_SYNC_HOURS.includes(norwayHour)) return { synced, errors };
      if (lastAdSyncHour === norwayHour) return { synced, errors };
    }

    const connections = await db.select().from(adPlatformConnections).where(eq(adPlatformConnections.status, "connected"));
    if (connections.length === 0) return { synced, errors };

    logger.info("AdSync", `Starting ad data sync for ${connections.length} platform(s)`);

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);

    for (const conn of connections) {
      const consecutiveErrors = conn.consecutiveErrors || 0;

      // Skip platforms with too many consecutive auth failures — avoids log spam
      // while token is revoked. Re-enable by resetting consecutiveErrors in DB.
      if (consecutiveErrors >= 5) {
        if (consecutiveErrors === 5 || consecutiveErrors % 50 === 0) {
          logger.warn("AdSync", `${conn.platform}: skipping — ${consecutiveErrors} consecutive failures (token likely revoked). Reconnect in admin settings to re-enable.`);
        }
        continue;
      }

      const syncStart = Date.now();
      try {
        logger.info("AdSync", `${conn.platform}: starting sync`, { accountId: conn.accountId || "env", consecutiveErrors });

        if (conn.platform === "google") {
          const { syncGoogleAdsData } = await import("../google-ads");
          await syncGoogleAdsData(yesterday, today);
          synced.push("google");
        } else if (conn.platform === "meta") {
          if (!conn.accessToken) {
            throw new Error("Meta access token is missing from DB connection. Re-connect Meta Ads in admin settings.");
          }
          const { syncMetaAdsData } = await import("../meta-ads");
          await syncMetaAdsData(conn.accountId || "", conn.accessToken, yesterday, today);
          synced.push("meta");
        }

        const elapsed = Date.now() - syncStart;
        await db.update(adPlatformConnections)
          .set({
            lastSyncAt: now,
            lastSuccessfulSync: now,
            consecutiveErrors: 0,
            syncError: null,
            updatedAt: now,
          })
          .where(eq(adPlatformConnections.id, conn.id));

        logger.info("AdSync", `${conn.platform} sync complete in ${elapsed}ms`);
      } catch (err: any) {
        const errorMsg = err?.message || "Unknown error";
        const elapsed = Date.now() - syncStart;
        errors.push(`${conn.platform}: ${errorMsg}`);
        logger.error("AdSync", `${conn.platform} sync FAILED after ${elapsed}ms`, { error: errorMsg });

        const newErrors = (conn.consecutiveErrors || 0) + 1;
        await db.update(adPlatformConnections)
          .set({
            lastSyncAt: now,
            consecutiveErrors: newErrors,
            syncError: errorMsg,
            updatedAt: now,
          })
          .where(eq(adPlatformConnections.id, conn.id));

        if (newErrors >= 3) {
          logger.error("AdSync", `${conn.platform}: ${newErrors} consecutive failures — triggering alert`);
          try {
            const { sendAdSyncErrorEmail } = await import("../email");
            await sendAdSyncErrorEmail(conn.platform, errorMsg, newErrors);
          } catch (emailErr) {
            logger.error("AdSync", "Failed to send error email", { error: emailErr instanceof Error ? emailErr.message : String(emailErr) });
          }
        }
      }
    }

    if (!force) lastAdSyncHour = norwayHour;
    logger.info("AdSync", `Done. Synced: ${synced.join(", ") || "none"}. Errors: ${errors.join(", ") || "none"}`);

    // Task #2133 — Etter at den per-plattform read-side syncen er ferdig,
    // pull tilbake `effective_status` (Meta) / `ad_group_ad.status` (Google)
    // for hver publisert kreativ og overskriv `adCreatives.publishStatus`
    // deterministisk. Dette sikrer at admin-pillen ("Pause"/"Aktiv"/…)
    // reflekterer eksterne endringer som ble gjort direkte i Ads Manager.
    // Vi respekterer 20-min-guarden i status-jobben (force=false) så vi
    // ikke dobler opp pollingen mot Meta/Google når quick-tikken nettopp
    // har polled — read-side syncen er en sikkerhets-trigger, ikke en
    // erstatning.
    try {
      const { processAdPublishStatusSync } = await import("./ad-publish-status-sync");
      const statusResult = await processAdPublishStatusSync(false);
      if (statusResult.checked > 0) {
        logger.info(
          "AdSync",
          `Publish-status-sync: sjekket ${statusResult.checked}, oppdaterte ${statusResult.updated} (${statusResult.rejected} avvist), ${statusResult.errors} feil.`,
        );
      }
    } catch (err) {
      logger.warn("AdSync", "Publish-status-sync feilet etter read-side sync", {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  } catch (error) {
    logger.error("AdSync", "Fatal error", { error: error instanceof Error ? error.message : String(error) });
  }

  return { synced, errors };
}

let lastAdDataReminderDate: string | null = null;

export async function processAdDataReminders(): Promise<void> {
  try {
    const now = new Date();
    const todayStr = now.toISOString().split("T")[0];
    if (lastAdDataReminderDate === todayStr) return;

    const norwayHour = parseInt(now.toLocaleString("en-US", { timeZone: "Europe/Oslo", hour: "numeric", hour12: false }));
    if (norwayHour < 9 || norwayHour > 11) return;

    const platforms = ["meta", "google", "tiktok", "snapchat"];
    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);

    const stalePlatforms: string[] = [];

    for (const platform of platforms) {
      const latest = await db.select({
        maxDate: sql<string>`MAX(DATE(${adSpend.date}))`,
      }).from(adSpend)
        .where(eq(adSpend.platform, platform));

      const maxDate = latest[0]?.maxDate;
      if (!maxDate) continue;

      const lastDate = new Date(maxDate);
      if (lastDate < sevenDaysAgo) {
        const platformLabels: Record<string, string> = {
          meta: "Facebook/Meta Ads",
          google: "Google Ads",
          tiktok: "TikTok Ads",
          snapchat: "Snapchat Ads",
        };
        stalePlatforms.push(platformLabels[platform] || platform);
      }
    }

    if (stalePlatforms.length > 0) {
      const { createAdminNotification } = await import("../notifications");
      await createAdminNotification(
        "ad_data_reminder",
        "Manglende annonsedata",
        `Følgende plattformer har ikke hatt oppdatering på 7+ dager: ${stalePlatforms.join(", ")}. Rapportér ukesdata via Smart rapportering.`,
        "/admin?tab=marketing",
      );
      logger.info("AdDataReminder", `Sent reminder for: ${stalePlatforms.join(", ")}`);
    }

    lastAdDataReminderDate = todayStr;
  } catch (error) {
    logger.error("AdDataReminder", "Error processing reminders", { error: error instanceof Error ? error.message : String(error) });
  }
}

let lastAdOptimizationRun: string | null = null;

export async function processWeeklyAdOptimization(): Promise<void> {
  try {
    const now = new Date();
    const dayOfWeek = now.getDay();
    if (dayOfWeek !== 1) return;

    const norwayHour = parseInt(now.toLocaleString("en-US", { timeZone: "Europe/Oslo", hour: "numeric", hour12: false }));
    if (norwayHour < 8 || norwayHour > 10) return;

    const todayStr = now.toISOString().split("T")[0];
    if (lastAdOptimizationRun === todayStr) return;

    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

    const allAds = await db.select().from(adLevelPerformance)
      .where(gte(adLevelPerformance.date, thirtyDaysAgo));

    if (allAds.length < 3) {
      logger.info("Scheduler", "Weekly ad optimization: not enough ad data yet");
      return;
    }

    logger.info("Scheduler", "Generating weekly ad optimization report...");

    const sorted = [...allAds].sort((a, b) => parseFloat(String(b.roas || "0")) - parseFloat(String(a.roas || "0")));
    const topAds = sorted.slice(0, 5);
    const bottomAds = sorted.filter(a => (a.spend || 0) > 100).slice(-5);

    const { generateAdOptimization } = await import("../anthropic");
    const report = await generateAdOptimization(topAds, bottomAds);

    await db.insert(adOptimizationReports).values({
      reportJson: report,
      periodStart: thirtyDaysAgo,
      periodEnd: now,
    });

    lastAdOptimizationRun = todayStr;

    logger.info("Scheduler", "Weekly ad optimization report generated");
  } catch (error) {
    logger.error("Scheduler", "Weekly ad optimization error", { error: error instanceof Error ? error.message : String(error) });
  }
}

export async function processAdmarketSync(): Promise<void> {
  try {
    const now = new Date();
    const norwayHour = parseInt(now.toLocaleString("en-US", { timeZone: "Europe/Oslo", hour: "numeric", hour12: false }));

    if (norwayHour < 7 || norwayHour > 10) return;

    const todayStr = now.toISOString().split("T")[0];

    const { storage } = await import("../storage");
    const latestSync = await storage.getLatestAdmarketSync();
    if (latestSync && latestSync.createdAt) {
      const lastSyncDate = new Date(latestSync.createdAt).toISOString().split("T")[0];
      if (lastSyncDate === todayStr) return;
    }

    const hasCredentials = process.env.ADMARKET_USERNAME && process.env.ADMARKET_PASSWORD;
    if (!hasCredentials) return;

    logger.info("AdmarketSync", "Starting daily admarket.no data sync...");

    const { scrapeAdmarketData } = await import("../admarket-scraper");
    const result = await scrapeAdmarketData();

    if (!result.success) {
      logger.error("AdmarketSync", "Scraping failed", { error: result.error });
      await storage.createAdmarketSyncLog({
        status: "failed",
        errorMessage: result.error || "Ukjent feil",
        campaignsFound: 0,
        campaignsMatched: 0,
        snapshotsCreated: 0,
      });

      try {
        const { sendAdSyncErrorEmail } = await import("../email");
        await sendAdSyncErrorEmail("admarket/vg", result.error || "Ukjent feil", 1);
      } catch (err) {
        logger.warn("AdmarketSync", "Failed to send error notification email", { error: err instanceof Error ? err.message : String(err) });
      }

      return;
    }

    const campaigns = await storage.getAdCampaigns();
    const vgCampaigns = campaigns.filter(c => c.platform === "vg");
    let matched = 0;
    let snapshotsCreated = 0;

    for (const scraped of result.campaigns) {
      const normalizedScrapedName = scraped.campaignName.toLowerCase().replace(/[^a-z0-9æøå]+/g, " ").trim();

      const matchedCampaign = vgCampaigns.find(c => {
        const normalizedName = c.name.toLowerCase().replace(/[^a-z0-9æøå]+/g, " ").trim();
        return normalizedName.includes(normalizedScrapedName) ||
               normalizedScrapedName.includes(normalizedName) ||
               normalizedName === normalizedScrapedName;
      });

      if (matchedCampaign) {
        matched++;
        const variants = await storage.getAdVariantsByCampaign(matchedCampaign.id);
        const targetVariant = variants[0];
        if (targetVariant) {
          const existingSnapshots = await storage.getPerformanceSnapshotsByPlatform("vg", 1);
          const alreadySynced = existingSnapshots.some(s =>
            s.variantId === targetVariant.id &&
            s.date.toISOString().split("T")[0] === todayStr
          );

          if (!alreadySynced) {
            const ctr = scraped.impressions > 0
              ? ((scraped.clicks / scraped.impressions) * 100).toFixed(2)
              : "0";

            await storage.createPerformanceSnapshot({
              variantId: targetVariant.id,
              platform: "vg",
              date: new Date(),
              impressions: scraped.impressions,
              clicks: scraped.clicks,
              spend: scraped.spend,
              ctr,
              conversions: 0,
              revenue: 0,
              cpa: 0,
              roas: "0",
            });
            snapshotsCreated++;

            await storage.updateAdVariant(targetVariant.id, {
              impressions: scraped.impressions,
              clicks: scraped.clicks,
              spend: scraped.spend,
              ctr,
            });
          }
        }
      }
    }

    await storage.createAdmarketSyncLog({
      status: "completed",
      campaignsFound: result.campaigns.length,
      campaignsMatched: matched,
      snapshotsCreated,
      syncData: {
        scrapedAt: result.scrapedAt,
        campaigns: result.campaigns.map(c => ({
          campaignName: c.campaignName,
          impressions: c.impressions,
          clicks: c.clicks,
          ctr: c.ctr,
          spend: c.spend,
          periodStart: c.periodStart,
          periodEnd: c.periodEnd,
        })),
      },
    });

    logger.info("AdmarketSync", `Done. Found ${result.campaigns.length} campaigns, matched ${matched}, created ${snapshotsCreated} snapshots`);
  } catch (error) {
    logger.error("AdmarketSync", "Fatal error", { error: error instanceof Error ? error.message : String(error) });
  }
}

let lastPortalAlertHour: number | null = null;

export async function processPortalAlerts(): Promise<void> {
  try {
    const now = new Date();
    const norwayHour = parseInt(now.toLocaleString("en-US", { timeZone: "Europe/Oslo", hour: "numeric", hour12: false }));
    if (lastPortalAlertHour === norwayHour) return;

    const activeAlerts = await db.select().from(portalAlerts)
      .where(eq(portalAlerts.active, true));

    if (activeAlerts.length === 0) return;

    logger.info("PortalAlerts", `Evaluating ${activeAlerts.length} alert(s)`);
    let triggered = 0;

    for (const alert of activeAlerts) {
      try {
        if (!alert.campaignId) continue;

        const variants = await db.select().from(adCreativeVariants)
          .where(eq(adCreativeVariants.campaignId, alert.campaignId));

        if (variants.length === 0) continue;

        const totalImpressions = variants.reduce((s, v) => s + (v.impressions || 0), 0);
        const totalClicks = variants.reduce((s, v) => s + (v.clicks || 0), 0);
        const totalSpend = variants.reduce((s, v) => s + (v.spend || 0), 0);
        const totalConversions = variants.reduce((s, v) => s + (v.conversions || 0), 0);
        const totalRevenue = variants.reduce((s, v) => s + (v.revenue || 0), 0);

        let actualValue: number | null = 0;
        switch (alert.kpiType) {
          case "ctr": actualValue = totalImpressions > 0 ? (totalClicks / totalImpressions) * 100 : null; break;
          case "cpa": actualValue = totalConversions > 0 ? totalSpend / totalConversions : null; break;
          case "roas": actualValue = totalSpend > 0 ? totalRevenue / totalSpend : null; break;
          case "spend": actualValue = totalSpend; break;
          case "clicks": actualValue = totalClicks; break;
          case "sales": actualValue = totalConversions; break;
        }

        if (actualValue === null) continue;

        const shouldTrigger = alert.operator === "over"
          ? actualValue > alert.threshold
          : actualValue < alert.threshold;

        if (!shouldTrigger) continue;

        const recentEvent = await db.select().from(alertEvents)
          .where(and(
            eq(alertEvents.alertId, alert.id),
            gte(alertEvents.createdAt, new Date(Date.now() - 6 * 60 * 60 * 1000))
          ))
          .limit(1);

        if (recentEvent.length > 0) continue;

        await db.insert(alertEvents).values({
          alertId: alert.id,
          userId: alert.userId,
          campaignId: alert.campaignId,
          kpiType: alert.kpiType,
          actualValue,
          threshold: alert.threshold,
          operator: alert.operator,
          alertLevel: alert.alertLevel,
        });
        triggered++;

        try {
          const [user] = await db.select().from(portalUsers)
            .where(eq(portalUsers.id, alert.userId)).limit(1);
          const [campaign] = await db.select().from(adCampaigns)
            .where(eq(adCampaigns.id, alert.campaignId)).limit(1);

          if (user && campaign) {
            const { sendPortalAlertEmail } = await import("../email");
            await sendPortalAlertEmail({
              recipientEmail: user.email,
              recipientName: user.name,
              campaignName: campaign.name,
              kpiType: alert.kpiType,
              actualValue: Math.round(actualValue * 100) / 100,
              threshold: alert.threshold,
              operator: alert.operator,
              alertLevel: alert.alertLevel,
            });
          }
        } catch (emailErr) {
          logger.error("PortalAlerts", "Email send error", { error: emailErr instanceof Error ? emailErr.message : String(emailErr) });
        }
      } catch (alertErr) {
        logger.error("PortalAlerts", "Alert evaluation error", { error: alertErr instanceof Error ? alertErr.message : String(alertErr) });
      }
    }

    lastPortalAlertHour = norwayHour;
    if (triggered > 0) {
      logger.info("PortalAlerts", `${triggered} alert(s) triggered`);
    }
  } catch (error) {
    logger.error("PortalAlerts", "Fatal error", { error: error instanceof Error ? error.message : String(error) });
  }
}

// Task #2118 — Budsjett-pacing-alarm.
//
// Kjører hver time. For hver aktive kampanje hvor projisert oppbruks-dato er
// innen 7 dager (`alarm: true`), opprettes en `inboxSignals`-rad i portal-
// alarm-kanalen. Idempotens via `contextKey = pacing:<YYYY-MM-DD>:<campaignId>`
// — én alarm per kampanje per dag (det aktive uniqkt-indekset på
// (type, context_key) hindrer duplikater så lenge raden ikke er dismisset).
let lastPacingAlertHour: number | null = null;

export async function processBudgetPacingAlerts(): Promise<void> {
  try {
    const now = new Date();
    const norwayHour = parseInt(now.toLocaleString("en-US", { timeZone: "Europe/Oslo", hour: "numeric", hour12: false }));
    if (lastPacingAlertHour === norwayHour) return;

    const { calculateBudgetPacing } = await import("../services/budget-pacing");
    const summary = await calculateBudgetPacing();
    const dayKey = now.toISOString().slice(0, 10);
    let opened = 0;

    for (const c of summary.campaigns) {
      if (!c.alarm) continue;
      const days = c.daysRemaining ?? 0;
      const severity = days <= 2 ? "crit" : "warn";
      const projectedDate = c.projectedExhaustion
        ? new Date(c.projectedExhaustion).toLocaleDateString("nb-NO", { day: "numeric", month: "short" })
        : "snart";
      try {
        await db.insert(inboxSignals).values({
          type: "budget_pacing_burnout",
          severity,
          title: `Budsjett tomt om ${days.toFixed(1)} dager — ${c.name}`,
          body: `Med snittforbruk kr ${Math.round(c.dailyRate)} per dag rekker budsjettet til ca. ${projectedDate}. Gjenstår kr ${Math.round(c.remainingBudget)} av kr ${Math.round(c.budget)}.`,
          entityIds: [c.campaignId],
          contextKey: `pacing:${dayKey}:${c.campaignId}`,
          context: {
            campaignId: c.campaignId,
            campaignName: c.name,
            platform: c.platform,
            dailyRate: c.dailyRate,
            daysRemaining: c.daysRemaining,
            projectedExhaustion: c.projectedExhaustion,
            remainingBudget: c.remainingBudget,
            budget: c.budget,
          },
          generatedBy: "rule",
        }).onConflictDoNothing();
        opened++;
      } catch (insertErr) {
        logger.warn("BudgetPacing", "Inbox signal insert failed", { error: insertErr instanceof Error ? insertErr.message : String(insertErr), campaignId: c.campaignId });
      }
    }

    lastPacingAlertHour = norwayHour;
    if (opened > 0) {
      logger.info("BudgetPacing", `${opened} pacing-alarm(er) skrevet til inbox`);
    }
  } catch (error) {
    logger.error("BudgetPacing", "Fatal error", { error: error instanceof Error ? error.message : String(error) });
  }
}

export async function processMarketingAiScheduledJobs(): Promise<void> {
  try {
    const now = new Date();
    const dayOfWeek = now.getDay();
    const hour = now.getHours();
    const todayStr = now.toISOString().split("T")[0];

    if (lastDemographicSyncDate && lastDemographicSyncDate !== todayStr) {
      lastDemographicSyncDate = null;
    }

    if (dayOfWeek === 0 && hour >= 5 && hour <= 7) {
      logger.info("Scheduler", "Running weekly AI strategy review (Sunday)");
      try {
        const { runWeeklyStrategyReview } = await import("../marketing-strategist");
        const result = await runWeeklyStrategyReview();
        logger.info("Scheduler", `AI strategy review: ${result.knowledgeEntries} entries, ${result.proposals} proposals`);
      } catch (err) {
        logger.error("Scheduler", "AI strategy review failed", { error: err instanceof Error ? err.message : String(err) });
      }
    }

    if (dayOfWeek === 1 && hour >= 7 && hour <= 9) {
      logger.info("Scheduler", "Running weekly market research (Monday)");
      try {
        const { runMarketResearch } = await import("../marketing-strategist");
        const result = await runMarketResearch();
        logger.info("Scheduler", `Market research: ${result.knowledgeEntries} entries, ${result.proposals} proposals`);
      } catch (err) {
        logger.error("Scheduler", "Market research failed", { error: err instanceof Error ? err.message : String(err) });
      }
    }

    if (hour >= 3 && hour <= 5 && !lastDemographicSyncDate) {
      lastDemographicSyncDate = todayStr;
      logger.info("Scheduler", "Running daily demographic data sync");
      try {
        const { syncGoogleDemographicData, syncMetaDemographicData } = await import("../services/performance-analytics-service");
        const endDate = new Date();
        const startDate = new Date();
        startDate.setDate(startDate.getDate() - 2);

        let googleSynced = 0;
        try { googleSynced = await syncGoogleDemographicData(startDate, endDate); } catch (err) {
          logger.warn("Scheduler", "Google demographic sync failed", { error: err instanceof Error ? err.message : String(err) });
        }

        const { db: dbInstance } = await import("../db");
        const { adPlatformConnections: apc } = await import("@shared/schema");
        const { eq: eqOp } = await import("drizzle-orm");
        const metaConn = await dbInstance.select().from(apc).where(eqOp(apc.platform, "meta")).limit(1);
        let metaSynced = 0;
        if (metaConn.length > 0 && metaConn[0].accessToken) {
          try {
            metaSynced = await syncMetaDemographicData(metaConn[0].accountId || "", metaConn[0].accessToken, startDate, endDate);
          } catch (err) {
            logger.warn("Scheduler", "Meta demographic sync failed", { error: err instanceof Error ? err.message : String(err) });
          }
        }
        logger.info("Scheduler", `Demographic sync: Google=${googleSynced}, Meta=${metaSynced}`);
      } catch (err) {
        logger.error("Scheduler", "Demographic sync failed", { error: err instanceof Error ? err.message : String(err) });
      }
    }

    try {
      await processAutopilotScheduler();
    } catch (err) {
      logger.error("Scheduler", "Autopilot scheduler error", { error: err instanceof Error ? err.message : String(err) });
    }

    const weekKey = `${now.getFullYear()}-W${Math.ceil(((now.getTime() - new Date(now.getFullYear(), 0, 1).getTime()) / 86400000 + new Date(now.getFullYear(), 0, 1).getDay() + 1) / 7)}`;
    if (dayOfWeek === 1 && hour >= 6 && hour <= 8 && lastWeeklyReportKey !== weekKey) {
      lastWeeklyReportKey = weekKey;
      logger.info("Scheduler", "Generating weekly campaign report");
      try {
        const { generateWeeklyCampaignReport } = await import("../services/performance-analytics-service");
        const report = await generateWeeklyCampaignReport();
        logger.info("Scheduler", `Weekly report generated: ${report?.id || "no data"}`);
      } catch (err) {
        logger.error("Scheduler", "Weekly report generation failed", { error: err instanceof Error ? err.message : String(err) });
      }
    }
  } catch (error) {
    logger.error("Scheduler", "Marketing AI scheduled jobs error", { error: error instanceof Error ? error.message : String(error) });
  }
}

let lastAutopilotRunKey: string | null = null;

async function processAutopilotScheduler(): Promise<void> {
  try {
    const { getAutopilotConfig, runAutopilotProduction } = await import("../engines/autopilot-engine");
    const config = await getAutopilotConfig();

    if (!config.enabled) return;

    const now = new Date();
    const norwayDay = parseInt(now.toLocaleString("en-US", { timeZone: "Europe/Oslo", weekday: "narrow" }).length > 0
      ? new Date(now.toLocaleString("en-US", { timeZone: "Europe/Oslo" })).getDay().toString()
      : "0");
    const norwayHour = parseInt(now.toLocaleString("en-US", { timeZone: "Europe/Oslo", hour: "numeric", hour12: false }));

    if (norwayDay !== config.scheduleDayOfWeek) return;
    if (norwayHour < config.scheduleHour || norwayHour > config.scheduleHour + 1) return;

    const weekKey = `autopilot-${now.getFullYear()}-W${Math.ceil(((now.getTime() - new Date(now.getFullYear(), 0, 1).getTime()) / 86400000 + new Date(now.getFullYear(), 0, 1).getDay() + 1) / 7)}`;
    if (lastAutopilotRunKey === weekKey) return;
    lastAutopilotRunKey = weekKey;

    logger.info("Scheduler", "Triggering weekly autopilot production run...");
    await runAutopilotProduction("scheduler");
  } catch (err) {
    logger.error("Scheduler", "Autopilot scheduler error", { error: err instanceof Error ? err.message : String(err) });
  }
}
