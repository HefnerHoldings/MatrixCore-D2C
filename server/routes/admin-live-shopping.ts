// Admin-CRUD for live-shopping under Marked-huben.
// Endepunkter under /api/admin/live-shopping. Alle skrivinger og lesinger
// av et konkret show er front-isolert via session-frontId — en marketer
// scoped til front A kan ikke se eller endre shows for front B selv om
// han kjenner ID-en.

import type { Express, Request, Response, NextFunction } from "express";
import { z } from "zod";
import { db } from "../db";
import { eq, and, desc, sql } from "drizzle-orm";
import { liveShows, liveShowProducts, liveShowEvents } from "@shared/schema";
import { products as productsTable } from "@shared/schema/intelligence";
import {
  requireAdmin,
  requireSection,
  requireEditPermission,
  requireDeletePermission,
  userCanAccessFront,
  currentSessionFrontId,
} from "../auth";
import { logger } from "../logger";
import { ensureLiveShoppingTables, frontHasLiveShoppingPsp } from "../services/live-shopping-ensure";
import { channels as channelsTable, fronts as frontsTable } from "@shared/schema";
import { organizations as organizationsTable } from "@shared/schema/multi-tenant";
import { syncProductsToBambuserShow } from "../services/channels/bambuser-adapter";
import { ChannelAdapterError } from "../services/channels";
import { callAI } from "../ai-provider";
import { broadcastLive, getLiveSubscriberCount } from "../websocket";
import { logAuditSystem } from "../audit";

const slugRe = /^[a-z0-9][a-z0-9-]{0,159}$/;

// Tillatte vert-mønstre per video-type — hindrer at admin limer inn
// vilkårlige iframes (XSS / clickjacking) og at HLS peker på lokale
// adresser eller ikke-https. YouTube/Vimeo må være embed-URLer.
const HLS_URL_RE = /^https:\/\/[^\s]+\.m3u8(\?.*)?$/i;
const YOUTUBE_URL_RE = /^https:\/\/(?:www\.)?youtube(?:-nocookie)?\.com\/embed\/[A-Za-z0-9_-]{6,}(?:\?.*)?$/i;
const VIMEO_URL_RE = /^https:\/\/player\.vimeo\.com\/video\/\d+(?:\?.*)?$/i;
// Bambuser Live Video Shopping embed-URL — Bambuser publiserer hvert show
// på et fast embed-mønster `https://lcx-embed.bambuser.com/<workspace>/show/<showId>`
// (eller `embed.bambuser.com`). Tillater begge subdomenene; resten av
// pathen aksepterer alfanumeriske ID-er + bindestrek.
const BAMBUSER_URL_RE = /^https:\/\/(?:[a-z0-9-]+\.)?bambuser\.com\/[A-Za-z0-9/_-]{3,}(?:\?.*)?$/i;

function validateVideoUrl(kind: "hls" | "youtube" | "vimeo" | "bambuser", url: string): string | null {
  if (kind === "hls" && !HLS_URL_RE.test(url)) return "videoUrl må være https-URL som ender på .m3u8";
  if (kind === "youtube" && !YOUTUBE_URL_RE.test(url)) return "videoUrl må være https://www.youtube.com/embed/<id>";
  if (kind === "vimeo" && !VIMEO_URL_RE.test(url)) return "videoUrl må være https://player.vimeo.com/video/<id>";
  if (kind === "bambuser" && !BAMBUSER_URL_RE.test(url)) return "videoUrl må være https://*.bambuser.com/<show-path>";
  return null;
}

const showCreateSchema = z.object({
  frontId: z.string().min(1),
  slug: z.string().regex(slugRe, "slug må være lowercase, tall og bindestrek"),
  title: z.string().min(1).max(200),
  description: z.string().max(2000).nullable().optional(),
  videoKind: z.enum(["hls", "youtube", "vimeo", "bambuser"]).default("hls"),
  videoUrl: z.string().url().max(2000),
  posterUrl: z.string().url().max(2000).nullable().optional(),
  startAt: z.string().datetime({ offset: true }).or(z.string()),
  endAt: z.string().datetime({ offset: true }).or(z.string()),
  status: z.enum(["draft", "scheduled", "live", "ended", "archived"]).default("draft"),
  discountCode: z.string().max(50).nullable().optional(),
  // Task #2379 — valgfri kobling mot Bambuser-show-id.
  bambuserShowId: z.string().max(120).nullable().optional(),
  // Task #2603 — object-path til opplastet replay-klipp. Må starte med
  // `/objects/uploads/` slik at orphan-cleanup-jobben kan matche den mot
  // live_show_clip-kandidatene.
  replayVideoPath: z.string().min(1).max(2000).nullable().optional(),
});

const showUpdateSchema = showCreateSchema.partial().extend({
  frontId: z.undefined().optional(),
  slug: z.undefined().optional(),
});

// Admin oppgir produktet med slug; navn / pris / bilde leses fra
// produktkatalogen. Admin kan overstyre cue/varighet/pinned/posisjon, og
// kan valgfritt overstyre `priceMinor` (f.eks. live-pris) — men aldri
// trygd via klientsidig `unitPriceMinor` på storefronten.
const productCreateSchema = z.object({
  productSlug: z.string().min(1).max(160),
  cueAtSec: z.number().int().nonnegative().default(0),
  durationSec: z.number().int().positive().max(7200).default(60),
  pinned: z.boolean().default(false),
  position: z.number().int().nonnegative().default(0),
  priceMinor: z.number().int().nonnegative().optional(),
});

const productUpdateSchema = z.object({
  cueAtSec: z.number().int().nonnegative().optional(),
  durationSec: z.number().int().positive().max(7200).optional(),
  pinned: z.boolean().optional(),
  position: z.number().int().nonnegative().optional(),
  priceMinor: z.number().int().nonnegative().optional(),
});

function parseDate(input: unknown): Date | null {
  if (!input) return null;
  const d = new Date(String(input));
  return Number.isNaN(d.getTime()) ? null : d;
}

// Last show og verifiser at innlogget bruker har tilgang til fronten den
// hører til. Returnerer null + sender feilrespons hvis ikke.
async function loadShowOrForbid(req: Request, res: Response, id: string) {
  const [show] = await db.select().from(liveShows).where(eq(liveShows.id, id));
  if (!show) {
    res.status(404).json({ error: "not_found" });
    return null;
  }
  if (!userCanAccessFront(req, show.frontId)) {
    res.status(403).json({ error: "forbidden", message: "Ingen tilgang til denne fronten" });
    return null;
  }
  return show;
}

function requireFrontAccess(req: Request, res: Response, frontId: string): boolean {
  if (userCanAccessFront(req, frontId)) return true;
  res.status(403).json({ error: "forbidden", message: "Ingen tilgang til denne fronten" });
  return false;
}

// Lookup product by slug, derive name/price/image. Returner 404 hvis ukjent.
async function lookupCatalogProduct(slug: string) {
  const [p] = await db.execute(sql`
    SELECT id, name, slug FROM products WHERE slug = ${slug} LIMIT 1
  `).then((r) => ((r as { rows?: unknown[] }).rows ?? r as unknown as unknown[]) as Array<{ id: string; name: string; slug: string }>);
  return p ?? null;
}

// Best-effort default pris (øre) fra inventory hvis tilgjengelig.
async function defaultPriceMinorForProduct(productId: string): Promise<number | null> {
  try {
    const rows = await db.execute(sql`
      SELECT price_ore FROM product_inventory WHERE product_id = ${productId} ORDER BY updated_at DESC NULLS LAST LIMIT 1
    `);
    const list = ((rows as { rows?: unknown[] }).rows ?? rows as unknown as unknown[]) as Array<{ price_ore?: number | string | null }>;
    const v = list[0]?.price_ore;
    return v == null ? null : Number(v);
  } catch { return null; }
}

export function registerAdminLiveShoppingRoutes(app: Express) {
  app.get(
    "/api/admin/live-shopping",
    requireAdmin,
    requireSection("markedsforing"),
    async (req: Request, res: Response, _next: NextFunction) => {
      try {
        await ensureLiveShoppingTables();
        const sessionFrontId = currentSessionFrontId(req);
        const queryFrontId = typeof req.query.frontId === "string" && req.query.frontId.trim()
          ? req.query.frontId.trim() : null;
        // Scoped admin kan ALDRI se andre fronter — overstyr query-param.
        const effectiveFrontId = sessionFrontId ?? queryFrontId;
        if (sessionFrontId && queryFrontId && queryFrontId !== sessionFrontId) {
          return res.status(403).json({ error: "forbidden", message: "Ingen tilgang til denne fronten" });
        }
        const rows = effectiveFrontId
          ? await db.select().from(liveShows).where(eq(liveShows.frontId, effectiveFrontId)).orderBy(desc(liveShows.startAt))
          : await db.select().from(liveShows).orderBy(desc(liveShows.startAt));
        res.json({ shows: rows });
      } catch (err) {
        logger.error("AdminLiveShopping", "list failed", { err: String(err) });
        res.status(500).json({ error: "internal_error" });
      }
    },
  );

  app.post(
    "/api/admin/live-shopping",
    requireAdmin,
    requireSection("markedsforing"),
    requireEditPermission,
    async (req: Request, res: Response) => {
      try {
        await ensureLiveShoppingTables();
        const parsed = showCreateSchema.safeParse(req.body);
        if (!parsed.success) return res.status(400).json({ error: "bad_request", details: parsed.error.issues });
        if (!requireFrontAccess(req, parsed.data.frontId)) return;
        const startAt = parseDate(parsed.data.startAt);
        const endAt = parseDate(parsed.data.endAt);
        if (!startAt || !endAt) return res.status(400).json({ error: "ugyldig_dato" });
        if (endAt <= startAt) return res.status(400).json({ error: "endAt_før_startAt" });
        const urlErr = validateVideoUrl(parsed.data.videoKind, parsed.data.videoUrl);
        if (urlErr) return res.status(400).json({ error: "ugyldig_video_url", message: urlErr });

        const hasPsp = await frontHasLiveShoppingPsp(parsed.data.frontId);
        if (!hasPsp) {
          return res.status(412).json({
            error: "psp_missing",
            message: "Fronten må ha minst én Vipps- eller Apple Pay-konfigurert PSP før live-shopping kan brukes.",
          });
        }

        const userId = (req.user as { id?: string } | undefined)?.id ?? null;
        const [row] = await db.insert(liveShows).values({
          frontId: parsed.data.frontId,
          slug: parsed.data.slug,
          title: parsed.data.title,
          description: parsed.data.description ?? null,
          videoKind: parsed.data.videoKind,
          videoUrl: parsed.data.videoUrl,
          posterUrl: parsed.data.posterUrl ?? null,
          startAt,
          endAt,
          status: parsed.data.status,
          discountCode: parsed.data.discountCode ?? null,
          bambuserShowId: parsed.data.bambuserShowId ?? null,
          replayVideoPath: parsed.data.replayVideoPath ?? null,
          createdBy: userId,
        }).returning();
        res.status(201).json(row);
      } catch (err) {
        logger.error("AdminLiveShopping", "create failed", { err: String(err) });
        res.status(500).json({ error: "internal_error" });
      }
    },
  );

  app.get(
    "/api/admin/live-shopping/:id",
    requireAdmin,
    requireSection("markedsforing"),
    async (req: Request, res: Response) => {
      try {
        await ensureLiveShoppingTables();
        const show = await loadShowOrForbid(req, res, req.params.id);
        if (!show) return;
        const productRows = await db.select().from(liveShowProducts)
          .where(eq(liveShowProducts.showId, show.id))
          .orderBy(liveShowProducts.cueAtSec, liveShowProducts.position);
        res.json({ show, products: productRows });
      } catch (err) {
        logger.error("AdminLiveShopping", "get failed", { err: String(err) });
        res.status(500).json({ error: "internal_error" });
      }
    },
  );

  app.patch(
    "/api/admin/live-shopping/:id",
    requireAdmin,
    requireSection("markedsforing"),
    requireEditPermission,
    async (req: Request, res: Response) => {
      try {
        await ensureLiveShoppingTables();
        const parsed = showUpdateSchema.safeParse(req.body);
        if (!parsed.success) return res.status(400).json({ error: "bad_request", details: parsed.error.issues });
        const show = await loadShowOrForbid(req, res, req.params.id);
        if (!show) return;
        const updates: Record<string, unknown> = {};
        const d = parsed.data;
        if (d.title !== undefined) updates.title = d.title;
        if (d.description !== undefined) updates.description = d.description;
        if (d.videoKind !== undefined) updates.videoKind = d.videoKind;
        if (d.videoUrl !== undefined) updates.videoUrl = d.videoUrl;
        // Re-valider URL hvis enten kind eller url endres.
        if (d.videoKind !== undefined || d.videoUrl !== undefined) {
          const effKind = (d.videoKind ?? show.videoKind) as "hls" | "youtube" | "vimeo";
          const effUrl = d.videoUrl ?? show.videoUrl;
          const urlErr = validateVideoUrl(effKind, effUrl);
          if (urlErr) return res.status(400).json({ error: "ugyldig_video_url", message: urlErr });
        }
        if (d.posterUrl !== undefined) updates.posterUrl = d.posterUrl;
        if (d.status !== undefined) updates.status = d.status;
        if (d.discountCode !== undefined) updates.discountCode = d.discountCode;
        if (d.bambuserShowId !== undefined) updates.bambuserShowId = d.bambuserShowId;
        if (d.replayVideoPath !== undefined) {
          // Replay-stien skal være et objektsti fra `upload-url`-endepunktet
          // (`/objects/uploads/live_shopping_clip/<uuid>`) eller null for å
          // koble fra. Tom streng = null. Path-validering hindrer at admin
          // limer inn en vilkårlig ekstern URL som ikke vil treffe
          // cleanup-jobbens referanseoppslag.
          const raw = d.replayVideoPath;
          if (raw === null || raw === "") {
            updates.replayVideoPath = null;
          } else if (typeof raw === "string" && raw.startsWith("/objects/uploads/")) {
            updates.replayVideoPath = raw;
          } else {
            return res.status(400).json({
              error: "ugyldig_replay_path",
              message: "replayVideoPath må være et objektsti fra upload-url (/objects/uploads/...)",
            });
          }
        }
        if (d.startAt !== undefined) {
          const v = parseDate(d.startAt); if (!v) return res.status(400).json({ error: "ugyldig_startAt" });
          updates.startAt = v;
        }
        if (d.endAt !== undefined) {
          const v = parseDate(d.endAt); if (!v) return res.status(400).json({ error: "ugyldig_endAt" });
          updates.endAt = v;
        }
        updates.updatedAt = new Date();
        const [row] = await db.update(liveShows).set(updates).where(eq(liveShows.id, show.id)).returning();
        res.json(row);
      } catch (err) {
        logger.error("AdminLiveShopping", "update failed", { err: String(err) });
        res.status(500).json({ error: "internal_error" });
      }
    },
  );

  app.delete(
    "/api/admin/live-shopping/:id",
    requireAdmin,
    requireSection("markedsforing"),
    requireDeletePermission,
    async (req: Request, res: Response) => {
      try {
        await ensureLiveShoppingTables();
        const show = await loadShowOrForbid(req, res, req.params.id);
        if (!show) return;
        await db.delete(liveShowProducts).where(eq(liveShowProducts.showId, show.id));
        await db.delete(liveShowEvents).where(eq(liveShowEvents.showId, show.id));
        await db.delete(liveShows).where(eq(liveShows.id, show.id));
        res.json({ ok: true });
      } catch (err) {
        logger.error("AdminLiveShopping", "delete failed", { err: String(err) });
        res.status(500).json({ error: "internal_error" });
      }
    },
  );

  app.post(
    "/api/admin/live-shopping/:id/products",
    requireAdmin,
    requireSection("markedsforing"),
    requireEditPermission,
    async (req: Request, res: Response) => {
      try {
        await ensureLiveShoppingTables();
        const parsed = productCreateSchema.safeParse(req.body);
        if (!parsed.success) return res.status(400).json({ error: "bad_request", details: parsed.error.issues });
        const show = await loadShowOrForbid(req, res, req.params.id);
        if (!show) return;
        const product = await lookupCatalogProduct(parsed.data.productSlug);
        if (!product) return res.status(404).json({ error: "product_not_found", productSlug: parsed.data.productSlug });

        const derivedPrice = parsed.data.priceMinor ?? (await defaultPriceMinorForProduct(product.id));
        if (derivedPrice == null) {
          return res.status(400).json({ error: "price_unknown", message: "Produktet mangler pris i katalogen — oppgi priceMinor eksplisitt." });
        }

        const [row] = await db.insert(liveShowProducts).values({
          showId: show.id,
          productId: product.id,
          productSlug: product.slug,
          productName: product.name,
          priceMinor: derivedPrice,
          imageUrl: null,
          cueAtSec: parsed.data.cueAtSec,
          durationSec: parsed.data.durationSec,
          pinned: parsed.data.pinned,
          position: parsed.data.position,
        }).returning();
        res.status(201).json(row);
      } catch (err) {
        logger.error("AdminLiveShopping", "add product failed", { err: String(err) });
        res.status(500).json({ error: "internal_error" });
      }
    },
  );

  app.patch(
    "/api/admin/live-shopping/:id/products/:pid",
    requireAdmin,
    requireSection("markedsforing"),
    requireEditPermission,
    async (req: Request, res: Response) => {
      try {
        await ensureLiveShoppingTables();
        const parsed = productUpdateSchema.safeParse(req.body);
        if (!parsed.success) return res.status(400).json({ error: "bad_request", details: parsed.error.issues });
        const show = await loadShowOrForbid(req, res, req.params.id);
        if (!show) return;
        const updates: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(parsed.data)) {
          if (v !== undefined) updates[k] = v;
        }
        const [row] = await db.update(liveShowProducts).set(updates)
          .where(and(eq(liveShowProducts.id, req.params.pid), eq(liveShowProducts.showId, show.id)))
          .returning();
        if (!row) return res.status(404).json({ error: "not_found" });
        res.json(row);
      } catch (err) {
        logger.error("AdminLiveShopping", "update product failed", { err: String(err) });
        res.status(500).json({ error: "internal_error" });
      }
    },
  );

  app.delete(
    "/api/admin/live-shopping/:id/products/:pid",
    requireAdmin,
    requireSection("markedsforing"),
    requireDeletePermission,
    async (req: Request, res: Response) => {
      try {
        await ensureLiveShoppingTables();
        const show = await loadShowOrForbid(req, res, req.params.id);
        if (!show) return;
        const result = await db.delete(liveShowProducts)
          .where(and(eq(liveShowProducts.id, req.params.pid), eq(liveShowProducts.showId, show.id)))
          .returning();
        if (result.length === 0) return res.status(404).json({ error: "not_found" });
        res.json({ ok: true });
      } catch (err) {
        logger.error("AdminLiveShopping", "delete product failed", { err: String(err) });
        res.status(500).json({ error: "internal_error" });
      }
    },
  );

  app.get(
    "/api/admin/live-shopping/:id/events",
    requireAdmin,
    requireSection("markedsforing"),
    async (req: Request, res: Response) => {
      try {
        await ensureLiveShoppingTables();
        const show = await loadShowOrForbid(req, res, req.params.id);
        if (!show) return;
        const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 100));
        const events = await db.select().from(liveShowEvents)
          .where(eq(liveShowEvents.showId, show.id))
          .orderBy(desc(liveShowEvents.createdAt))
          .limit(limit);
        // Task #826 — Sanntids deltakerteller scoped til den lastede sendingen
        // (loadShowOrForbid har allerede front-isolasjon). Admin trenger ikke
        // gå via det offentlige storefront-endepunktet, som ikke vet hvilken
        // front admin har valgt i UI.
        const since60 = new Date(Date.now() - 60_000);
        const partRows = await db.execute(sql`
          SELECT COUNT(DISTINCT visitor_id)::int AS n
          FROM live_show_events
          WHERE show_id = ${show.id}
            AND visitor_id IS NOT NULL
            AND created_at >= ${since60}
        `);
        const partList = ((partRows as { rows?: unknown[] }).rows ?? partRows as unknown as unknown[]) as Array<{ n: number | string }>;
        const participants = Number(partList[0]?.n ?? 0) || 0;
        // Task #2122 — eksponer antall WS-abonnenter på /ws/live for showet,
        // slik at admin-cue-panelet kan vise sanntids «mottakere» uten å
        // måtte publisere en cue først.
        const subscribers = getLiveSubscriberCount(show.slug);
        res.json({ events, participants, subscribers });
      } catch (err) {
        logger.error("AdminLiveShopping", "list events failed", { err: String(err) });
        res.status(500).json({ error: "internal_error" });
      }
    },
  );

  // Task #2329 — Rene metrics for ett show. Returnerer tilskuere (unike
  // visitorIds), klikk og fullførte salg + omsetning + topp-produkter,
  // uten å trigge AI-summary. Brukes av admin-statistikk-panelet for
  // "tilskuere, klikk, salg pr. show".
  app.get(
    "/api/admin/live-shopping/:id/stats",
    requireAdmin,
    requireSection("markedsforing"),
    async (req: Request, res: Response) => {
      try {
        await ensureLiveShoppingTables();
        const show = await loadShowOrForbid(req, res, req.params.id);
        if (!show) return;

        const aggRows = await db.execute(sql`
          SELECT kind, COUNT(*)::int AS n, COALESCE(SUM(amount_minor)::bigint, 0) AS revenue
          FROM live_show_events
          WHERE show_id = ${show.id}
          GROUP BY kind
        `);
        const rows = ((aggRows as { rows?: unknown[] }).rows ?? aggRows as unknown as unknown[]) as Array<{ kind: string; n: number; revenue: number | string }>;
        const counts: Record<string, number> = {};
        let revenueMinor = 0;
        for (const r of rows) {
          counts[r.kind] = Number(r.n) || 0;
          if (r.kind === "buy_completed") revenueMinor = Number(r.revenue) || 0;
        }

        const uniqRows = await db.execute(sql`
          SELECT COUNT(DISTINCT visitor_id)::int AS n
          FROM live_show_events
          WHERE show_id = ${show.id} AND visitor_id IS NOT NULL
        `);
        const uniqList = ((uniqRows as { rows?: unknown[] }).rows ?? uniqRows as unknown as unknown[]) as Array<{ n: number | string }>;
        const uniqueViewers = Number(uniqList[0]?.n ?? 0) || 0;

        const topRows = await db.execute(sql`
          SELECT product_slug, COUNT(*)::int AS clicks
          FROM live_show_events
          WHERE show_id = ${show.id} AND product_slug IS NOT NULL AND kind = 'product_click'
          GROUP BY product_slug
          ORDER BY clicks DESC
          LIMIT 5
        `);
        const topProducts = ((topRows as { rows?: unknown[] }).rows ?? topRows as unknown as unknown[]) as Array<{ product_slug: string; clicks: number }>;

        const buyStarted = counts.buy_started ?? 0;
        const buyCompleted = counts.buy_completed ?? 0;
        res.json({
          views: counts.view ?? 0,
          uniqueViewers,
          productViews: counts.product_view ?? 0,
          productClicks: counts.product_click ?? 0,
          buysStarted: buyStarted,
          buysCompleted: buyCompleted,
          revenueMinor,
          conversionRate: uniqueViewers > 0 ? buyCompleted / uniqueViewers : 0,
          topProducts: topProducts.map((p) => ({ productSlug: p.product_slug, clicks: Number(p.clicks) })),
        });
      } catch (err) {
        logger.error("AdminLiveShopping", "stats failed", { err: String(err) });
        res.status(500).json({ error: "internal_error" });
      }
    },
  );

  app.post(
    "/api/admin/live-shopping/:id/summary",
    requireAdmin,
    requireSection("markedsforing"),
    requireEditPermission,
    async (req: Request, res: Response) => {
      try {
        await ensureLiveShoppingTables();
        const show = await loadShowOrForbid(req, res, req.params.id);
        if (!show) return;

        const aggRows = await db.execute(sql`
          SELECT kind, COUNT(*)::int AS n, COALESCE(SUM(amount_minor)::bigint, 0) AS revenue
          FROM live_show_events
          WHERE show_id = ${show.id}
          GROUP BY kind
        `);
        const rows = ((aggRows as { rows?: unknown[] }).rows ?? aggRows as unknown as unknown[]) as Array<{ kind: string; n: number; revenue: number | string }>;
        const metrics: Record<string, number> = {};
        let revenueMinor = 0;
        for (const r of rows) {
          metrics[r.kind] = Number(r.n) || 0;
          if (r.kind === "buy_completed") revenueMinor = Number(r.revenue) || 0;
        }

        const topRows = await db.execute(sql`
          SELECT product_slug, COUNT(*)::int AS clicks
          FROM live_show_events
          WHERE show_id = ${show.id} AND product_slug IS NOT NULL AND kind IN ('product_click', 'buy_completed')
          GROUP BY product_slug
          ORDER BY clicks DESC
          LIMIT 5
        `);
        const topProducts = ((topRows as { rows?: unknown[] }).rows ?? topRows as unknown as unknown[]) as Array<{ product_slug: string; clicks: number }>;

        const metricsOut = {
          views: metrics.view ?? 0,
          productViews: metrics.product_view ?? 0,
          productClicks: metrics.product_click ?? 0,
          buysStarted: metrics.buy_started ?? 0,
          buysCompleted: metrics.buy_completed ?? 0,
          revenueMinor,
        };
        const topProductsOut = topProducts.map((p) => ({ productSlug: p.product_slug, clicks: Number(p.clicks) }));
        const fallbackText = `Sendingen «${show.title}» fikk ${metricsOut.views} visninger, ${metricsOut.productClicks} produktklikk og ${metricsOut.buysCompleted} fullførte kjøp (${(revenueMinor / 100).toFixed(2)} kr i omsetning).`;

        // AI-generert oppsummering på norsk. Faller tilbake til den
        // statistiske teksten hvis AI-kallet feiler eller returnerer tomt.
        let summaryText = fallbackText;
        try {
          const prompt = [
            `Tittel: ${show.title}`,
            `Metrics (JSON): ${JSON.stringify(metricsOut)}`,
            `Omsetning (kr): ${(revenueMinor / 100).toFixed(2)}`,
            `Topp-produkter (JSON): ${JSON.stringify(topProductsOut)}`,
          ].join("\n");
          const ai = await callAI({
            maxTokens: 350,
            temperature: 0.4,
            frontId: show.frontId,
            system:
              "Du er en analytiker for live-shopping-sendinger. Skriv en kort oppsummering på norsk (3-5 setninger) som forklarer hva som funket og hvorfor, basert på tall og topp-produkter. Bruk vanlig prosa, ingen punktlister, ingen markdown, ingen overskrifter.",
            messages: [{ role: "user", content: prompt }],
          });
          const text = (ai.text || "").trim();
          if (text) summaryText = text;
        } catch (aiErr) {
          logger.warn("AdminLiveShopping", "AI summary failed, using fallback", { err: String(aiErr) });
        }

        const summary = {
          generatedAt: new Date().toISOString(),
          metrics: metricsOut,
          topProducts: topProductsOut,
          summary: summaryText,
        };

        await db.update(liveShows).set({
          postShowSummary: summary,
          status: show.status === "live" ? "ended" : show.status,
          updatedAt: new Date(),
        }).where(eq(liveShows.id, show.id));

        res.json({ summary });
      } catch (err) {
        logger.error("AdminLiveShopping", "summary failed", { err: String(err) });
        res.status(500).json({ error: "internal_error" });
      }
    },
  );

  // Task #2117 — Publiser cue til live-storefront i sanntid via /ws/live.
  // Admin POSTer en cue (produkt-spotlight, rabattkode, status-bytte) som
  // bredkastes på show.slug. Cue-en logges også som event så historikken
  // bevares for post-show-rapport.
  app.post(
    "/api/admin/live-shopping/:id/cues",
    requireAdmin,
    requireSection("markedsforing"),
    requireEditPermission,
    async (req: Request, res: Response) => {
      try {
        await ensureLiveShoppingTables();
        const show = await loadShowOrForbid(req, res, req.params.id);
        if (!show) return;
        const schema = z.object({
          kind: z.enum(["product_spotlight", "discount_code", "status_change", "message"]),
          payload: z.record(z.unknown()).default({}),
        });
        const parsed = schema.safeParse(req.body);
        if (!parsed.success) return res.status(400).json({ error: "bad_request", details: parsed.error.issues });
        const cueId = `cue_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        const data = {
          cueId,
          showId: show.id,
          slug: show.slug,
          kind: parsed.data.kind,
          payload: parsed.data.payload,
          publishedAt: new Date().toISOString(),
        };
        broadcastLive(show.slug, "live:cue", data);
        // Persistér som event for historikk + summary.
        try {
          await db.insert(liveShowEvents).values({
            showId: show.id,
            frontId: show.frontId,
            kind: "cue_published",
            productSlug: typeof parsed.data.payload.productSlug === "string"
              ? parsed.data.payload.productSlug : null,
            metadata: data,
          });
        } catch (evtErr) {
          logger.warn("AdminLiveShopping", "cue event-log feilet", { err: String(evtErr) });
        }
        const userId = (req.user as { id?: string } | undefined)?.id ?? null;
        await logAuditSystem({
          actor: userId ? `admin:${userId}` : "admin:unknown",
          action: "live_shopping.cue.published",
          entityType: "live_show",
          entityId: show.id,
          details: { cueId, kind: parsed.data.kind, slug: show.slug, payload: parsed.data.payload },
        });
        res.status(201).json({ ok: true, cue: data, subscribers: getLiveSubscriberCount(show.slug) });
      } catch (err) {
        logger.error("AdminLiveShopping", "publish cue failed", { err: String(err) });
        res.status(500).json({ error: "internal_error" });
      }
    },
  );

  // Task #2345 — Verten chatter tilbake til seerne. Admin POSTer en
  // host-melding som persisteres som `live_show_events.kind=host_chat`
  // og bredkastes på /ws/live så storefront-klienter kan vise den
  // umiddelbart, tydelig annerledes enn vanlig seer-chat. Hvis `pinned`
  // settes, oppdateres `live_shows.pinned_host_message_id` slik at den
  // ene meldingen forblir synlig over chat-strømmen for nye seere også.
  app.post(
    "/api/admin/live-shopping/:id/host-chat",
    requireAdmin,
    requireSection("markedsforing"),
    requireEditPermission,
    async (req: Request, res: Response) => {
      try {
        await ensureLiveShoppingTables();
        const show = await loadShowOrForbid(req, res, req.params.id);
        if (!show) return;
        const schema = z.object({
          text: z.string().min(1).max(500),
          hostName: z.string().max(60).nullable().optional(),
          pinned: z.boolean().optional(),
          // Task #2362 — verten svarer på en konkret seer-melding.
          // Server slår opp seer-event-raden, verifiserer at den hører
          // til samme show og er av kind=chat, og snapshot-er tekst +
          // forkortet visitor-id i metadata. Storefronten viser sitatet.
          replyToMessageId: z.string().min(1).max(64).nullable().optional(),
        });
        const parsed = schema.safeParse(req.body);
        if (!parsed.success) return res.status(400).json({ error: "bad_request", details: parsed.error.issues });
        const text = parsed.data.text.trim();
        if (!text) return res.status(400).json({ error: "tom_melding" });
        const user = (req.user as { id?: string; username?: string; email?: string } | undefined) ?? null;
        const hostName = (parsed.data.hostName?.trim()?.slice(0, 60))
          || user?.username
          || (user?.email ? user.email.split("@")[0] : null)
          || "Vert";
        const userId = user?.id ?? null;

        // Task #2362 — slå opp og snapshot referert seer-melding.
        let replyTo: { messageId: string; text: string; visitorId: string | null } | null = null;
        if (parsed.data.replyToMessageId) {
          const [refEvt] = await db.select().from(liveShowEvents)
            .where(and(eq(liveShowEvents.id, parsed.data.replyToMessageId), eq(liveShowEvents.showId, show.id)))
            .limit(1);
          if (!refEvt || refEvt.kind !== "chat") {
            return res.status(404).json({ error: "reply_target_not_found" });
          }
          const refMd = (refEvt.metadata ?? {}) as { text?: unknown };
          const refText = typeof refMd.text === "string" ? refMd.text : "";
          if (!refText) return res.status(400).json({ error: "reply_target_empty" });
          const visitorStub = refEvt.visitorId && refEvt.visitorId.length > 0
            ? refEvt.visitorId.slice(-4) : null;
          replyTo = {
            messageId: refEvt.id,
            text: refText.slice(0, 280),
            visitorId: visitorStub,
          };
        }

        const createdAt = new Date();
        const [row] = await db.insert(liveShowEvents).values({
          showId: show.id,
          frontId: show.frontId,
          kind: "host_chat",
          metadata: {
            text,
            hostName,
            hostUserId: userId,
            pinned: Boolean(parsed.data.pinned),
            ...(replyTo ? { replyTo } : {}),
          },
        }).returning();
        if (parsed.data.pinned) {
          await db.update(liveShows).set({
            pinnedHostMessageId: row.id,
            updatedAt: new Date(),
          }).where(eq(liveShows.id, show.id));
        }
        const wireMsg = {
          id: row.id,
          text,
          hostName,
          pinned: Boolean(parsed.data.pinned),
          createdAt: (row.createdAt ?? createdAt).toISOString(),
          replyTo,
        };
        broadcastLive(show.slug, "live:host_chat", wireMsg);
        if (parsed.data.pinned) {
          broadcastLive(show.slug, "live:host_pin", { messageId: row.id });
        }
        await logAuditSystem({
          actor: userId ? `admin:${userId}` : "admin:unknown",
          action: "live_shopping.host_chat.posted",
          entityType: "live_show",
          entityId: show.id,
          details: { messageId: row.id, pinned: Boolean(parsed.data.pinned), slug: show.slug },
        });
        res.status(201).json({ ok: true, message: wireMsg, subscribers: getLiveSubscriberCount(show.slug) });
      } catch (err) {
        logger.error("AdminLiveShopping", "host-chat post failed", { err: String(err) });
        res.status(500).json({ error: "internal_error" });
      }
    },
  );

  // Task #2345 — Pinne eller løsne en eksisterende host-melding. Pin er
  // singleton pr. show: nytt pin overstyrer forrige. `messageId=null`
  // (eller body { pinned: false }) løsner uten å peke på en konkret rad.
  app.post(
    "/api/admin/live-shopping/:id/host-chat/:messageId/pin",
    requireAdmin,
    requireSection("markedsforing"),
    requireEditPermission,
    async (req: Request, res: Response) => {
      try {
        await ensureLiveShoppingTables();
        const show = await loadShowOrForbid(req, res, req.params.id);
        if (!show) return;
        const schema = z.object({ pinned: z.boolean() });
        const parsed = schema.safeParse(req.body);
        if (!parsed.success) return res.status(400).json({ error: "bad_request", details: parsed.error.issues });
        const messageId = req.params.messageId;
        if (parsed.data.pinned) {
          // Verifiser at meldingen tilhører dette showet og er host_chat.
          const [evt] = await db.select().from(liveShowEvents)
            .where(and(eq(liveShowEvents.id, messageId), eq(liveShowEvents.showId, show.id)))
            .limit(1);
          if (!evt || evt.kind !== "host_chat") return res.status(404).json({ error: "not_found" });
          await db.update(liveShows).set({
            pinnedHostMessageId: messageId,
            updatedAt: new Date(),
          }).where(eq(liveShows.id, show.id));
          broadcastLive(show.slug, "live:host_pin", { messageId });
        } else {
          await db.update(liveShows).set({
            pinnedHostMessageId: null,
            updatedAt: new Date(),
          }).where(eq(liveShows.id, show.id));
          broadcastLive(show.slug, "live:host_pin", { messageId: null });
        }
        const userId = (req.user as { id?: string } | undefined)?.id ?? null;
        await logAuditSystem({
          actor: userId ? `admin:${userId}` : "admin:unknown",
          action: parsed.data.pinned ? "live_shopping.host_chat.pinned" : "live_shopping.host_chat.unpinned",
          entityType: "live_show",
          entityId: show.id,
          details: { messageId, slug: show.slug },
        });
        res.json({ ok: true, pinnedHostMessageId: parsed.data.pinned ? messageId : null });
      } catch (err) {
        logger.error("AdminLiveShopping", "host-chat pin failed", { err: String(err) });
        res.status(500).json({ error: "internal_error" });
      }
    },
  );

  app.get(
    "/api/admin/live-shopping/_psp-check/:frontId",
    requireAdmin,
    requireSection("markedsforing"),
    async (req: Request, res: Response) => {
      try {
        if (!requireFrontAccess(req, req.params.frontId)) return;
        const ok = await frontHasLiveShoppingPsp(req.params.frontId);
        res.json({ ok });
      } catch (err) {
        logger.error("AdminLiveShopping", "psp-check failed", { err: String(err) });
        res.status(500).json({ error: "internal_error" });
      }
    },
  );

  // Task #2379 — Synk show-produkter til Bambuser. Henter alle produkter
  // i live_show_products, lokaliserer en Bambuser-kanal scoped til
  // showets tenant/front, og PUT-er produkt-refs til Bambuser-showet.
  app.post(
    "/api/admin/live-shopping/:id/bambuser-sync",
    requireAdmin,
    requireSection("markedsforing"),
    requireEditPermission,
    async (req: Request, res: Response) => {
      try {
        await ensureLiveShoppingTables();
        const show = await loadShowOrForbid(req, res, req.params.id);
        if (!show) return;
        const bambuserShowId = (req.body?.bambuserShowId as string | undefined)?.trim() || show.bambuserShowId;
        if (!bambuserShowId) {
          return res.status(400).json({ error: "missing_bambuser_show_id", message: "Sett Bambuser-show-ID på sendingen først." });
        }

        // Finn Bambuser-kanal scoped til samme tenant som showets front.
        // Foretrekk front-spesifikk kanal, fall tilbake til tenant-wide
        // (frontId IS NULL). ALDRI cross-tenant.
        const ctxTenantId = (req as unknown as { tenantContext?: { tenantId?: string | null } }).tenantContext?.tenantId ?? null;
        // fronts har ingen direkte tenant_id-kolonne — den arves via
        // fronts.organization_id → organizations.tenant_id.
        const showTenantId = ctxTenantId
          ?? (await db.select({ tenantId: organizationsTable.tenantId })
                .from(frontsTable)
                .innerJoin(organizationsTable, eq(organizationsTable.id, frontsTable.organizationId))
                .where(eq(frontsTable.id, show.frontId))
                .limit(1))[0]?.tenantId
          ?? null;
        if (!showTenantId) {
          return res.status(412).json({ error: "missing_tenant", message: "Kunne ikke fastslå tenant for showet." });
        }
        const candidates = await db.select().from(channelsTable)
          .where(and(eq(channelsTable.type, "bambuser"), eq(channelsTable.tenantId, showTenantId)));
        const channel = candidates.find((c) => c.frontId === show.frontId)
          ?? candidates.find((c) => !c.frontId)
          ?? null;
        if (!channel) {
          return res.status(412).json({ error: "no_bambuser_channel", message: "Ingen Bambuser-kanal er konfigurert for denne tenanten. Opprett en under Salgskanaler først." });
        }

        const productRows = await db.select().from(liveShowProducts).where(eq(liveShowProducts.showId, show.id));
        const refs = Array.from(new Set(productRows.map((p) => p.productSlug).filter(Boolean)));

        const result = await syncProductsToBambuserShow(channel, bambuserShowId, refs);

        // Persistér show-id hvis admin sendte ny.
        if (req.body?.bambuserShowId && req.body.bambuserShowId !== show.bambuserShowId) {
          await db.update(liveShows).set({ bambuserShowId, updatedAt: new Date() }).where(eq(liveShows.id, show.id));
        }
        const auditUserId = (req.user as { id?: string } | undefined)?.id;
        await logAuditSystem({
          actor: auditUserId ? `admin:${auditUserId}` : "admin:unknown",
          action: "live_shopping.bambuser_sync",
          entityType: "live_show",
          entityId: show.id,
          details: { bambuserShowId, channelId: channel.id, ...result },
        });
        res.json({ ok: true, bambuserShowId, ...result });
      } catch (err) {
        if (err instanceof ChannelAdapterError) {
          return res.status(400).json({ error: err.code, message: err.userMessage });
        }
        logger.error("AdminLiveShopping", "bambuser-sync failed", { err: String(err) });
        res.status(500).json({ error: "internal_error" });
      }
    },
  );

  // Task #2586 — Signert PUT-URL for live-shopping-klipp. Verten /
  // admin laster opp et innspilt klipp (mp4/mov) som senere lenkes
  // til et `live_shows`-rad (f.eks. som on-demand-replay). Vi tagger
  // opplastingen med kilde `live_shopping_clip` slik at
  // orphan-cleanup-flata (Task #2236) ser når denne kilden
  // genererer forlatte video-objekter.
  app.post(
    "/api/admin/live-shopping/upload-url",
    requireAdmin,
    requireSection("markedsforing"),
    requireEditPermission,
    async (req: Request, res: Response) => {
      try {
        const schema = z.object({
          contentType: z.string().min(1).max(120),
          size: z.number().int().nonnegative().optional(),
        });
        const parsed = schema.safeParse(req.body);
        if (!parsed.success) {
          return res.status(400).json({ error: "bad_request", details: parsed.error.issues });
        }
        const ALLOWED = ["video/mp4", "video/quicktime"];
        if (!ALLOWED.includes(parsed.data.contentType)) {
          return res.status(400).json({ error: "ugyldig_filtype", message: "Kun MP4 og MOV er tillatt" });
        }
        const MAX_BYTES = 500 * 1024 * 1024; // 500 MB
        if (parsed.data.size !== undefined && parsed.data.size > MAX_BYTES) {
          return res.status(400).json({ error: "for_stor", message: "Filen er for stor (maks 500 MB)" });
        }
        const { ObjectStorageService, uploadRequiredHeadersFor } = await import(
          "../replit_integrations/object_storage/objectStorage"
        );
        const svc = new ObjectStorageService();
        const uploadUrl = await svc.getObjectEntityUploadURL("live_shopping_clip");
        const objectPath = svc.normalizeObjectEntityPath(uploadUrl);
        res.json({
          uploadUrl,
          objectPath,
          requiredHeaders: uploadRequiredHeadersFor("live_shopping_clip"),
        });
      } catch (err) {
        logger.error("AdminLiveShopping", "upload-url failed", { err: String(err) });
        res.status(500).json({ error: "internal_error" });
      }
    },
  );

  // Reference imports for tooling.
  void productsTable;
}
