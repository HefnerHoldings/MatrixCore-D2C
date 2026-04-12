import type { Express, Request, Response, NextFunction } from "express";
import { requireAdmin } from "../auth";
import { parseDateRange } from "./shared";
import { db } from "../db";
import { adSpend, adPlatformConnections, marketingWebhookKeys, webhookSyncLog, adLevelPerformance, adSearchTerms, adOptimizationReports, fbEventLog, pendingConversions } from "@shared/schema";
import { eq, gte, and, sql, desc, lte, asc } from "drizzle-orm";
import * as crypto from "crypto";
import rateLimit from "express-rate-limit";
import { z } from "zod";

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

    (req as any).webhookKeyId = matchedKey.id;
    (req as any).webhookKeyPlatform = matchedKey.platform;
    next();
  } catch (error) {
    console.error("Webhook key validation error:", error);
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

export function registerMarketingRoutes(app: Express) {
  app.get("/api/marketing/ad-spend", requireAdmin, async (req, res) => {
    try {
      const { startDate, endDate } = parseDateRange(req.query as any, 30);
      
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
    } catch (error) {
      console.error("Ad spend summary error:", error);
      res.status(500).json({ error: "Kunne ikke hente annonsedata" });
    }
  });

  app.get("/api/marketing/connections", requireAdmin, async (req, res) => {
    try {
      const connections = await db.select().from(adPlatformConnections);
      res.json(connections);
    } catch (error) {
      console.error("Ad connections error:", error);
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
    } catch (error) {
      console.error("Add ad spend error:", error);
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
    } catch (error) {
      console.error("Create webhook key error:", error);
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
    } catch (error) {
      console.error("List webhook keys error:", error);
      res.status(500).json({ error: "Kunne ikke hente API-nøkler" });
    }
  });

  app.delete("/api/marketing/webhook-keys/:id", requireAdmin, async (req, res) => {
    try {
      await db.update(marketingWebhookKeys)
        .set({ isActive: false })
        .where(eq(marketingWebhookKeys.id, req.params.id));
      res.json({ success: true });
    } catch (error) {
      console.error("Delete webhook key error:", error);
      res.status(500).json({ error: "Kunne ikke deaktivere API-nøkkel" });
    }
  });

  app.get("/api/marketing/webhook-log", requireAdmin, async (req, res) => {
    try {
      const logs = await db.select().from(webhookSyncLog)
        .orderBy(desc(webhookSyncLog.createdAt))
        .limit(50);
      res.json(logs);
    } catch (error) {
      console.error("Webhook log error:", error);
      res.status(500).json({ error: "Kunne ikke hente sync-logg" });
    }
  });

  app.post("/api/webhooks/ad-spend", webhookLimiter, validateWebhookKey, async (req: Request, res: Response) => {
    const keyId = (req as any).webhookKeyId;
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
      const keyPlatform = (req as any).webhookKeyPlatform;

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
        } catch (entryError: any) {
          errored++;
          errors.push(`Error for campaign ${entry.campaignId}: ${entryError.message}`);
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

      console.log(`[webhook] Ad spend sync: ${imported} imported, ${updated} updated, ${errored} errors from ${ipAddress}`);

      res.json({
        success: true,
        imported,
        updated,
        errored,
        errors: errors.length > 0 ? errors : undefined,
      });
    } catch (error: any) {
      console.error("Webhook ad-spend error:", error);

      try {
        await db.insert(webhookSyncLog).values({
          keyId,
          platform: "unknown",
          entriesImported: 0,
          entriesUpdated: 0,
          entriesErrored: 1,
          errorDetails: [error.message],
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
    } catch (error) {
      console.error("Test webhook error:", error);
      res.status(500).json({ error: "Kunne ikke opprette testdata" });
    }
  });

  app.post("/api/marketing/sync-now", requireAdmin, async (req: Request, res: Response) => {
    try {
      const { processAdSync } = await import("../scheduler/index");
      const result = await processAdSync(true);
      res.json({ success: true, ...result });
    } catch (error: any) {
      console.error("Manual sync error:", error);
      res.status(500).json({ error: error.message || "Sync feilet" });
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
    } catch (error: any) {
      res.status(500).json({ error: error.message });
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
    } catch (error: any) {
      console.error("Connect platform error:", error);
      res.status(500).json({ error: error.message || "Tilkobling feilet" });
    }
  });

  app.post("/api/marketing/disconnect/:platform", requireAdmin, async (req: Request, res: Response) => {
    try {
      const { platform } = req.params;
      await db.update(adPlatformConnections)
        .set({ status: "disconnected", accessToken: null, refreshToken: null, syncError: null, consecutiveErrors: 0, updatedAt: new Date() })
        .where(eq(adPlatformConnections.platform, platform));
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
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

    console.log("[OAuth] Authorize URL generated, state saved to DB");
    res.json({ authUrl });
  });

  app.get("/api/auth/google-ads/callback", async (req: Request, res: Response) => {
    try {
      const { code, state, error: oauthError } = req.query;
      console.log("[OAuth] Callback received", { hasCode: !!code, hasState: !!state, error: oauthError });

      if (oauthError) {
        console.error("[OAuth] Google returned error:", oauthError);
        return res.redirect(`${process.env.BASE_URL || "https://betakaroten.plus"}/admin?google_ads_error=${encodeURIComponent(String(oauthError))}`);
      }
      if (!code || typeof code !== "string") {
        return res.status(400).send("Mangler autorisasjonskode");
      }

      const googleConn = await db.select().from(adPlatformConnections).where(eq(adPlatformConnections.platform, "google"));
      const storedState = googleConn[0]?.syncFrequency;
      if (!state || typeof state !== "string" || !storedState?.startsWith(`oauth_state:${state}:`)) {
        console.error("[OAuth] State mismatch", { receivedState: state, storedState });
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
        console.error("[OAuth] Google Ads token exchange failed:", tokenRes.status, errorBody);
        return res.redirect(`${process.env.BASE_URL || "https://betakaroten.plus"}/admin?google_ads_error=${encodeURIComponent("Token exchange failed: " + tokenRes.status)}`);
      }

      const tokenData = await tokenRes.json() as any;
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

      console.log("[OAuth] Google Ads refresh token saved — redirecting to account selector");
      res.redirect(`${process.env.BASE_URL || "https://betakaroten.plus"}/admin?google_ads_select_account=1`);
    } catch (error: any) {
      console.error("Google OAuth callback error:", error);
      res.status(500).send(`OAuth-feil: ${error.message}`);
    }
  });

  app.get("/api/auth/google-ads/accounts", requireAdmin, async (_req: Request, res: Response) => {
    try {
      const googleConn = await db.select().from(adPlatformConnections).where(eq(adPlatformConnections.platform, "google"));
      if (googleConn.length === 0 || !googleConn[0].refreshToken) {
        return res.status(400).json({ error: "Google Ads er ikke autentisert ennå. Kjør OAuth-flyten først." });
      }

      const { listAccessibleCustomers } = await import("../google-ads");
      const accounts = await listAccessibleCustomers(googleConn[0].refreshToken);
      res.json({ accounts, currentAccountId: googleConn[0].accountId || null });
    } catch (error: any) {
      console.error("[Google Ads] List accounts error:", error);
      res.status(500).json({ error: error.message });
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

      console.log(`[Google Ads] Account selected and verified: ${cleanId} (${resolvedName})`);
      res.json({ success: true, accountId: cleanId, accountName: resolvedName });
    } catch (error: any) {
      console.error("[Google Ads] Select account error:", error);
      res.status(500).json({ error: error.message });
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
    } catch (error: any) {
      res.status(500).json({ error: error.message });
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
    } catch (error: any) {
      res.status(500).json({ error: error.message });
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
    } catch (error: any) {
      res.status(500).json({ error: error.message });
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
    } catch (error: any) {
      console.error("AI optimize error:", error);
      res.status(500).json({ error: error.message || "AI-optimalisering feilet" });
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
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/marketing/conversions/reprocess-expired", requireAdmin, async (_req: Request, res: Response) => {
    try {
      const expired = await db.execute(sql`
        SELECT id, woo_order_id FROM pending_conversions
        WHERE status = 'expired' AND woo_order_id IS NOT NULL
      `);
      const rows = (expired.rows || expired) as any[];
      let requeued = 0;
      for (const row of rows) {
        await db.execute(sql`
          UPDATE pending_conversions
          SET status = 'pending', cancel_reason = NULL, cancelled_at = NULL, fired_at = NULL
          WHERE id = ${row.id}
        `);
        requeued++;
      }
      console.log(`[Conversions] Reprocessing ${requeued} expired conversions`);
      if (requeued > 0) {
        const { retryFailedConversions } = await import("../delayed-conversion");
        let totalRetried = 0;
        let sweep = 0;
        const MAX_SWEEPS = 25;
        while (sweep < MAX_SWEEPS) {
          sweep++;
          const result = await retryFailedConversions();
          if (typeof result === 'object' && result && 'retried' in result) {
            totalRetried += (result as any).retried || 0;
            if ((result as any).retried === 0) break;
          } else {
            break;
          }
        }
        console.log(`[Conversions] Completed ${sweep} sweeps, ${totalRetried} total retried`);
      }
      res.json({ requeued, message: `${requeued} utløpte konverteringer satt tilbake til ventende for re-prosessering` });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/marketing/optimization-reports", requireAdmin, async (_req: Request, res: Response) => {
    try {
      const reports = await db.select().from(adOptimizationReports)
        .orderBy(desc(adOptimizationReports.createdAt))
        .limit(10);
      res.json(reports);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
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
    } catch (error: any) {
      console.error("Tracking health error:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/auth/gsc/authorize", requireAdmin, async (_req: Request, res: Response) => {
    const clientId = process.env.GOOGLE_ADS_CLIENT_ID;
    if (!clientId) {
      return res.status(500).json({ error: "GOOGLE_ADS_CLIENT_ID ikke konfigurert" });
    }

    const state = crypto.randomBytes(32).toString("hex");
    const stateData = `oauth_state:${state}:${Date.now()}`;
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
    try {
      const { code, state, error: oauthError } = req.query;

      if (oauthError) {
        return res.redirect(`${process.env.BASE_URL || "https://betakaroten.plus"}/admin?gsc_error=${encodeURIComponent(String(oauthError))}`);
      }
      if (!code || typeof code !== "string") {
        return res.status(400).send("Mangler autorisasjonskode");
      }

      const gscConn = await db.select().from(adPlatformConnections).where(eq(adPlatformConnections.platform, "google_search_console"));
      const storedState = gscConn[0]?.syncFrequency;
      if (!state || typeof state !== "string" || !storedState?.startsWith(`oauth_state:${state}:`)) {
        return res.status(403).send("Ugyldig eller utløpt OAuth state-parameter. Prøv å koble til på nytt.");
      }

      const stateTimestamp = parseInt(storedState.split(":")[2]);
      if (Date.now() - stateTimestamp > 10 * 60 * 1000) {
        return res.status(403).send("OAuth state utløpt. Prøv igjen.");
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
        console.error("[GSC OAuth] Token exchange failed:", tokenRes.status, errorBody);
        return res.redirect(`${process.env.BASE_URL || "https://betakaroten.plus"}/admin?gsc_error=${encodeURIComponent("Token exchange failed: " + tokenRes.status)}`);
      }

      const tokenData = await tokenRes.json() as any;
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

      console.log("[OAuth] Google Search Console refresh token saved successfully");
      res.redirect(`${process.env.BASE_URL || "https://betakaroten.plus"}/admin?gsc_connected=1`);
    } catch (error: any) {
      console.error("GSC OAuth callback error:", error);
      res.status(500).send(`OAuth-feil: ${error.message}`);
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
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/gsc/test", requireAdmin, async (_req: Request, res: Response) => {
    try {
      const { testGSCConnection } = await import("../google-search-console");
      const result = await testGSCConnection();
      res.json(result);
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.post("/api/gsc/sync", requireAdmin, async (_req: Request, res: Response) => {
    try {
      const { syncGSCData } = await import("../google-search-console");
      const result = await syncGSCData();
      res.json(result);
    } catch (error: any) {
      const { GSCAuthError } = await import("../google-search-console");
      if (error instanceof GSCAuthError) {
        return res.status(401).json({ error: error.message, authError: true });
      }
      res.status(500).json({ error: error.message });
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
    } catch (error: any) {
      const { GSCAuthError } = await import("../google-search-console");
      if (error instanceof GSCAuthError) {
        return res.status(401).json({ error: error.message, authError: true });
      }
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/gsc/quick-wins", requireAdmin, async (_req: Request, res: Response) => {
    try {
      const { getQuickWinKeywords } = await import("../google-search-console");
      const keywords = await getQuickWinKeywords();
      res.json(keywords);
    } catch (error: any) {
      const { GSCAuthError } = await import("../google-search-console");
      if (error instanceof GSCAuthError) {
        return res.status(401).json({ error: error.message, authError: true });
      }
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/gsc/comparison", requireAdmin, async (_req: Request, res: Response) => {
    try {
      const { fetchPerformanceComparison } = await import("../google-search-console");
      const comparison = await fetchPerformanceComparison();
      res.json(comparison);
    } catch (error: any) {
      const { GSCAuthError } = await import("../google-search-console");
      if (error instanceof GSCAuthError) {
        return res.status(401).json({ error: error.message, authError: true });
      }
      res.status(500).json({ error: error.message });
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
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/gsc/sitemaps", requireAdmin, async (_req: Request, res: Response) => {
    try {
      const { listSitemaps } = await import("../google-search-console");
      const sitemaps = await listSitemaps();
      res.json(sitemaps);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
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
    } catch (error: any) {
      res.status(500).json({ error: error.message });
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
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });
}
