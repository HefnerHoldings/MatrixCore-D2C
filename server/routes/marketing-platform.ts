import type { Express, Request, Response } from "express";
import { requireAdmin } from "../auth";
import { parseDateRange } from "./shared";
import { db } from "../db";
import { adSpend, adPlatformConnections, adLevelPerformance, adSearchTerms, adOptimizationReports, fbEventLog, pendingConversions } from "@shared/schema";
import { eq, gte, and, sql, desc, lte, asc } from "drizzle-orm";
import * as crypto from "crypto";
import { logger } from "../logger";

export function registerMarketingPlatformRoutes(app: Express) {
  app.get("/api/auth/google-ads/accounts", requireAdmin, async (_req: Request, res: Response) => {
    try {
      const googleConn = await db.select().from(adPlatformConnections).where(eq(adPlatformConnections.platform, "google"));
      if (googleConn.length === 0 || !googleConn[0].refreshToken) {
        return res.status(400).json({ error: "Google Ads er ikke autentisert ennå. Kjør OAuth-flyten først." });
      }

      const { listAccessibleCustomers } = await import("../google-ads");
      const accounts = await listAccessibleCustomers(googleConn[0].refreshToken);
      res.json({ accounts, currentAccountId: googleConn[0].accountId || null });
    } catch (error: unknown) {
      logger.error("MarketingPlatform", "List Google Ads accounts error", { error: String(error) });
      res.status(500).json({ error: String(error) });
    }
  });

  app.post("/api/auth/google-ads/select-account", requireAdmin, async (req: Request, res: Response) => {
    try {
      const { customerId, accountName } = req.body;
      if (!customerId || typeof customerId !== "string") {
        return res.status(400).json({ error: "customerId er påkrevd" });
      }

      const cleanId = customerId.replace(/-/g, "");
      if (!/^\d{3,10}$/.test(cleanId)) {
        return res.status(400).json({ error: "Ugyldig Customer ID-format. Må være numerisk (3-10 siffer)." });
      }

      const googleConn = await db.select().from(adPlatformConnections).where(eq(adPlatformConnections.platform, "google"));
      if (googleConn.length === 0 || !googleConn[0].refreshToken) {
        return res.status(400).json({ error: "Google Ads-tilkobling ikke funnet. Kjør OAuth-flyten først." });
      }

      const { listAccessibleCustomers, testGoogleAdsConnection } = await import("../google-ads");
      const accessible = await listAccessibleCustomers(googleConn[0].refreshToken);
      const isAccessible = accessible.some(a => a.customerId === cleanId);
      if (!isAccessible) {
        return res.status(403).json({ error: "Denne kontoen er ikke tilgjengelig for din Google-bruker. Velg en konto fra listen." });
      }

      const testResult = await testGoogleAdsConnection({
        clientId: process.env.GOOGLE_ADS_CLIENT_ID!,
        clientSecret: process.env.GOOGLE_ADS_CLIENT_SECRET!,
        refreshToken: googleConn[0].refreshToken,
        developerToken: process.env.GOOGLE_ADS_DEVELOPER_TOKEN!,
        customerId: cleanId,
      });

      if (!testResult.success) {
        await db.update(adPlatformConnections)
          .set({
            accountId: cleanId,
            accountName: accountName || `Google Ads ${cleanId}`,
            status: "pending_account",
            syncError: `Tilkoblingstest feilet: ${testResult.error}`,
            updatedAt: new Date(),
          })
          .where(eq(adPlatformConnections.platform, "google"));

        return res.status(400).json({
          error: `Tilkobling til konto ${cleanId} feilet: ${testResult.error}. Kontoen er lagret, men synkronisering vil ikke starte før problemet er løst.`,
        });
      }

      const resolvedName = testResult.accountName || accountName || `Google Ads ${cleanId}`;

      await db.update(adPlatformConnections)
        .set({
          accountId: cleanId,
          accountName: resolvedName,
          status: "connected",
          syncError: null,
          consecutiveErrors: 0,
          updatedAt: new Date(),
        })
        .where(eq(adPlatformConnections.platform, "google"));

      logger.error("MarketingPlatform", `Account selected and verified: ${cleanId} (${resolvedName})`, {});
      res.json({ success: true, accountId: cleanId, accountName: resolvedName });
    } catch (error: unknown) {
      logger.error("MarketingPlatform", "Select Google Ads account error", { error: String(error) });
      res.status(500).json({ error: String(error) });
    }
  });

  app.get("/api/marketing/google-ads/config-status", requireAdmin, async (_req: Request, res: Response) => {
    try {
      const { getGoogleAdsConfigStatus } = await import("../google-ads");
      const configStatus = getGoogleAdsConfigStatus();

      const googleConn = await db.select().from(adPlatformConnections).where(eq(adPlatformConnections.platform, "google"));
      const connection = googleConn[0] || null;

      res.json({
        config: configStatus,
        connection: connection ? {
          status: connection.status,
          accountId: connection.accountId,
          accountName: connection.accountName,
          hasRefreshToken: !!connection.refreshToken,
          lastSyncAt: connection.lastSyncAt,
          lastSuccessfulSync: connection.lastSuccessfulSync,
          consecutiveErrors: connection.consecutiveErrors,
          syncError: connection.syncError,
        } : null,
        steps: {
          oauthCredentials: configStatus.hasClientId && configStatus.hasClientSecret,
          developerToken: configStatus.hasDeveloperToken,
          oauthCompleted: !!connection?.refreshToken,
          accountSelected: !!connection?.accountId,
          fullyConnected: connection?.status === "connected" && !!connection?.accountId && configStatus.hasDeveloperToken,
        },
      });
    } catch (error: unknown) {
      res.status(500).json({ error: String(error) });
    }
  });

  app.get("/api/marketing/search-terms", requireAdmin, async (req: Request, res: Response) => {
    try {
      const days = parseInt(req.query.days as string) || 30;
      const campaign = req.query.campaign as string | undefined;
      const cutoff = new Date();
      cutoff.setDate(cutoff.getDate() - days);

      let conditions = [gte(adSearchTerms.date, cutoff)];
      if (campaign) {
        conditions.push(eq(adSearchTerms.campaignId, campaign));
      }

      const terms = await db.select().from(adSearchTerms)
        .where(and(...conditions))
        .orderBy(desc(adSearchTerms.spend))
        .limit(500);

      const wastedThreshold = 500;
      const enriched = terms.map(t => ({
        ...t,
        isWasted: (t.spend ?? 0) >= wastedThreshold && (t.conversions || 0) === 0,
        isOpportunity: (t.conversions || 0) > 0,
      }));

      res.json(enriched);
    } catch (error: unknown) {
      res.status(500).json({ error: String(error) });
    }
  });

  app.get("/api/marketing/ad-performance", requireAdmin, async (req: Request, res: Response) => {
    try {
      const days = parseInt(req.query.days as string) || 30;
      const platform = req.query.platform as string | undefined;
      const cutoff = new Date();
      cutoff.setDate(cutoff.getDate() - days);

      let conditions = [gte(adLevelPerformance.date, cutoff)];
      if (platform) {
        conditions.push(eq(adLevelPerformance.platform, platform));
      }

      const ads = await db.select().from(adLevelPerformance)
        .where(and(...conditions))
        .orderBy(desc(adLevelPerformance.spend))
        .limit(200);

      const sorted = [...ads].sort((a, b) => Number(b.roas || 0) - Number(a.roas || 0));
      const top3 = sorted.slice(0, 3);
      const bottom3 = sorted.slice(-3).reverse();

      res.json({ ads, top3, bottom3 });
    } catch (error: unknown) {
      res.status(500).json({ error: String(error) });
    }
  });

  app.post("/api/marketing/ai-optimize", requireAdmin, async (req: Request, res: Response) => {
    try {
      const days = parseInt(req.body.days as string) || 30;
      const cutoff = new Date();
      cutoff.setDate(cutoff.getDate() - days);

      const allAds = await db.select().from(adLevelPerformance)
        .where(gte(adLevelPerformance.date, cutoff))
        .orderBy(desc(adLevelPerformance.spend));

      if (allAds.length < 2) {
        return res.status(400).json({ error: "Trenger minst 2 annonser for analyse" });
      }

      const sorted = [...allAds].sort((a, b) => Number(b.roas || 0) - Number(a.roas || 0));
      const topAds = sorted.slice(0, 5);
      const bottomAds = sorted.filter(a => (a.spend || 0) > 100).slice(-5);

      const { generateAdOptimization } = await import("../anthropic");
      const report = await generateAdOptimization(topAds, bottomAds);

      await db.insert(adOptimizationReports).values({
        reportJson: report,
        periodStart: cutoff,
        periodEnd: new Date(),
      });

      res.json({ report });
    } catch (error: unknown) {
      logger.error("MarketingPlatform", "AI optimize error", { error: String(error) });
      res.status(500).json({ error: String(error) || "AI-optimalisering feilet" });
    }
  });

  app.get("/api/marketing/conversion-stats", requireAdmin, async (_req: Request, res: Response) => {
    try {
      const now = new Date();
      const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
      const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

      const allConversions = await db.select({
        status: sql<string>`status`,
        count: sql<number>`count(*)::int`,
        period: sql<string>`CASE WHEN created_at >= ${sevenDaysAgo} THEN '7d' ELSE '30d' END`,
      }).from(sql`pending_conversions`)
        .where(gte(sql`created_at`, thirtyDaysAgo))
        .groupBy(sql`status`, sql`CASE WHEN created_at >= ${sevenDaysAgo} THEN '7d' ELSE '30d' END`);

      const stats = {
        last7d: { fired: 0, pending: 0, fraudBlocked: 0, cancelled: 0 },
        last30d: { fired: 0, pending: 0, fraudBlocked: 0, cancelled: 0 },
      };

      for (const row of allConversions) {
        const key = row.status === 'fired' ? 'fired'
          : row.status === 'pending' ? 'pending'
          : row.status === 'fraud_blocked' ? 'fraudBlocked'
          : row.status === 'cancelled' ? 'cancelled'
          : null;
        if (!key) continue;

        stats.last30d[key] += row.count;
        if (row.period === '7d') {
          stats.last7d[key] += row.count;
        }
      }

      const total7d = stats.last7d.fired + stats.last7d.fraudBlocked;
      const total30d = stats.last30d.fired + stats.last30d.fraudBlocked;
      const qualityScore7d = total7d > 0 ? Math.round((stats.last7d.fired / total7d) * 100) : 100;
      const qualityScore30d = total30d > 0 ? Math.round((stats.last30d.fired / total30d) * 100) : 100;

      const hasGoogleAds = !!(process.env.GOOGLE_ADS_CUSTOMER_ID && process.env.GOOGLE_ADS_DEVELOPER_TOKEN);
      const hasConversionLabel = !!process.env.GOOGLE_ADS_CONVERSION_LABEL;

      res.json({
        stats,
        qualityScore: { last7d: qualityScore7d, last30d: qualityScore30d },
        config: {
          googleAdsConnected: hasGoogleAds,
          googleTagId: 'G-D0N8CSE2CC',
          googleAdsId: process.env.GOOGLE_ADS_CUSTOMER_ID ? `AW-${process.env.GOOGLE_ADS_CUSTOMER_ID.replace(/-/g, '')}` : '',
          conversionLabel: hasConversionLabel ? '(konfigurert)' : '(ikke satt)',
          enhancedConversions: true,
        },
      });
    } catch (error: unknown) {
      res.status(500).json({ error: String(error) });
    }
  });

  app.post("/api/marketing/conversions/reprocess-expired", requireAdmin, async (_req: Request, res: Response) => {
    try {
      const expired = await db.execute(sql`
        SELECT id, woo_order_id FROM pending_conversions
        WHERE status = 'expired' AND woo_order_id IS NOT NULL
      `);
      const rows = (expired.rows || expired) as Array<{ id: string; woo_order_id: string | null }>;
      let requeued = 0;
      for (const row of rows) {
        await db.execute(sql`
          UPDATE pending_conversions
          SET status = 'pending', cancel_reason = NULL, cancelled_at = NULL, fired_at = NULL
          WHERE id = ${row.id}
        `);
        requeued++;
      }
      logger.error("MarketingPlatform", `Reprocessing ${requeued} expired conversions`, {});
      if (requeued > 0) {
        const { retryFailedConversions } = await import("../delayed-conversion");
        let totalRetried = 0;
        let sweep = 0;
        const MAX_SWEEPS = 25;
        while (sweep < MAX_SWEEPS) {
          sweep++;
          const result = await retryFailedConversions();
          if (typeof result === 'object' && result && 'retried' in result) {
            totalRetried += (result as { retried: number }).retried || 0;
            if ((result as { retried: number }).retried === 0) break;
          } else {
            break;
          }
        }
        logger.error("MarketingPlatform", `Completed ${sweep} sweeps, ${totalRetried} total retried`, {});
      }
      res.json({ requeued, message: `${requeued} utløpte konverteringer satt tilbake til ventende for re-prosessering` });
    } catch (error: unknown) {
      res.status(500).json({ error: String(error) });
    }
  });

  app.get("/api/marketing/optimization-reports", requireAdmin, async (_req: Request, res: Response) => {
    try {
      const reports = await db.select().from(adOptimizationReports)
        .orderBy(desc(adOptimizationReports.createdAt))
        .limit(10);
      res.json(reports);
    } catch (error: unknown) {
      res.status(500).json({ error: String(error) });
    }
  });

  app.get("/api/marketing/tracking-health", requireAdmin, async (_req: Request, res: Response) => {
    try {
      const now = new Date();
      const oneDayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
      const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

      const fbStats = await db.select({
        eventName: fbEventLog.eventName,
        last24h: sql<number>`count(*) filter (where ${fbEventLog.createdAt} >= ${oneDayAgo} and ${fbEventLog.success} = true)`.as("last24h"),
        last7d: sql<number>`count(*) filter (where ${fbEventLog.success} = true)`.as("last7d"),
        errors24h: sql<number>`count(*) filter (where ${fbEventLog.createdAt} >= ${oneDayAgo} and ${fbEventLog.success} = false)`.as("errors24h"),
        errors7d: sql<number>`count(*) filter (where ${fbEventLog.success} = false)`.as("errors7d"),
        lastFired: sql<string>`max(case when ${fbEventLog.success} = true then ${fbEventLog.createdAt} end)`.as("last_fired"),
        lastError: sql<string>`max(case when ${fbEventLog.success} = false then ${fbEventLog.createdAt} end)`.as("last_error"),
        lastErrorMsg: sql<string>`(array_agg(${fbEventLog.errorMessage} order by ${fbEventLog.createdAt} desc))[1]`.as("last_error_msg"),
      })
        .from(fbEventLog)
        .where(gte(fbEventLog.createdAt, sevenDaysAgo))
        .groupBy(fbEventLog.eventName);

      const expectedFbEvents = ["PageView", "ViewContent", "InitiateCheckout", "AddPaymentInfo", "Purchase", "Lead", "Subscribe"];
      const fbEventsMap = new Map(fbStats.map(r => [r.eventName, r]));

      const facebook = expectedFbEvents.map(event => {
        const row = fbEventsMap.get(event);
        const last24h = Number(row?.last24h ?? 0);
        const last7d = Number(row?.last7d ?? 0);
        const errors24h = Number(row?.errors24h ?? 0);
        const status = last24h > 0 ? "active" : last7d > 0 ? "idle" : "inactive";
        return {
          event,
          last24h,
          last7d,
          errors24h,
          errors7d: Number(row?.errors7d ?? 0),
          lastFired: row?.lastFired || null,
          lastError: row?.lastError || null,
          lastErrorMsg: row?.lastErrorMsg || null,
          status,
          type: "server" as const,
        };
      });

      for (const row of fbStats) {
        if (!expectedFbEvents.includes(row.eventName)) {
          facebook.push({
            event: row.eventName,
            last24h: Number(row.last24h ?? 0),
            last7d: Number(row.last7d ?? 0),
            errors24h: Number(row.errors24h ?? 0),
            errors7d: Number(row.errors7d ?? 0),
            lastFired: row.lastFired || null,
            lastError: row.lastError || null,
            lastErrorMsg: row.lastErrorMsg || null,
            status: Number(row.last24h ?? 0) > 0 ? "active" : Number(row.last7d ?? 0) > 0 ? "idle" : "inactive",
            type: "server" as const,
          });
        }
      }

      const gConvStats = await db.select({
        status: sql<string>`status`,
        last24h: sql<number>`count(*) filter (where created_at >= ${oneDayAgo})`.as("last24h"),
        last7d: sql<number>`count(*)`.as("last7d"),
        lastAt: sql<string>`max(created_at)`.as("last_at"),
      })
        .from(pendingConversions)
        .where(gte(sql`created_at`, sevenDaysAgo))
        .groupBy(sql`status`);

      const gConvMap = new Map(gConvStats.map(r => [r.status, r]));
      const firedRow = gConvMap.get("fired");
      const blockedRow = gConvMap.get("fraud_blocked");
      const pendingRow = gConvMap.get("pending");

      const googleServerEvents = [
        {
          event: "conversion (Purchase)",
          last24h: Number(firedRow?.last24h ?? 0),
          last7d: Number(firedRow?.last7d ?? 0),
          errors24h: Number(blockedRow?.last24h ?? 0),
          errors7d: Number(blockedRow?.last7d ?? 0),
          lastFired: firedRow?.lastAt || null,
          pending: Number(pendingRow?.last24h ?? 0),
          status: Number(firedRow?.last24h ?? 0) > 0 ? "active" as const : Number(firedRow?.last7d ?? 0) > 0 ? "idle" as const : "inactive" as const,
          type: "server" as const,
        },
      ];

      const googleClientEvents = [
        { event: "view_item", description: "Produktsider (ikke /bestill)" },
        { event: "begin_checkout", description: "Bestillingsskjema vist" },
        { event: "add_payment_info", description: "Betalingsinfo sendt" },
        { event: "generate_lead", description: "Nyhetsbrev-registrering" },
        { event: "scroll (>25%)", description: "Engasjement-signal" },
        { event: "cta_click", description: "CTA-knapp klikket" },
        { event: "page_view (GA4)", description: "Alle sider med page_type" },
      ].map(e => ({
        ...e,
        last24h: null as number | null,
        last7d: null as number | null,
        errors24h: 0,
        errors7d: 0,
        lastFired: null as string | null,
        status: "configured" as const,
        type: "client" as const,
      }));

      const google = [...googleServerEvents, ...googleClientEvents];

      const hasGoogleAds = !!(process.env.GOOGLE_ADS_CUSTOMER_ID && process.env.GOOGLE_ADS_DEVELOPER_TOKEN);
      const hasConversionLabel = !!process.env.GOOGLE_ADS_CONVERSION_LABEL;

      const totalFbSent = facebook.reduce((s, e) => s + e.last7d, 0);
      const totalFbErrors = facebook.reduce((s, e) => s + e.errors7d, 0);
      const fbHealthScore = totalFbSent + totalFbErrors > 0
        ? Math.round((totalFbSent / (totalFbSent + totalFbErrors)) * 100)
        : 100;

      const gFired7d = Number(firedRow?.last7d ?? 0);
      const gBlocked7d = Number(blockedRow?.last7d ?? 0);
      const gHealthScore = gFired7d + gBlocked7d > 0
        ? Math.round((gFired7d / (gFired7d + gBlocked7d)) * 100)
        : 100;

      res.json({
        facebook,
        google,
        summary: {
          fbTotalSent7d: totalFbSent,
          fbTotalErrors7d: totalFbErrors,
          fbHealthScore,
          gTotalFired7d: gFired7d,
          gTotalBlocked7d: gBlocked7d,
          gHealthScore,
        },
        config: {
          googleTagId: "G-D0N8CSE2CC",
          googleAdsId: hasGoogleAds ? `AW-${(process.env.GOOGLE_ADS_CUSTOMER_ID || "").replace(/-/g, "")}` : "",
          conversionLabel: hasConversionLabel ? "(konfigurert)" : "(ikke satt)",
          enhancedConversions: true,
          fbPixelId: process.env.FB_PIXEL_ID || "",
          googleAdsConnected: hasGoogleAds,
        },
      });
    } catch (error: unknown) {
      logger.error("MarketingPlatform", "Tracking health error", { error: String(error) });
      res.status(500).json({ error: String(error) });
    }
  });

  app.get("/api/auth/gsc/authorize", requireAdmin, async (req: Request, res: Response) => {
    const clientId = process.env.GOOGLE_ADS_CLIENT_ID;
    if (!clientId) {
      return res.status(500).json({ error: "GOOGLE_ADS_CLIENT_ID ikke konfigurert" });
    }

    // Task #392 — bevar return_to slik at OAuth-callback kan sende admin
    // tilbake til siden de startet flowen fra (f.eks. /admin/koblinger/ga4).
    // Vi tillater bare interne /admin-paths for å unngå open-redirect.
    const rawReturnTo = typeof req.query.return_to === "string" ? req.query.return_to : "";
    const safeReturnTo = rawReturnTo.startsWith("/admin") && !rawReturnTo.startsWith("//")
      ? rawReturnTo
      : "/admin";

    const state = crypto.randomBytes(32).toString("hex");
    // Vi koder return-to inn i samme sync_frequency-celle som state slik at
    // callback kan slå opp den samme raden uten å trenge cookies/sessions.
    const encodedReturnTo = Buffer.from(safeReturnTo, "utf8").toString("base64url");
    const stateData = `oauth_state:${state}:${Date.now()}:${encodedReturnTo}`;
    const existing = await db.select().from(adPlatformConnections).where(eq(adPlatformConnections.platform, "google_search_console"));
    if (existing.length > 0) {
      await db.update(adPlatformConnections)
        .set({ syncFrequency: stateData, updatedAt: new Date() })
        .where(eq(adPlatformConnections.platform, "google_search_console"));
    } else {
      await db.insert(adPlatformConnections).values({
        platform: "google_search_console",
        status: "disconnected",
        syncFrequency: stateData,
      });
    }

    const redirectUri = `${process.env.BASE_URL || "https://betakaroten.plus"}/api/auth/gsc/callback`;
    const scope = "https://www.googleapis.com/auth/webmasters.readonly https://www.googleapis.com/auth/analytics.readonly";
    const authUrl = `https://accounts.google.com/o/oauth2/v2/auth?client_id=${clientId}&redirect_uri=${encodeURIComponent(redirectUri)}&response_type=code&scope=${encodeURIComponent(scope)}&access_type=offline&prompt=consent&state=${state}`;

    res.json({ authUrl });
  });

  app.get("/api/auth/gsc/callback", async (req: Request, res: Response) => {
    const baseUrl = process.env.BASE_URL || "https://betakaroten.plus";
    // Default fallback hvis vi mangler stored state — bevarer gammel oppførsel
    // (redirect til /admin) men flyt-en vil bli erstattet etter state-lookup.
    let returnTo = "/admin";
    const buildRedirect = (params: Record<string, string>) => {
      const sep = returnTo.includes("?") ? "&" : "?";
      const qs = new URLSearchParams(params).toString();
      return `${baseUrl}${returnTo}${sep}${qs}`;
    };

    try {
      const { code, state, error: oauthError } = req.query;

      if (oauthError) {
        return res.redirect(buildRedirect({ gsc_error: String(oauthError) }));
      }
      if (!code || typeof code !== "string") {
        return res.status(400).send("Mangler autorisasjonskode");
      }

      const gscConn = await db.select().from(adPlatformConnections).where(eq(adPlatformConnections.platform, "google_search_console"));
      const storedState = gscConn[0]?.syncFrequency;
      if (!state || typeof state !== "string" || !storedState?.startsWith(`oauth_state:${state}:`)) {
        return res.status(403).send("Ugyldig eller utløpt OAuth state-parameter. Prøv å koble til på nytt.");
      }

      // Format: oauth_state:<state>:<ts>[:<base64url-return-to>]
      const stateParts = storedState.split(":");
      const stateTimestamp = parseInt(stateParts[2]);
      if (Date.now() - stateTimestamp > 10 * 60 * 1000) {
        return res.status(403).send("OAuth state utløpt. Prøv igjen.");
      }

      // Task #392 — gjenopprett return_to fra state-cellen. Tom/ugyldig
      // verdi faller tilbake til /admin (samme oppførsel som før).
      if (stateParts.length >= 4 && stateParts[3]) {
        try {
          const decoded = Buffer.from(stateParts[3], "base64url").toString("utf8");
          if (decoded.startsWith("/admin") && !decoded.startsWith("//")) {
            returnTo = decoded;
          }
        } catch {
          // ignorer korrupt return_to og bruk default
        }
      }

      const clientId = process.env.GOOGLE_ADS_CLIENT_ID!;
      const clientSecret = process.env.GOOGLE_ADS_CLIENT_SECRET!;
      const redirectUri = `${process.env.BASE_URL || "https://betakaroten.plus"}/api/auth/gsc/callback`;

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
        logger.error("MarketingPlatform", "GSC OAuth token exchange failed", { status: String(tokenRes.status), body: errorBody });
        return res.redirect(buildRedirect({ gsc_error: "Token exchange failed: " + tokenRes.status }));
      }

      const tokenData = await tokenRes.json() as { access_token?: string; refresh_token?: string; expires_in?: number };
      if (!tokenData.refresh_token) {
        return res.status(400).send("Ingen refresh token mottatt. Prøv igjen med prompt=consent.");
      }

      const now = new Date();
      const tokenExpiry = tokenData.expires_in ? new Date(Date.now() + tokenData.expires_in * 1000) : null;
      const siteUrl = process.env.GSC_SITE_URL || process.env.PUBLIC_BASE_URL || "https://betakaroten.plus";

      if (gscConn.length > 0) {
        await db.update(adPlatformConnections)
          .set({
            accessToken: tokenData.access_token,
            refreshToken: tokenData.refresh_token,
            tokenExpiresAt: tokenExpiry,
            accountId: siteUrl,
            accountName: "Google Search Console",
            status: "connected",
            syncError: null,
            syncFrequency: "daily",
            consecutiveErrors: 0,
            updatedAt: now,
          })
          .where(eq(adPlatformConnections.platform, "google_search_console"));
      } else {
        await db.insert(adPlatformConnections).values({
          platform: "google_search_console",
          accessToken: tokenData.access_token,
          refreshToken: tokenData.refresh_token,
          tokenExpiresAt: tokenExpiry,
          accountId: siteUrl,
          accountName: "Google Search Console",
          status: "connected",
        });
      }

      logger.error("MarketingPlatform", "Google Search Console refresh token saved successfully", {});
      res.redirect(buildRedirect({ gsc_connected: "1" }));
    } catch (error: unknown) {
      logger.error("MarketingPlatform", "GSC OAuth callback error", { error: String(error) });
      res.status(500).send(`OAuth-feil: ${String(error)}`);
    }
  });

  app.get("/api/gsc/status", requireAdmin, async (_req: Request, res: Response) => {
    try {
      const conn = await db.select().from(adPlatformConnections)
        .where(eq(adPlatformConnections.platform, "google_search_console"))
        .limit(1);

      if (conn.length === 0) {
        return res.json({ connected: false });
      }

      res.json({
        connected: conn[0].status === "connected",
        siteUrl: conn[0].accountId,
        lastSync: conn[0].lastSyncAt,
        lastSuccessfulSync: conn[0].lastSuccessfulSync,
        syncError: conn[0].syncError,
        consecutiveErrors: conn[0].consecutiveErrors,
      });
    } catch (error: unknown) {
      res.status(500).json({ error: String(error) });
    }
  });

  app.post("/api/gsc/test", requireAdmin, async (_req: Request, res: Response) => {
    try {
      const { testGSCConnection } = await import("../google-search-console");
      const result = await testGSCConnection();
      res.json(result);
    } catch (error: unknown) {
      res.status(500).json({ success: false, error: String(error) });
    }
  });

  app.post("/api/gsc/sync", requireAdmin, async (_req: Request, res: Response) => {
    try {
      const { syncGSCData } = await import("../google-search-console");
      const result = await syncGSCData();
      res.json(result);
    } catch (error: unknown) {
      const { GSCAuthError } = await import("../google-search-console");
      if (error instanceof GSCAuthError) {
        return res.status(401).json({ error: (error as Error).message, authError: true });
      }
      res.status(500).json({ error: String(error) });
    }
  });

  app.get("/api/gsc/performance", requireAdmin, async (req: Request, res: Response) => {
    try {
      const days = parseInt(req.query.days as string) || 28;
      const dimension = (req.query.dimension as string) || "query";
      const now = new Date();
      const endDate = new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000);
      const startDate = new Date(endDate.getTime() - days * 24 * 60 * 60 * 1000);
      const formatDate = (d: Date) => d.toISOString().split("T")[0];

      const { fetchSearchPerformance } = await import("../google-search-console");
      const data = await fetchSearchPerformance(
        formatDate(startDate),
        formatDate(endDate),
        [dimension],
        500,
      );
      res.json(data);
    } catch (error: unknown) {
      const { GSCAuthError } = await import("../google-search-console");
      if (error instanceof GSCAuthError) {
        return res.status(401).json({ error: (error as Error).message, authError: true });
      }
      res.status(500).json({ error: String(error) });
    }
  });

  app.get("/api/gsc/quick-wins", requireAdmin, async (_req: Request, res: Response) => {
    try {
      const { getQuickWinKeywords } = await import("../google-search-console");
      const keywords = await getQuickWinKeywords();
      res.json(keywords);
    } catch (error: unknown) {
      const { GSCAuthError } = await import("../google-search-console");
      if (error instanceof GSCAuthError) {
        return res.status(401).json({ error: (error as Error).message, authError: true });
      }
      res.status(500).json({ error: String(error) });
    }
  });

  app.get("/api/gsc/comparison", requireAdmin, async (_req: Request, res: Response) => {
    try {
      const { fetchPerformanceComparison } = await import("../google-search-console");
      const comparison = await fetchPerformanceComparison();
      res.json(comparison);
    } catch (error: unknown) {
      const { GSCAuthError } = await import("../google-search-console");
      if (error instanceof GSCAuthError) {
        return res.status(401).json({ error: (error as Error).message, authError: true });
      }
      res.status(500).json({ error: String(error) });
    }
  });

  app.post("/api/gsc/inspect-urls", requireAdmin, async (req: Request, res: Response) => {
    try {
      const { urls } = req.body;
      if (!Array.isArray(urls) || urls.length === 0) {
        return res.status(400).json({ error: "urls array required" });
      }
      const { getIndexingStatus } = await import("../google-search-console");
      const results = await getIndexingStatus(urls);
      res.json(results);
    } catch (error: unknown) {
      res.status(500).json({ error: String(error) });
    }
  });

  app.get("/api/gsc/sitemaps", requireAdmin, async (_req: Request, res: Response) => {
    try {
      const { listSitemaps } = await import("../google-search-console");
      const sitemaps = await listSitemaps();
      res.json(sitemaps);
    } catch (error: unknown) {
      res.status(500).json({ error: String(error) });
    }
  });

  app.post("/api/gsc/submit-sitemap", requireAdmin, async (req: Request, res: Response) => {
    try {
      const { sitemapUrl } = req.body;
      if (!sitemapUrl) {
        return res.status(400).json({ error: "sitemapUrl required" });
      }
      const { submitSitemap } = await import("../google-search-console");
      await submitSitemap(sitemapUrl);
      res.json({ success: true });
    } catch (error: unknown) {
      res.status(500).json({ error: String(error) });
    }
  });

  app.post("/api/marketing/disconnect-gsc", requireAdmin, async (_req: Request, res: Response) => {
    try {
      await db.update(adPlatformConnections)
        .set({
          status: "disconnected",
          accessToken: null,
          refreshToken: null,
          syncError: null,
          consecutiveErrors: 0,
          updatedAt: new Date(),
        })
        .where(eq(adPlatformConnections.platform, "google_search_console"));
      res.json({ success: true });
    } catch (error: unknown) {
      res.status(500).json({ error: String(error) });
    }
  });
}
