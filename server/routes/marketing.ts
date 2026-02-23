import type { Express, Request, Response, NextFunction } from "express";
import { requireAdmin } from "../auth";
import { parseDateRange } from "./shared";
import { db } from "../db";
import { adSpend, adPlatformConnections, marketingWebhookKeys, webhookSyncLog } from "@shared/schema";
import { eq, gte, and, sql, desc } from "drizzle-orm";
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
}
