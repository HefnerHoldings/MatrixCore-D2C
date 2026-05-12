import type { Express, Request, Response, NextFunction } from "express";
import { requireAdmin } from "../auth";
import { parseDateRange } from "./shared";
import { db } from "../db";
import { adSpend, adPlatformConnections, marketingWebhookKeys, webhookSyncLog, adCampaigns, webhooks, wooSyncLog, emailTemplates } from "@shared/schema";
import { eq, gte, and, or, sql, desc, lte, count, isNull } from "drizzle-orm";
import * as crypto from "crypto";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { logger } from "../logger";
import multer from "multer";

declare module "express" {
  interface Request {
    webhookKeyId?: string;
    webhookKeyPlatform?: string;
  }
}

function hashKey(key: string): string {
  return crypto.createHash("sha256").update(key).digest("hex");
}

async function validateWebhookKey(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Missing or invalid Authorization header. Use: Bearer <api-key>" });
  }

  const providedKey = authHeader.slice(7);
  if (!providedKey || providedKey.length < 16) {
    return res.status(401).json({ error: "Invalid API key format" });
  }

  const providedHash = hashKey(providedKey);

  try {
    const keys = await db.select().from(marketingWebhookKeys)
      .where(eq(marketingWebhookKeys.isActive, true));

    const matchedKey = keys.find(k => {
      try {
        return crypto.timingSafeEqual(
          Buffer.from(k.keyHash, "hex"),
          Buffer.from(providedHash, "hex")
        );
      } catch {
        return false;
      }
    });

    if (!matchedKey) {
      return res.status(401).json({ error: "Invalid API key" });
    }

    await db.update(marketingWebhookKeys)
      .set({
        lastUsedAt: new Date(),
        requestCount: sql`${marketingWebhookKeys.requestCount} + 1`,
      })
      .where(eq(marketingWebhookKeys.id, matchedKey.id));

    req.webhookKeyId = matchedKey.id;
    req.webhookKeyPlatform = matchedKey.platform ?? undefined;
    next();
  } catch (error: unknown) {
    logger.error("MarketingAdmin", "Webhook key validation error", { error: String(error) });
    return res.status(500).json({ error: "Internal authentication error" });
  }
}

const webhookLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 100,
  message: { error: "Too many requests. Max 100 per minute." },
  standardHeaders: true,
  legacyHeaders: false,
});

const adSpendEntrySchema = z.object({
  platform: z.enum(["meta", "google", "tiktok", "snapchat", "pinterest", "linkedin", "twitter"]),
  campaignId: z.string().min(1),
  campaignName: z.string().min(1),
  adsetName: z.string().optional().default(""),
  date: z.string().min(1),
  spend: z.number().min(0),
  impressions: z.number().int().min(0),
  clicks: z.number().int().min(0),
  conversions: z.number().int().min(0).optional().default(0),
  reach: z.number().int().min(0).optional().default(0),
  currency: z.string().optional().default("NOK"),
});

type AdSpendEntry = z.infer<typeof adSpendEntrySchema>;

const webhookPayloadSchema = z.union([
  adSpendEntrySchema,
  z.object({ entries: z.array(adSpendEntrySchema).min(1).max(100) }),
]);

export function registerMarketingAdminRoutes(app: Express) {

  // Task #2118 — Budsjett-pacing for Markedsplassen.
  // Returnerer aggregert burnout-projeksjon + per-kampanje breakdown,
  // basert på spend siste 7 dager. KPI-kortet viser dager til oppbruk og
  // alarmerer når en aktiv kampanje sannsynligvis tømmer budsjettet
  // innen 7 dager.
  app.get("/api/admin/marketing/budget-pacing", requireAdmin, async (_req, res) => {
    try {
      const { calculateBudgetPacing } = await import("../services/budget-pacing");
      const summary = await calculateBudgetPacing();
      res.json(summary);
    } catch (error) {
      logger.error("MarketingAdmin", "Budget pacing error", { error: error instanceof Error ? error.message : String(error) });
      res.status(500).json({ error: "Kunne ikke regne ut budsjett-pacing" });
    }
  });

  // Marketing hub stats — active campaigns, open ads, 30-day spend, ROAS, active e-mail flows
  app.get("/api/admin/marketing/stats", requireAdmin, async (_req, res) => {
    try {
      const now = new Date();
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - 30);

      const [activeRow] = await db.select({ value: count() }).from(adCampaigns).where(eq(adCampaigns.status, "active"));

      // Open ads = campaigns currently running (active AND not ended).
      const [openAdsRow] = await db.select({ value: count() }).from(adCampaigns)
        .where(and(
          eq(adCampaigns.status, "active"),
          or(isNull(adCampaigns.endDate), gte(adCampaigns.endDate, now)),
        ));

      const [spendAgg] = await db.select({
        spend: sql<number>`COALESCE(SUM(${adSpend.spend}), 0)`,
      }).from(adSpend).where(gte(adSpend.date, startDate));

      const [campaignTotals] = await db.select({
        totalSpend: sql<number>`COALESCE(SUM(${adCampaigns.totalSpend}), 0)`,
        totalRevenue: sql<number>`COALESCE(SUM(${adCampaigns.totalRevenue}), 0)`,
        totalConversions: sql<number>`COALESCE(SUM(${adCampaigns.totalConversions}), 0)`,
      }).from(adCampaigns);

      const [emailFlowsRow] = await db.select({ value: count() }).from(emailTemplates)
        .where(eq(emailTemplates.isActive, true));

      const totalSpend30d = Number(spendAgg?.spend ?? 0);
      const cumulativeSpend = Number(campaignTotals?.totalSpend ?? 0);
      const cumulativeRevenue = Number(campaignTotals?.totalRevenue ?? 0);
      const roas = cumulativeSpend > 0
        ? Math.round((cumulativeRevenue / cumulativeSpend) * 100) / 100
        : 0;

      res.json({
        activeCampaigns: Number(activeRow?.value ?? 0),
        openAds: Number(openAdsRow?.value ?? 0),
        totalSpend30d,
        roas,
        cumulativeRevenue,
        totalConversions: Number(campaignTotals?.totalConversions ?? 0),
        activeEmailFlows: Number(emailFlowsRow?.value ?? 0),
      });
    } catch (error) {
      console.error("Marketing stats error:", error);
      res.status(500).json({ error: "Kunne ikke hente markedsføringsstatistikk" });
    }
  });

  // Integrations hub stats — counts per status bucket (live/ok/warn/down) for ad
  // platform connections + webhooks, plus recent Woo sync errors.
  app.get("/api/admin/integrations/stats", requireAdmin, async (_req, res) => {
    try {
      const now = new Date();
      const since24h = new Date(now.getTime() - 24 * 60 * 60 * 1000);

      const platformRows = await db.select({
        platform: adPlatformConnections.platform,
        status: adPlatformConnections.status,
        consecutiveErrors: adPlatformConnections.consecutiveErrors,
        lastSyncAt: adPlatformConnections.lastSyncAt,
        lastSuccessfulSync: adPlatformConnections.lastSuccessfulSync,
      }).from(adPlatformConnections);

      type Bucket = "live" | "ok" | "warn" | "down";
      const platformBuckets: Record<Bucket, number> = { live: 0, ok: 0, warn: 0, down: 0 };

      const platforms = platformRows.map((p) => {
        const errors = p.consecutiveErrors ?? 0;
        const lastSuccess = p.lastSuccessfulSync ? p.lastSuccessfulSync.getTime() : 0;
        const recentSuccess = lastSuccess > 0 && (now.getTime() - lastSuccess) < 24 * 60 * 60 * 1000;
        let bucket: Bucket;
        if (p.status === "error" || errors >= 3) bucket = "down";
        else if (errors > 0) bucket = "warn";
        else if (p.status === "connected" && recentSuccess) bucket = "live";
        else if (p.status === "connected") bucket = "ok";
        else bucket = "warn";
        platformBuckets[bucket]++;
        return {
          platform: p.platform,
          status: p.status,
          bucket,
          consecutiveErrors: errors,
          lastSyncAt: p.lastSyncAt?.toISOString() ?? null,
          lastSuccessfulSync: p.lastSuccessfulSync?.toISOString() ?? null,
        };
      });

      const webhookRows = await db.select({
        id: webhooks.id,
        name: webhooks.name,
        isActive: webhooks.isActive,
        failureCount: webhooks.failureCount,
        lastTriggeredAt: webhooks.lastTriggeredAt,
      }).from(webhooks);

      const webhookBuckets: Record<Bucket, number> = { live: 0, ok: 0, warn: 0, down: 0 };
      for (const w of webhookRows) {
        const failures = w.failureCount ?? 0;
        const triggeredRecently = w.lastTriggeredAt
          ? (now.getTime() - w.lastTriggeredAt.getTime()) < 24 * 60 * 60 * 1000
          : false;
        let bucket: Bucket;
        if (!w.isActive) bucket = "down";
        else if (failures >= 3) bucket = "down";
        else if (failures > 0) bucket = "warn";
        else if (triggeredRecently) bucket = "live";
        else bucket = "ok";
        webhookBuckets[bucket]++;
      }

      const [syncErrors] = await db.select({ value: count() }).from(wooSyncLog)
        .where(and(gte(wooSyncLog.startedAt, since24h), eq(wooSyncLog.status, "failed")));

      const [lastSync] = await db.select({
        syncType: wooSyncLog.syncType,
        status: wooSyncLog.status,
        startedAt: wooSyncLog.startedAt,
      }).from(wooSyncLog).orderBy(desc(wooSyncLog.startedAt)).limit(1);

      const combined: Record<Bucket, number> = {
        live: platformBuckets.live + webhookBuckets.live,
        ok: platformBuckets.ok + webhookBuckets.ok,
        warn: platformBuckets.warn + webhookBuckets.warn,
        down: platformBuckets.down + webhookBuckets.down,
      };

      res.json({
        statusCounts: combined,
        platformStatusCounts: platformBuckets,
        webhookStatusCounts: webhookBuckets,
        platforms,
        webhooksTotal: webhookRows.length,
        webhooksActive: webhookRows.filter(w => w.isActive).length,
        syncErrors24h: Number(syncErrors?.value ?? 0),
        lastSync: lastSync
          ? {
              syncType: lastSync.syncType,
              status: lastSync.status,
              startedAt: lastSync.startedAt?.toISOString() ?? null,
            }
          : null,
      });
    } catch (error) {
      console.error("Integrations stats error:", error);
      res.status(500).json({ error: "Kunne ikke hente integrasjonsstatistikk" });
    }
  });

  app.get("/api/marketing/ad-spend", requireAdmin, async (req, res) => {
    try {
      const { startDate, endDate } = parseDateRange(req.query as Record<string, string>, 30);
      
      const spendData = await db
        .select({
          platform: adSpend.platform,
          totalSpend: sql<number>`COALESCE(SUM(${adSpend.spend}), 0)`,
          totalImpressions: sql<number>`COALESCE(SUM(${adSpend.impressions}), 0)`,
          totalClicks: sql<number>`COALESCE(SUM(${adSpend.clicks}), 0)`,
          totalConversions: sql<number>`COALESCE(SUM(${adSpend.conversions}), 0)`,
          totalReach: sql<number>`COALESCE(SUM(${adSpend.reach}), 0)`,
        })
        .from(adSpend)
        .where(and(
          gte(adSpend.date, startDate),
          sql`${adSpend.date} <= ${endDate}`
        ))
        .groupBy(adSpend.platform);
      
      const campaignData = await db
        .select({
          platform: adSpend.platform,
          campaignId: adSpend.campaignId,
          campaignName: adSpend.campaignName,
          totalSpend: sql<number>`COALESCE(SUM(${adSpend.spend}), 0)`,
          totalImpressions: sql<number>`COALESCE(SUM(${adSpend.impressions}), 0)`,
          totalClicks: sql<number>`COALESCE(SUM(${adSpend.clicks}), 0)`,
          totalConversions: sql<number>`COALESCE(SUM(${adSpend.conversions}), 0)`,
        })
        .from(adSpend)
        .where(and(
          gte(adSpend.date, startDate),
          sql`${adSpend.date} <= ${endDate}`
        ))
        .groupBy(adSpend.platform, adSpend.campaignId, adSpend.campaignName)
        .orderBy(desc(sql`COALESCE(SUM(${adSpend.spend}), 0)`));

      const dailySpend = await db
        .select({
          date: sql<string>`DATE(${adSpend.date})`,
          platform: adSpend.platform,
          spend: sql<number>`COALESCE(SUM(${adSpend.spend}), 0)`,
          clicks: sql<number>`COALESCE(SUM(${adSpend.clicks}), 0)`,
          impressions: sql<number>`COALESCE(SUM(${adSpend.impressions}), 0)`,
        })
        .from(adSpend)
        .where(and(
          gte(adSpend.date, startDate),
          sql`${adSpend.date} <= ${endDate}`
        ))
        .groupBy(sql`DATE(${adSpend.date})`, adSpend.platform)
        .orderBy(sql`DATE(${adSpend.date})`);

      res.json({
        byPlatform: spendData.map(s => ({
          platform: s.platform,
          spend: Number(s.totalSpend),
          impressions: Number(s.totalImpressions),
          clicks: Number(s.totalClicks),
          conversions: Number(s.totalConversions),
          reach: Number(s.totalReach),
          cpc: Number(s.totalClicks) > 0 ? Math.round(Number(s.totalSpend) / Number(s.totalClicks)) : 0,
          ctr: Number(s.totalImpressions) > 0 ? Math.round((Number(s.totalClicks) / Number(s.totalImpressions)) * 10000) / 100 : 0,
        })),
        campaigns: campaignData.map(c => ({
          platform: c.platform,
          campaignId: c.campaignId,
          campaignName: c.campaignName || 'Ukjent kampanje',
          spend: Number(c.totalSpend),
          impressions: Number(c.totalImpressions),
          clicks: Number(c.totalClicks),
          conversions: Number(c.totalConversions),
          cpc: Number(c.totalClicks) > 0 ? Math.round(Number(c.totalSpend) / Number(c.totalClicks)) : 0,
          ctr: Number(c.totalImpressions) > 0 ? Math.round((Number(c.totalClicks) / Number(c.totalImpressions)) * 10000) / 100 : 0,
        })),
        daily: dailySpend.map(d => ({
          date: String(d.date),
          platform: d.platform,
          spend: Number(d.spend),
          clicks: Number(d.clicks),
          impressions: Number(d.impressions),
        })),
      });
    } catch (error: unknown) {
      logger.error("MarketingAdmin", "Ad spend summary error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente annonsedata" });
    }
  });

  app.get("/api/marketing/connections", requireAdmin, async (req, res) => {
    try {
      const connections = await db.select().from(adPlatformConnections);
      res.json(connections);
    } catch (error: unknown) {
      logger.error("MarketingAdmin", "Ad connections error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente tilkoblinger" });
    }
  });

  const adminAdSpendSchema = z.object({
    platform: z.enum(["meta", "google", "tiktok", "snapchat", "pinterest", "linkedin", "twitter"]),
    campaignId: z.string().optional(),
    campaignName: z.string().optional(),
    adsetName: z.string().optional(),
    date: z.string().min(1),
    spend: z.number().int().min(0).default(0),
    impressions: z.number().int().min(0).default(0),
    clicks: z.number().int().min(0).default(0),
    conversions: z.number().int().min(0).default(0),
    reach: z.number().int().min(0).default(0),
  });

  app.post("/api/marketing/ad-spend", requireAdmin, async (req, res) => {
    try {
      const parsed = adminAdSpendSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Ugyldig data", details: parsed.error.errors.map(e => e.message) });
      }
      const { platform, campaignId, campaignName, adsetName, date, spend, impressions, clicks, conversions, reach } = parsed.data;
      const [entry] = await db.insert(adSpend).values({
        platform,
        campaignId,
        campaignName,
        adsetName,
        date: new Date(date),
        spend,
        impressions,
        clicks,
        conversions,
        reach,
      }).returning();
      res.json(entry);
    } catch (error: unknown) {
      logger.error("MarketingAdmin", "Add ad spend error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke legge til annonsedata" });
    }
  });

  app.post("/api/marketing/webhook-keys", requireAdmin, async (req, res) => {
    try {
      const { label, platform } = req.body;
      if (!label || typeof label !== "string" || label.trim().length === 0) {
        return res.status(400).json({ error: "Label er påkrevd" });
      }
      const validPlatforms = ["all", "meta", "google", "tiktok", "snapchat", "pinterest", "linkedin", "twitter"];
      if (platform && !validPlatforms.includes(platform)) {
        return res.status(400).json({ error: "Ugyldig plattform" });
      }

      const rawKey = `mwk_${crypto.randomBytes(32).toString("hex")}`;
      const keyH = hashKey(rawKey);
      const prefix = rawKey.substring(0, 12) + "...";

      const [created] = await db.insert(marketingWebhookKeys).values({
        label: label.trim(),
        keyHash: keyH,
        keyPrefix: prefix,
        platform: platform || "all",
      }).returning();

      res.json({
        id: created.id,
        label: created.label,
        keyPrefix: created.keyPrefix,
        platform: created.platform,
        apiKey: rawKey,
        warning: "Denne nøkkelen vises kun én gang. Kopier den nå.",
      });
    } catch (error: unknown) {
      logger.error("MarketingAdmin", "Create webhook key error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke opprette API-nøkkel" });
    }
  });

  app.get("/api/marketing/webhook-keys", requireAdmin, async (req, res) => {
    try {
      const keys = await db.select({
        id: marketingWebhookKeys.id,
        label: marketingWebhookKeys.label,
        keyPrefix: marketingWebhookKeys.keyPrefix,
        platform: marketingWebhookKeys.platform,
        isActive: marketingWebhookKeys.isActive,
        lastUsedAt: marketingWebhookKeys.lastUsedAt,
        requestCount: marketingWebhookKeys.requestCount,
        createdAt: marketingWebhookKeys.createdAt,
      }).from(marketingWebhookKeys).orderBy(desc(marketingWebhookKeys.createdAt));
      res.json(keys);
    } catch (error: unknown) {
      logger.error("MarketingAdmin", "List webhook keys error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente API-nøkler" });
    }
  });

  app.delete("/api/marketing/webhook-keys/:id", requireAdmin, async (req, res) => {
    try {
      await db.update(marketingWebhookKeys)
        .set({ isActive: false })
        .where(eq(marketingWebhookKeys.id, req.params.id));
      res.json({ success: true });
    } catch (error: unknown) {
      logger.error("MarketingAdmin", "Delete webhook key error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke deaktivere API-nøkkel" });
    }
  });

  app.get("/api/marketing/webhook-log", requireAdmin, async (req, res) => {
    try {
      const logs = await db.select().from(webhookSyncLog)
        .orderBy(desc(webhookSyncLog.createdAt))
        .limit(50);
      res.json(logs);
    } catch (error: unknown) {
      logger.error("MarketingAdmin", "Webhook log error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente sync-logg" });
    }
  });

  app.post("/api/webhooks/ad-spend", webhookLimiter, validateWebhookKey, async (req: Request, res: Response) => {
    const keyId = req.webhookKeyId;
    const ipAddress = req.ip || req.headers["x-forwarded-for"]?.toString() || "unknown";

    try {
      const parsed = webhookPayloadSchema.safeParse(req.body);
      if (!parsed.success) {
        const errorMessages = parsed.error.errors.map(e => `${e.path.join(".")}: ${e.message}`);
        await db.insert(webhookSyncLog).values({
          keyId,
          platform: "unknown",
          entriesImported: 0,
          entriesUpdated: 0,
          entriesErrored: 1,
          errorDetails: errorMessages,
          ipAddress,
        });
        return res.status(400).json({
          success: false,
          error: "Ugyldig payload",
          details: errorMessages,
        });
      }

      const entries: AdSpendEntry[] = "entries" in parsed.data ? parsed.data.entries : [parsed.data as AdSpendEntry];
      const keyPlatform = req.webhookKeyPlatform;

      if (keyPlatform && keyPlatform !== "all") {
        const invalidPlatforms = entries.filter(e => e.platform !== keyPlatform);
        if (invalidPlatforms.length > 0) {
          return res.status(403).json({
            success: false,
            error: `Denne API-nøkkelen er begrenset til plattformen "${keyPlatform}". Opprett en nøkkel med "all" for å sende data fra flere plattformer.`,
          });
        }
      }

      let imported = 0;
      let updated = 0;
      let errored = 0;
      const errors: string[] = [];
      const platformsSynced = new Set<string>();

      for (const entry of entries) {
        try {
          const entryDate = new Date(entry.date);
          if (isNaN(entryDate.getTime())) {
            errored++;
            errors.push(`Invalid date for campaign ${entry.campaignId}: ${entry.date}`);
            continue;
          }

          const spendInOre = Math.round(entry.spend * 100);

          const existing = await db.select({ id: adSpend.id }).from(adSpend)
            .where(and(
              eq(adSpend.platform, entry.platform),
              eq(adSpend.campaignId, entry.campaignId),
              sql`DATE(${adSpend.date}) = DATE(${entryDate})`
            ))
            .limit(1);

          if (existing.length > 0) {
            await db.update(adSpend)
              .set({
                campaignName: entry.campaignName,
                adsetName: entry.adsetName || "",
                spend: spendInOre,
                impressions: entry.impressions,
                clicks: entry.clicks,
                conversions: entry.conversions || 0,
                reach: entry.reach || 0,
                currency: entry.currency || "NOK",
              })
              .where(eq(adSpend.id, existing[0].id));
            updated++;
          } else {
            await db.insert(adSpend).values({
              platform: entry.platform,
              campaignId: entry.campaignId,
              campaignName: entry.campaignName,
              adsetName: entry.adsetName || "",
              date: entryDate,
              spend: spendInOre,
              impressions: entry.impressions,
              clicks: entry.clicks,
              conversions: entry.conversions || 0,
              reach: entry.reach || 0,
              currency: entry.currency || "NOK",
            });
            imported++;
          }

          platformsSynced.add(entry.platform);
        } catch (entryError: unknown) {
          errored++;
          errors.push(`Error for campaign ${entry.campaignId}: ${String(entryError)}`);
        }
      }

      for (const platform of Array.from(platformsSynced)) {
        const existingConn = await db.select().from(adPlatformConnections)
          .where(eq(adPlatformConnections.platform, platform))
          .limit(1);

        if (existingConn.length > 0) {
          await db.update(adPlatformConnections)
            .set({
              status: "connected",
              lastSyncAt: new Date(),
              syncError: errored > 0 ? errors.join("; ") : null,
              updatedAt: new Date(),
            })
            .where(eq(adPlatformConnections.id, existingConn[0].id));
        } else {
          await db.insert(adPlatformConnections).values({
            platform,
            status: "connected",
            lastSyncAt: new Date(),
            syncError: errored > 0 ? errors.join("; ") : null,
          });
        }
      }

      await db.insert(webhookSyncLog).values({
        keyId,
        platform: Array.from(platformsSynced).join(",") || "unknown",
        entriesImported: imported,
        entriesUpdated: updated,
        entriesErrored: errored,
        errorDetails: errors.length > 0 ? errors : null,
        ipAddress,
      });

      logger.error("MarketingAdmin", `Ad spend sync: ${imported} imported, ${updated} updated, ${errored} errors from ${ipAddress}`, {});

      res.json({
        success: true,
        imported,
        updated,
        errored,
        errors: errors.length > 0 ? errors : undefined,
      });
    } catch (error: unknown) {
      logger.error("MarketingAdmin", "Webhook ad-spend error", { error: String(error) });

      try {
        await db.insert(webhookSyncLog).values({
          keyId,
          platform: "unknown",
          entriesImported: 0,
          entriesUpdated: 0,
          entriesErrored: 1,
          errorDetails: [String(error)],
          ipAddress,
        });
      } catch {}

      res.status(500).json({ success: false, error: "Internal server error" });
    }
  });

  app.post("/api/marketing/test-webhook", requireAdmin, async (req, res) => {
    try {
      const testPayload = {
        platform: "meta" as const,
        campaignId: `test_${Date.now()}`,
        campaignName: "Test-kampanje (kan slettes)",
        date: new Date().toISOString().split("T")[0],
        spend: 0,
        impressions: 0,
        clicks: 0,
        conversions: 0,
        reach: 0,
      };

      const [entry] = await db.insert(adSpend).values({
        ...testPayload,
        date: new Date(testPayload.date),
      }).returning();

      await db.insert(webhookSyncLog).values({
        platform: "meta",
        entriesImported: 1,
        entriesUpdated: 0,
        entriesErrored: 0,
        ipAddress: "internal-test",
      });

      res.json({ success: true, message: "Test-data opprettet", entryId: entry.id });
    } catch (error: unknown) {
      logger.error("MarketingAdmin", "Test webhook error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke opprette testdata" });
    }
  });

  app.post("/api/marketing/sync-now", requireAdmin, async (req: Request, res: Response) => {
    try {
      const { processAdSync } = await import("../scheduler/index");
      const result = await processAdSync(true);
      res.json({ success: true, ...result });
    } catch (error: unknown) {
      logger.error("MarketingAdmin", "Manual sync error", { error: String(error) });
      res.status(500).json({ error: String(error) || "Sync feilet" });
    }
  });

  app.get("/api/marketing/sync-status", requireAdmin, async (_req: Request, res: Response) => {
    try {
      const connections = await db.select().from(adPlatformConnections);
      const now = new Date();
      const norwayHour = parseInt(now.toLocaleString("en-US", { timeZone: "Europe/Oslo", hour: "numeric", hour12: false }));
      const syncHours = [7, 12, 19];
      const nextSync = syncHours.find(h => h > norwayHour) || syncHours[0];
      const nextSyncLabel = `${String(nextSync).padStart(2, "0")}:00 norsk tid`;

      res.json({
        connections: connections.map(c => ({
          id: c.id,
          platform: c.platform,
          status: c.status,
          accountId: c.accountId,
          accountName: c.accountName,
          lastSyncAt: c.lastSyncAt,
          lastSuccessfulSync: c.lastSuccessfulSync,
          consecutiveErrors: c.consecutiveErrors,
          syncError: c.syncError,
          syncFrequency: c.syncFrequency,
        })),
        nextSync: nextSyncLabel,
        syncSchedule: "07:00, 12:00, 19:00 norsk tid",
      });
    } catch (error: unknown) {
      res.status(500).json({ error: String(error) });
    }
  });

  app.post("/api/marketing/connect/:platform", requireAdmin, async (req: Request, res: Response) => {
    try {
      const { platform } = req.params;
      if (!["google", "meta"].includes(platform)) {
        return res.status(400).json({ error: "Ugyldig plattform" });
      }

      const { accessToken, accountId } = req.body;

      if (platform === "meta") {
        if (!accessToken || !accountId) {
          return res.status(400).json({ error: "Access Token og Account ID kreves for Meta" });
        }

        const { testMetaConnection } = await import("../meta-ads");
        const test = await testMetaConnection(accessToken, accountId);
        if (!test.success) {
          return res.status(400).json({ error: `Tilkoblingsfeil: ${test.error}` });
        }

        const existing = await db.select().from(adPlatformConnections).where(eq(adPlatformConnections.platform, "meta"));
        const now = new Date();
        if (existing.length > 0) {
          await db.update(adPlatformConnections)
            .set({ accessToken, accountId, status: "connected", syncError: null, consecutiveErrors: 0, updatedAt: now })
            .where(eq(adPlatformConnections.platform, "meta"));
        } else {
          await db.insert(adPlatformConnections).values({
            platform: "meta",
            accessToken,
            accountId,
            status: "connected",
          });
        }

        return res.json({ success: true, accountName: test.accountName });
      }

      if (platform === "google") {
        const { testGoogleAdsConnectionFromDb } = await import("../google-ads");
        const test = await testGoogleAdsConnectionFromDb();
        if (!test.success) {
          return res.status(400).json({ error: `Tilkoblingsfeil: ${test.error}` });
        }

        const existing = await db.select().from(adPlatformConnections).where(eq(adPlatformConnections.platform, "google"));
        const now = new Date();
        const customerId = process.env.GOOGLE_ADS_CUSTOMER_ID || "";
        if (existing.length > 0) {
          await db.update(adPlatformConnections)
            .set({ accountId: customerId, status: "connected", syncError: null, consecutiveErrors: 0, updatedAt: now })
            .where(eq(adPlatformConnections.platform, "google"));
        } else {
          await db.insert(adPlatformConnections).values({
            platform: "google",
            accountId: customerId,
            status: "connected",
          });
        }

        return res.json({ success: true, accountName: `Google Ads ${customerId}` });
      }
    } catch (error: unknown) {
      logger.error("MarketingAdmin", "Connect platform error", { error: String(error) });
      res.status(500).json({ error: String(error) || "Tilkobling feilet" });
    }
  });

  app.post("/api/marketing/disconnect/:platform", requireAdmin, async (req: Request, res: Response) => {
    try {
      const { platform } = req.params;
      await db.update(adPlatformConnections)
        .set({ status: "disconnected", accessToken: null, refreshToken: null, syncError: null, consecutiveErrors: 0, updatedAt: new Date() })
        .where(eq(adPlatformConnections.platform, platform));
      res.json({ success: true });
    } catch (error: unknown) {
      res.status(500).json({ error: String(error) });
    }
  });

  app.get("/api/auth/google-ads/authorize", requireAdmin, async (_req: Request, res: Response) => {
    const clientId = process.env.GOOGLE_ADS_CLIENT_ID;
    if (!clientId) {
      return res.status(500).json({ error: "GOOGLE_ADS_CLIENT_ID ikke konfigurert" });
    }

    const state = crypto.randomBytes(32).toString("hex");
    const stateData = `oauth_state:${state}:${Date.now()}`;
    const existing = await db.select().from(adPlatformConnections).where(eq(adPlatformConnections.platform, "google"));
    if (existing.length > 0) {
      await db.update(adPlatformConnections)
        .set({ syncFrequency: stateData, updatedAt: new Date() })
        .where(eq(adPlatformConnections.platform, "google"));
    } else {
      await db.insert(adPlatformConnections).values({
        platform: "google",
        status: "disconnected",
        syncFrequency: stateData,
      });
    }

    const redirectUri = `${process.env.BASE_URL || "https://betakaroten.plus"}/api/auth/google-ads/callback`;
    const scope = "https://www.googleapis.com/auth/adwords";
    const authUrl = `https://accounts.google.com/o/oauth2/v2/auth?client_id=${clientId}&redirect_uri=${encodeURIComponent(redirectUri)}&response_type=code&scope=${encodeURIComponent(scope)}&access_type=offline&prompt=consent&state=${state}`;

    logger.error("MarketingAdmin", "Authorize URL generated, state saved to DB", {});
    res.json({ authUrl });
  });

  const screenshotUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

  app.post("/api/marketing/parse-paste", requireAdmin, async (req: Request, res: Response) => {
    try {
      const { text } = req.body;
      if (!text || typeof text !== "string" || text.trim().length < 5) {
        return res.status(400).json({ error: "Tekst er påkrevd (minst 5 tegn)" });
      }

      const { parseAdTableText } = await import("../services/paste-parser");
      const result = parseAdTableText(text);
      res.json(result);
    } catch (error: unknown) {
      logger.error("MarketingAdmin", "Parse paste error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke parse tekst" });
    }
  });

  app.post("/api/marketing/parse-screenshot", requireAdmin, screenshotUpload.single("screenshot"), async (req: Request, res: Response) => {
    try {
      if (!req.file) {
        return res.status(400).json({ error: "Ingen fil lastet opp" });
      }

      const mimeType = req.file.mimetype;
      if (!["image/png", "image/jpeg", "image/webp", "image/gif"].includes(mimeType)) {
        return res.status(400).json({ error: "Ugyldig filtype. Støtter PNG, JPEG, WebP, GIF." });
      }

      const imageBase64 = req.file.buffer.toString("base64");
      const { parseScreenshotWithVision } = await import("../services/screenshot-vision");
      const result = await parseScreenshotWithVision(imageBase64, mimeType);
      res.json(result);
    } catch (error: unknown) {
      logger.error("MarketingAdmin", "Parse screenshot error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke analysere skjermbilde" });
    }
  });

  const bulkAdSpendSchema = z.object({
    entries: z.array(z.object({
      platform: z.enum(["meta", "google", "tiktok", "snapchat", "pinterest", "linkedin", "twitter"]),
      campaignName: z.string().min(1),
      date: z.string().min(1),
      spend: z.number().int().min(0),
      impressions: z.number().int().min(0),
      clicks: z.number().int().min(0),
      conversions: z.number().int().min(0),
      isEstimated: z.boolean().optional().default(false),
    })).min(1).max(200),
    interpolate: z.boolean().optional().default(false),
  });

  app.post("/api/marketing/ad-spend/bulk", requireAdmin, async (req: Request, res: Response) => {
    try {
      const parsed = bulkAdSpendSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Ugyldig data", details: parsed.error.errors.map(e => e.message) });
      }

      let entries = parsed.data.entries;

      if (parsed.data.interpolate && entries.length >= 2) {
        const { interpolateAdSpendData } = await import("../services/paste-parser");
        const grouped = new Map<string, typeof entries>();
        for (const entry of entries) {
          const key = `${entry.platform}:${entry.campaignName}`;
          if (!grouped.has(key)) grouped.set(key, []);
          grouped.get(key)!.push(entry);
        }

        entries = [];
        for (const [, group] of grouped) {
          const interpolated = interpolateAdSpendData(group.map(g => ({
            date: g.date,
            spend: g.spend,
            impressions: g.impressions,
            clicks: g.clicks,
            conversions: g.conversions,
          })));
          entries.push(...interpolated.map(ip => ({
            platform: group[0].platform as any,
            campaignName: group[0].campaignName,
            date: ip.date,
            spend: ip.spend,
            impressions: ip.impressions,
            clicks: ip.clicks,
            conversions: ip.conversions,
            isEstimated: ip.isEstimated,
          })));
        }
      }

      let imported = 0;
      let updated = 0;
      let errored = 0;

      for (const entry of entries) {
        try {
          const entryDate = new Date(entry.date);
          if (isNaN(entryDate.getTime())) {
            errored++;
            continue;
          }

          const nameHash = crypto.createHash("md5").update(entry.campaignName).digest("hex").slice(0, 12);
          const campaignId = `manual_${entry.platform}_${nameHash}`;

          const existing = await db.select({ id: adSpend.id }).from(adSpend)
            .where(and(
              eq(adSpend.platform, entry.platform),
              eq(adSpend.campaignId, campaignId),
              sql`DATE(${adSpend.date}) = DATE(${entryDate})`
            ))
            .limit(1);

          if (existing.length > 0) {
            await db.update(adSpend)
              .set({
                campaignName: entry.campaignName,
                spend: entry.spend,
                impressions: entry.impressions,
                clicks: entry.clicks,
                conversions: entry.conversions,
              })
              .where(eq(adSpend.id, existing[0].id));
            updated++;
          } else {
            await db.insert(adSpend).values({
              platform: entry.platform,
              campaignId,
              campaignName: entry.campaignName,
              date: entryDate,
              spend: entry.spend,
              impressions: entry.impressions,
              clicks: entry.clicks,
              conversions: entry.conversions,
            });
            imported++;
          }
        } catch {
          errored++;
        }
      }

      res.json({ success: true, imported, updated, errored, total: entries.length });
    } catch (error: unknown) {
      logger.error("MarketingAdmin", "Bulk ad spend error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke lagre bulk-data" });
    }
  });

  app.get("/api/marketing/platform-freshness", requireAdmin, async (_req: Request, res: Response) => {
    try {
      const platforms = ["meta", "google", "tiktok", "snapchat"];
      const result: Array<{
        platform: string;
        lastDataDate: string | null;
        daysSinceUpdate: number | null;
        status: "fresh" | "stale" | "critical" | "no_data";
      }> = [];

      for (const platform of platforms) {
        const latest = await db.select({
          maxDate: sql<string>`MAX(DATE(${adSpend.date}))`,
        }).from(adSpend)
          .where(eq(adSpend.platform, platform));

        const maxDate = latest[0]?.maxDate;
        if (!maxDate) {
          result.push({ platform, lastDataDate: null, daysSinceUpdate: null, status: "no_data" });
          continue;
        }

        const lastDate = new Date(maxDate);
        const now = new Date();
        const daysSince = Math.floor((now.getTime() - lastDate.getTime()) / (1000 * 60 * 60 * 24));

        let status: "fresh" | "stale" | "critical" | "no_data" = "fresh";
        if (daysSince >= 7) status = "critical";
        else if (daysSince >= 3) status = "stale";

        result.push({
          platform,
          lastDataDate: maxDate,
          daysSinceUpdate: daysSince,
          status,
        });
      }

      res.json(result);
    } catch (error: unknown) {
      logger.error("MarketingAdmin", "Platform freshness error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente plattformstatus" });
    }
  });

  app.get("/api/auth/google-ads/callback", async (req: Request, res: Response) => {
    try {
      const { code, state, error: oauthError } = req.query;
      logger.error("MarketingAdmin", "OAuth callback received", { hasCode: String(!!code), hasState: String(!!state), error: String(oauthError) });

      if (oauthError) {
        logger.error("MarketingAdmin", "Google returned error", { error: String(oauthError) });
        return res.redirect(`${process.env.BASE_URL || "https://betakaroten.plus"}/admin?google_ads_error=${encodeURIComponent(String(oauthError))}`);
      }
      if (!code || typeof code !== "string") {
        return res.status(400).send("Mangler autorisasjonskode");
      }

      const googleConn = await db.select().from(adPlatformConnections).where(eq(adPlatformConnections.platform, "google"));
      const storedState = googleConn[0]?.syncFrequency;
      if (!state || typeof state !== "string" || !storedState?.startsWith(`oauth_state:${state}:`)) {
        logger.error("MarketingAdmin", "State mismatch", { receivedState: String(state), storedState: String(storedState) });
        return res.status(403).send("Ugyldig eller utløpt OAuth state-parameter. Prøv å koble til på nytt.");
      }

      const stateTimestamp = parseInt(storedState.split(":")[2]);
      if (Date.now() - stateTimestamp > 10 * 60 * 1000) {
        return res.status(403).send("OAuth state utløpt. Prøv igjen.");
      }

      const clientId = process.env.GOOGLE_ADS_CLIENT_ID!;
      const clientSecret = process.env.GOOGLE_ADS_CLIENT_SECRET!;
      const redirectUri = `${process.env.BASE_URL || "https://betakaroten.plus"}/api/auth/google-ads/callback`;

      const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          code,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: redirectUri,
          grant_type: "authorization_code",
        }),
      });

      if (!tokenRes.ok) {
        const errorBody = await tokenRes.text();
        logger.error("MarketingAdmin", "Google Ads token exchange failed", { status: String(tokenRes.status), body: errorBody });
        return res.redirect(`${process.env.BASE_URL || "https://betakaroten.plus"}/admin?google_ads_error=${encodeURIComponent("Token exchange failed: " + tokenRes.status)}`);
      }

      const tokenData = await tokenRes.json() as { access_token?: string; refresh_token?: string; expires_in?: number };
      if (!tokenData.refresh_token) {
        return res.status(400).send("Ingen refresh token mottatt. Prøv igjen med prompt=consent.");
      }

      const existing = await db.select().from(adPlatformConnections).where(eq(adPlatformConnections.platform, "google"));
      const now = new Date();
      const tokenExpiry = tokenData.expires_in ? new Date(Date.now() + tokenData.expires_in * 1000) : null;
      const previousAccountId = existing[0]?.accountId || null;

      if (existing.length > 0) {
        await db.update(adPlatformConnections)
          .set({
            accessToken: tokenData.access_token,
            refreshToken: tokenData.refresh_token,
            tokenExpiresAt: tokenExpiry,
            accountId: previousAccountId,
            accountName: previousAccountId ? existing[0]?.accountName : null,
            status: "pending_account",
            syncError: null,
            syncFrequency: "3x_daily",
            consecutiveErrors: 0,
            updatedAt: now,
          })
          .where(eq(adPlatformConnections.platform, "google"));
      } else {
        await db.insert(adPlatformConnections).values({
          platform: "google",
          accessToken: tokenData.access_token,
          refreshToken: tokenData.refresh_token,
          tokenExpiresAt: tokenExpiry,
          accountId: null,
          status: "pending_account",
        });
      }

      logger.error("MarketingAdmin", "Google Ads refresh token saved — redirecting to account selector", {});
      res.redirect(`${process.env.BASE_URL || "https://betakaroten.plus"}/admin?google_ads_select_account=1`);
    } catch (error: unknown) {
      logger.error("MarketingAdmin", "Google OAuth callback error", { error: String(error) });
      res.status(500).send(`OAuth-feil: ${String(error)}`);
    }
  });

  // Task #333 — ærlig status. Generisk POST /api/marketing/sync har aldri
  // hatt en faktisk worker-implementasjon; den eneste virkelige sync-pathen
  // går via /api/marketing/sync-now (per-plattform). Returner 501 og pek
  // klienter dit, istedenfor å late som om noe ble synket.
  app.post("/api/marketing/sync", requireAdmin, async (_req: Request, res: Response) => {
    res.status(501).json({
      error: "Ikke implementert",
      code: "not_implemented",
      message:
        "Generisk marketing-sync er ikke implementert. Bruk POST /api/marketing/sync-now med en konkret plattform (facebook/google/tiktok).",
      alternative: "/api/marketing/sync-now",
    });
  });
}
