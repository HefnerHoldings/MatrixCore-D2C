import type { Express, Request, Response } from "express";
import { db } from "../db";
import { requireAdmin } from "../auth";
import {
  orders,
  subscriptions,
  productInventory,
  productReviews,
  articles,
  adCampaigns,
  adCreatives,
  webhooks,
  fronts,
  wooSyncLog,
  systemSettings,
  communicationLogs,
  videoRenderJobs,
  scheduleRuns,
  aiAuditLogs,
  apiRequestCounts,
  mediaAssets,
  users,
} from "@shared/schema";
import { pspWebhookEvents } from "@shared/schema/payments";
import { sql, eq, and, gte, ne, inArray, isNull, lt } from "drizzle-orm";
import { z } from "zod";
import { setSystemSetting } from "../storage/fronts";

const CACHE_TTL_MS = 30_000;
let cache: { at: number; data: SidebarCountsResponse } | null = null;

export interface SidebarCountsResponse {
  hubs: Record<string, Record<string, number>>;
  /** Task #393 — antall kilder med siste auto-helse-sjekk i status `crit`.
   *  Eksponert som top-level felt i tillegg til `hubs.koblinger["koblinger-helse-feil"]`
   *  så eksterne klienter (dashboards, varsler) kan lese verdien direkte. */
  sourceHealthCritical: number;
  /** Task #900 — true hvis storefront-bakgrunnsjobben har talt
   *  `consecutiveFailures >= failureThreshold` på siste tikk. Brukes
   *  til å render rød pil i venstre rail på `matrixcore → Storefront-
   *  deploy`-lenken. */
  storefrontDown: boolean;
  generatedAt: string;
  durationMs: number;
}

function startOfTodayUtc(): Date {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  return d;
}

async function buildCounts(): Promise<SidebarCountsResponse> {
  const t0 = Date.now();
  const today = startOfTodayUtc();
  const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);

  const { countSourceHealthCritical } = await import("../jobs/source-health-check");

  // Task #900 — Storefront live-status. Vi leser den lagrede health-
  // snapshotet rett fra system_settings (samme blob som scheduler-en
  // skriver). Hvis blobben er fraværende eller ikke har health-feltet,
  // er storefronten "ikke nede" — vi vil ikke utløse alarm før første
  // probe har kjørt.
  let storefrontDown = false;
  try {
    const cfgRow = await db
      .select()
      .from(systemSettings)
      .where(eq(systemSettings.key, "storefront_deploy_config"))
      .limit(1);
    const blob = (cfgRow[0]?.value ?? null) as
      | { health?: { consecutiveFailures?: number; failureThreshold?: number; enabled?: boolean } }
      | null;
    const h = blob?.health;
    if (h && h.enabled !== false) {
      const failures = Number(h.consecutiveFailures ?? 0);
      const threshold = Number(h.failureThreshold ?? 3);
      storefrontDown = failures >= threshold && threshold >= 1;
    }
  } catch {
    // Hvis lesningen feiler beholder vi storefrontDown=false — bedre å
    // ikke vise rød pil enn å vise falsk alarm.
  }

  const fifteenMinAgo = new Date(Date.now() - 15 * 60 * 1000);

  const [
    ordersToday,
    activeSubs,
    fraudHeld,
    lowStock,
    pendingReviews,
    totalArticles,
    pendingArticleReview,
    activeCampaigns,
    totalCreatives,
    totalWebhooks,
    activeFronts,
    totalSyncLogs,
    syncFailures,
    sourceHealthCritical,
    outboxFailedLast24h,
    studioRenderActive,
    scheduleActive,
    syncActive,
    pspUnprocessed,
  ] = await Promise.all([
    db.select({ c: sql<number>`count(*)::int` }).from(orders).where(gte(orders.createdAt, today)),
    db.select({ c: sql<number>`count(*)::int` }).from(subscriptions).where(eq(subscriptions.status, "active")),
    db.select({ c: sql<number>`count(*)::int` }).from(orders).where(
      and(
        gte(orders.fraudScore, 70),
        eq(orders.fraudReviewed, false),
      ),
    ),
    db.select({ c: sql<number>`count(*)::int` }).from(productInventory).where(
      sql`${productInventory.stockQuantity} <= ${productInventory.lowStockThreshold}`,
    ),
    db.select({ c: sql<number>`count(*)::int` }).from(productReviews).where(eq(productReviews.status, "pending")),
    db.select({ c: sql<number>`count(*)::int` }).from(articles),
    db.select({ c: sql<number>`count(*)::int` }).from(articles).where(eq(articles.reviewStatus, "pending_review")),
    db.select({ c: sql<number>`count(*)::int` }).from(adCampaigns).where(eq(adCampaigns.status, "active")),
    db.select({ c: sql<number>`count(*)::int` }).from(adCreatives),
    db.select({ c: sql<number>`count(*)::int` }).from(webhooks).where(eq(webhooks.isActive, true)),
    db.select({ c: sql<number>`count(*)::int` }).from(fronts).where(eq(fronts.isActive, true)),
    db.select({ c: sql<number>`count(*)::int` }).from(wooSyncLog),
    db.select({ c: sql<number>`count(*)::int` }).from(wooSyncLog).where(
      and(gte(wooSyncLog.startedAt, dayAgo), ne(wooSyncLog.status, "success")),
    ),
    countSourceHealthCritical(),
    // Task #395 — Utboks-badge: failed/bouncing siste 24t.
    db.select({ c: sql<number>`count(*)::int` }).from(communicationLogs).where(
      and(
        eq(communicationLogs.channel, "email"),
        sql`${communicationLogs.status} in ('failed','bouncing')`,
        gte(communicationLogs.createdAt, dayAgo),
      ),
    ),
    db.select({ c: sql<number>`count(*)::int` }).from(videoRenderJobs).where(
      inArray(videoRenderJobs.status, ["pending", "processing"]),
    ),
    // Task #429 — Aktive plan-/innholdskjøringer for matrixcore Driftskø-badge.
    db.select({ c: sql<number>`count(*)::int` }).from(scheduleRuns).where(
      inArray(scheduleRuns.status, ["queued", "running", "scheduled", "dispatching"]),
    ),
    // Task #429 — Aktiv Woo-sync siste 24t. Vi teller distinkte sync_type-
    // strømmer hvor minst én rad er i ikke-terminal status (running/pending/
    // partial). Distinct hindrer overcount når samme sync-strøm har flere
    // historiske rader, og holder badgen i tråd med UI-en (som viser én
    // "siste status" per strøm).
    db.select({
      c: sql<number>`count(distinct ${wooSyncLog.syncType})::int`,
    }).from(wooSyncLog).where(
      and(
        gte(wooSyncLog.startedAt, dayAgo),
        sql`${wooSyncLog.status} in ('running','pending','partial')`,
      ),
    ),
    // Task #3153 — Uprosesserte PSP-webhook-events eldre enn 15 min.
    db.select({ c: sql<number>`count(*)::int` }).from(pspWebhookEvents).where(
      and(isNull(pspWebhookEvents.processedAt), lt(pspWebhookEvents.createdAt, fifteenMinAgo)),
    ),
  ]);

  const v = (rows: { c: number }[]) => Number(rows[0]?.c ?? 0);

  const hubs: Record<string, Record<string, number>> = {
    nettbutikk: {
      ordre: v(ordersToday),
      abo: v(activeSubs),
      svindel: v(fraudHeld),
      lager: v(lowStock),
      anm: v(pendingReviews),
    },
    innhold: {
      art: v(totalArticles),
      review: v(pendingArticleReview),
    },
    marked: {
      kamp: v(activeCampaigns),
      ann: v(totalCreatives),
      utboks: v(outboxFailedLast24h),
      "studio-ko": v(studioRenderActive),
      studioRenderActive: v(studioRenderActive),
    },
    koblinger: {
      butikker: v(activeFronts),
      webhooks: v(totalWebhooks),
      synclog: v(totalSyncLogs),
      feil: v(syncFailures),
      "koblinger-helse-feil": Number(sourceHealthCritical ?? 0),
      "psp-hendelser": v(pspUnprocessed),
    },
    matrixcore: {
      // Task #429 — Driftskø-badge: sum av aktive jobber på tvers av faner
      // (video-render + plan-/innholdskjøringer + Woo-sync).
      driftsko: v(studioRenderActive) + v(scheduleActive) + v(syncActive),
      // Task #900 — 1 hvis live-statussjekken har talt threshold mange
      // mislykkede prober på rad. Brukes som signal av venstre rail
      // (rendres som rød pil på "Storefront-deploy").
      "storefront-deploy": storefrontDown ? 1 : 0,
    },
  };

  return {
    hubs,
    sourceHealthCritical: Number(sourceHealthCritical ?? 0),
    storefrontDown,
    generatedAt: new Date().toISOString(),
    durationMs: Date.now() - t0,
  };
}

export function registerSidebarCountsRoutes(app: Express) {
  app.get("/api/admin/sidebar-counts", requireAdmin, async (_req: Request, res: Response) => {
    try {
      const now = Date.now();
      if (cache && now - cache.at < CACHE_TTL_MS) {
        res.setHeader("X-Cache", "HIT");
        return res.json(cache.data);
      }
      const data = await buildCounts();
      cache = { at: now, data };
      res.setHeader("X-Cache", "MISS");
      return res.json(data);
    } catch (err) {
      console.error("[sidebar-counts] failed", err);
      return res.status(500).json({ error: "Klarte ikke hente sidebar-tellere" });
    }
  });

  app.get("/api/admin/platform-billing", requireAdmin, async (_req: Request, res: Response) => {
    try {
      const [row] = await db
        .select()
        .from(systemSettings)
        .where(eq(systemSettings.key, "platform_billing"))
        .limit(1);
      const value = (row?.value ?? null) as null | {
        plan?: string;
        monthlyAmountOre?: number;
        currency?: string;
        nextInvoiceAt?: string;
        cardBrand?: string;
        cardLast4?: string;
        cardExpiry?: string;
        usageLimits?: {
          aiGenerations?: number;
          apiCalls?: number;
          storageGb?: number;
          users?: number;
        };
      };
      const limits = value?.usageLimits ?? {};
      return res.json({
        plan: value?.plan ?? null,
        monthlyAmountOre: typeof value?.monthlyAmountOre === "number" ? value.monthlyAmountOre : null,
        currency: value?.currency ?? "NOK",
        nextInvoiceAt: value?.nextInvoiceAt ?? null,
        cardBrand: value?.cardBrand ?? null,
        cardLast4: value?.cardLast4 ?? null,
        cardExpiry: value?.cardExpiry ?? null,
        usageLimits: {
          aiGenerations: typeof limits.aiGenerations === "number" ? limits.aiGenerations : null,
          apiCalls: typeof limits.apiCalls === "number" ? limits.apiCalls : null,
          storageGb: typeof limits.storageGb === "number" ? limits.storageGb : null,
          users: typeof limits.users === "number" ? limits.users : null,
        },
        configured: !!row,
      });
    } catch (err) {
      console.error("[platform-billing] failed", err);
      return res.status(500).json({ error: "Klarte ikke hente plattform-fakturering" });
    }
  });

  const usageLimitsSchema = z.object({
    aiGenerations: z.number().int().nonnegative().nullable(),
    apiCalls: z.number().int().nonnegative().nullable(),
    storageGb: z.number().nonnegative().nullable(),
    users: z.number().int().nonnegative().nullable(),
  });

  app.put("/api/admin/platform-billing/usage-limits", requireAdmin, async (req: Request, res: Response) => {
    const parsed = usageLimitsSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "invalid_payload", details: parsed.error.issues });
    }
    try {
      const [existing] = await db
        .select()
        .from(systemSettings)
        .where(eq(systemSettings.key, "platform_billing"))
        .limit(1);
      const previous = (existing?.value ?? {}) as Record<string, unknown>;
      const cleanLimits: Record<string, number> = {};
      for (const [k, v] of Object.entries(parsed.data)) {
        if (v != null) cleanLimits[k] = v;
      }
      const next = { ...previous, usageLimits: cleanLimits };
      await setSystemSetting("platform_billing", next);
      return res.json({ ok: true, usageLimits: parsed.data });
    } catch (err) {
      console.error("[platform-billing/usage-limits] failed", err);
      return res.status(500).json({ error: "Klarte ikke lagre forbruks-tak" });
    }
  });

  app.get("/api/admin/platform-usage", requireAdmin, async (_req: Request, res: Response) => {
    try {
      const now = new Date();
      const periodStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
      const periodEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));

      const [billingRow] = await db
        .select()
        .from(systemSettings)
        .where(eq(systemSettings.key, "platform_billing"))
        .limit(1);
      const billingValue = (billingRow?.value ?? null) as null | {
        usageLimits?: {
          aiGenerations?: number;
          apiCalls?: number;
          storageGb?: number;
          users?: number;
        };
      };
      const limits = billingValue?.usageLimits ?? {};

      // Task #1113 — `apiRows` leser nå den nye dag-aggregerte
      // `api_request_counts`-tabellen som telles av request-counter-
      // middlewaren i `server/index.ts`. Det gir oss ekte trafikk for
      // alle `/api/*`-kall (storefront, integrasjoner, webhooks) i
      // stedet for å bruke `audit_logs` (kun loggede admin-handlinger)
      // som proxy. `date` er en UTC `YYYY-MM-DD`-streng, så vi
      // sammenligner mot tilsvarende periode-grenser.
      const periodStartDate = periodStart.toISOString().slice(0, 10);
      const periodEndDate = periodEnd.toISOString().slice(0, 10);

      const [
        aiRows,
        apiRows,
        storageRows,
        userRows,
      ] = await Promise.all([
        db
          .select({ c: sql<number>`count(*)::int` })
          .from(aiAuditLogs)
          .where(and(gte(aiAuditLogs.createdAt, periodStart), sql`${aiAuditLogs.createdAt} < ${periodEnd}`)),
        db
          .select({ c: sql<number>`coalesce(sum(${apiRequestCounts.count}), 0)::bigint` })
          .from(apiRequestCounts)
          .where(and(
            gte(apiRequestCounts.date, periodStartDate),
            sql`${apiRequestCounts.date} < ${periodEndDate}`,
          )),
        db
          .select({ b: sql<number>`coalesce(sum(${mediaAssets.size}), 0)::bigint` })
          .from(mediaAssets),
        db
          .select({ c: sql<number>`count(*)::int` })
          .from(users)
          .where(eq(users.active, true)),
      ]);

      const aiUsed = Number(aiRows[0]?.c ?? 0);
      const apiUsed = Number(apiRows[0]?.c ?? 0);
      const storageBytes = Number(storageRows[0]?.b ?? 0);
      const storageGb = Math.round((storageBytes / (1024 * 1024 * 1024)) * 10) / 10;
      const usersUsed = Number(userRows[0]?.c ?? 0);

      return res.json({
        periodStart: periodStart.toISOString(),
        periodEnd: periodEnd.toISOString(),
        items: [
          {
            key: "ai-generations",
            label: "AI-genereringer",
            used: aiUsed,
            quota: typeof limits.aiGenerations === "number" ? limits.aiGenerations : null,
            unit: "",
            source: "ai_audit_logs (siden månedsstart)",
          },
          {
            key: "api-calls",
            label: "API-kall",
            used: apiUsed,
            quota: typeof limits.apiCalls === "number" ? limits.apiCalls : null,
            unit: "",
            source: "api_request_counts (siden månedsstart)",
          },
          {
            key: "storage",
            label: "Lagring",
            used: storageGb,
            quota: typeof limits.storageGb === "number" ? limits.storageGb : null,
            unit: " GB",
            source: "sum(media_assets.size)",
          },
          {
            key: "users",
            label: "Brukere",
            used: usersUsed,
            quota: typeof limits.users === "number" ? limits.users : null,
            unit: "",
            source: "users where active=true",
          },
        ],
      });
    } catch (err) {
      console.error("[platform-usage] failed", err);
      return res.status(500).json({ error: "Klarte ikke hente plattform-forbruk" });
    }
  });

  app.get("/api/admin/woo-sync/status", requireAdmin, async (_req: Request, res: Response) => {
    try {
      const [latest] = await db
        .select()
        .from(wooSyncLog)
        .orderBy(sql`${wooSyncLog.startedAt} desc`)
        .limit(1);
      const [latestInventory] = await db
        .select()
        .from(wooSyncLog)
        .where(eq(wooSyncLog.syncType, "inventory"))
        .orderBy(sql`${wooSyncLog.startedAt} desc`)
        .limit(1);
      const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
      const failuresRows = await db
        .select({ c: sql<number>`count(*)::int` })
        .from(wooSyncLog)
        .where(and(gte(wooSyncLog.startedAt, dayAgo), ne(wooSyncLog.status, "success")));
      const totalRows = await db
        .select({ c: sql<number>`count(*)::int` })
        .from(wooSyncLog)
        .where(gte(wooSyncLog.startedAt, dayAgo));
      const totalLast24h = Number(totalRows[0]?.c ?? 0);
      const failuresLast24h = Number(failuresRows[0]?.c ?? 0);
      return res.json({
        latest: latest ?? null,
        latestInventory: latestInventory ?? null,
        connected: !!latest,
        totalLast24h,
        failuresLast24h,
        successLast24h: Math.max(0, totalLast24h - failuresLast24h),
      });
    } catch (err) {
      console.error("[woo-sync-status] failed", err);
      return res.status(500).json({ error: "Klarte ikke hente Woo-sync-status" });
    }
  });

  app.get("/api/admin/orders/:id/margin", requireAdmin, async (req: Request, res: Response) => {
    try {
      const id = String(req.params.id ?? "").trim();
      const useLatest = !id || id === "latest";
      const result = await db.execute<{
        id: string;
        order_number: string | null;
        revenue_ore: number;
        cogs_ore: number;
        items: number;
      }>(sql`
        WITH target_order AS (
          SELECT o.id, o.woo_order_id AS order_number
          FROM orders o
          WHERE ${useLatest ? sql`o.payment_status = 'paid'` : sql`o.id = ${id} OR o.woo_order_id = ${id}`}
          ORDER BY o.created_at DESC
          LIMIT 1
        )
        SELECT
          t.id,
          t.order_number,
          COALESCE(SUM(oi.quantity * oi.unit_price)::int, 0) AS revenue_ore,
          COALESCE(SUM(oi.quantity * COALESCE(pe.cogs_per_unit, 0))::int, 0) AS cogs_ore,
          COALESCE(COUNT(oi.id)::int, 0) AS items
        FROM target_order t
        LEFT JOIN order_items oi ON oi.order_id = t.id
        LEFT JOIN product_economics pe ON pe.product_slug = oi.product_slug
        GROUP BY t.id, t.order_number
      `);
      const row = (result as any).rows?.[0] ?? (Array.isArray(result) ? result[0] : null);
      if (!row) {
        return res.json({
          orderId: null,
          orderNumber: null,
          revenueOre: 0,
          cogsOre: 0,
          marginOre: 0,
          marginPercent: null,
          items: 0,
          available: false,
        });
      }
      const revenue = Number(row.revenue_ore ?? 0);
      const cogs = Number(row.cogs_ore ?? 0);
      const margin = revenue - cogs;
      const marginPercent = revenue > 0 ? Math.round((margin / revenue) * 1000) / 10 : null;
      return res.json({
        orderId: row.id ?? null,
        orderNumber: row.order_number ?? null,
        revenueOre: revenue,
        cogsOre: cogs,
        marginOre: margin,
        marginPercent,
        items: Number(row.items ?? 0),
        available: true,
      });
    } catch (err) {
      console.error("[orders-margin] failed", err);
      return res.status(500).json({ error: "Klarte ikke beregne margin" });
    }
  });
}
