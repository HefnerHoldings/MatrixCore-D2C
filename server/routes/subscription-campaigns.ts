// Routes for subscription campaigns (task #194).
//
//   * Public  : GET /api/subscription-offer
//   * Admin   : full CRUD under /api/admin/subscription-campaigns/...
//   * Admin   : POST /api/admin/subscription-campaigns/:id/test-order
//
// Test orders intentionally use the real order pipeline (storage.createOrder
// + createSubscriptionFromOrder) so the operator gets a true end-to-end
// receipt of what the offer will produce, then they can pause/cancel the
// resulting subscription right from the admin list.

import type { Express } from "express";
import { z } from "zod";
import { requireAdmin } from "../auth";
import { asyncHandler } from "./shared";
import * as campaigns from "../storage/subscription-campaigns";
import * as subStorage from "../storage/subscriptions";
import { CAMPAIGN_LANDING_BLOCK_KINDS } from "@shared/schema";
import { storage } from "../storage";
import { resolveOfferForRequest, serializeOffer } from "../services/subscription-campaign-resolver";
import { logger } from "../logger";
import { invalidateOrderCaches } from "../cache";
import { db } from "../db";
import { and, eq, inArray } from "drizzle-orm";
import { orders, subscriptions } from "@shared/schema";
import { createPreviewToken } from "../services/landing-preview-tokens";
import { createAuditLog } from "../storage/system";

const upsertSchema = z.object({
  name: z.string().min(1).max(200),
  slug: z.string().min(1).max(120).regex(/^[a-z0-9-]+$/, "slug må være lowercase a-z, 0-9 og -"),
  description: z.string().max(2000).nullish(),
  planId: z.string().min(1),
  startPhaseId: z.string().nullish(),
  status: z.enum(["active", "inactive", "scheduled", "ended"]).default("active"),
  validFrom: z.string().datetime().nullish(),
  validUntil: z.string().datetime().nullish(),
  heroTitle: z.string().max(200).nullish(),
  heroSubtitle: z.string().max(400).nullish(),
  displayPriceText: z.string().max(80).nullish(),
  displayCycleText: z.string().max(80).nullish(),
  termsText: z.string().max(2000).nullish(),
  ctaLabel: z.string().max(80).nullish(),
  utmCampaign: z.string().max(120).nullish(),
  notes: z.string().max(2000).nullish(),
  pages: z.array(z.string().min(1).max(255)).default([]),
  // Task #1869 — A/B-rangering. `priority` rangerer kandidatene
  // (høyeste vinner); ved tie A/B-velges på `weight`.
  priority: z.number().int().min(0).max(1000).default(0),
  weight: z.number().int().min(1).max(10000).default(100),
  // Task #623 — SEO-meta brukt av storefront i `/landing/:slug`-responsen.
  metaTitle: z.string().max(200).nullish(),
  metaDescription: z.string().max(500).nullish(),
  ogImage: z.string().max(2048).url("ogImage må være en gyldig URL").nullish(),
});

// Task #623 — Payload til `/blocks`-endepunktet. Hver blokk har en
// kjent `kind`, fri-form `props`, valgfri `styling` og valgfri eksplisitt
// posisjon. Vi tar tom array som "fjern alle blokker" → fronten faller
// tilbake på auto-bygd hero.
const blocksReplaceSchema = z.object({
  blocks: z.array(z.object({
    kind: z.enum(CAMPAIGN_LANDING_BLOCK_KINDS),
    position: z.number().int().min(0).max(1000).optional(),
    props: z.record(z.string(), z.unknown()).optional().nullable(),
    styling: z.record(z.string(), z.unknown()).optional().nullable(),
    // Task #1119 — Per-segment overstyring (returning/subscriber) som
    // lagres på blokk-raden. Manglende segment-nøkler faller tilbake
    // til `props` på render-tid.
    propsBySegment: z.object({
      returning: z.record(z.string(), z.unknown()).nullable().optional(),
      subscriber: z.record(z.string(), z.unknown()).nullable().optional(),
    }).optional().nullable(),
  })).max(50, "Maks 50 blokker per landings-side"),
});

// Task #1251 — Body for å generere en signert preview-lenke. `blocks`
// er nøyaktig samme form som `blocksReplaceSchema` aksepterer på PUT,
// så admin kan sende den ulagrede draft-tilstanden rett fra editoren.
// `ttlSeconds` defaulter til 1 time, kan settes opp til 7 dager.
const PREVIEW_TOKEN_DEFAULT_TTL_SECONDS = 60 * 60;
const PREVIEW_TOKEN_MAX_TTL_SECONDS = 60 * 60 * 24 * 7;

const previewTokenSchema = z.object({
  blocks: blocksReplaceSchema.shape.blocks,
  ttlSeconds: z.number().int().min(60).max(PREVIEW_TOKEN_MAX_TTL_SECONDS).optional(),
});

const testOrderSchema = z.object({
  firstName: z.string().min(1).max(60).default("Test"),
  lastName: z.string().min(1).max(60).default("Bestilling"),
  email: z.string().email().default("test@royaltan.no"),
  phone: z.string().regex(/^\d{8}$/).default("99999999"),
  address: z.string().min(1).max(120).default("Testveien 1"),
  zipCode: z.string().regex(/^\d{4}$/).default("0123"),
  city: z.string().min(1).max(60).default("Oslo"),
});

function toDate(v: string | null | undefined): Date | null {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function registerSubscriptionCampaignRoutes(app: Express): void {
  // -------------------------------------------------------------------
  // Public resolver — used by landing pages to render offer copy and to
  // get the slug they should forward in POST /api/order/create.
  // -------------------------------------------------------------------
  app.get("/api/subscription-offer", asyncHandler(async (req, res) => {
    const slug = typeof req.query.slug === "string" ? req.query.slug : null;
    const landingPage = typeof req.query.landingPage === "string" ? req.query.landingPage : null;
    const utmCampaign = typeof req.query.utmCampaign === "string" ? req.query.utmCampaign : null;
    // Task #1869 — Stabil visitorKey for deterministisk A/B-split. Vi
    // foretrekker en eksplisitt `visitorId` i sesjonen (settes av
    // tracking-pixel), faller tilbake til `req.sessionID` så samme
    // bruker konsekvent får samme variant innen samme nettleser-
    // sesjon. Klienten kan også sende `?visitorKey=` direkte hvis de
    // vil deterministiske svar uten cookies.
    const sessionVisitor = (req as { session?: { visitorId?: string } }).session?.visitorId;
    const queryVisitor = typeof req.query.visitorKey === "string" ? req.query.visitorKey : null;
    const visitorKey = queryVisitor || sessionVisitor || (req as { sessionID?: string }).sessionID || null;
    const offer = await resolveOfferForRequest({ slug, landingPage, utmCampaign, visitorKey });
    if (!offer) {
      return res.json({ offer: null });
    }
    return res.json({ offer: serializeOffer(offer) });
  }));

  // -------------------------------------------------------------------
  // Admin CRUD
  // -------------------------------------------------------------------
  app.get("/api/admin/subscription-campaigns", requireAdmin, asyncHandler(async (_req, res) => {
    const rows = await campaigns.listSubscriptionCampaigns();
    const stats = await campaigns.getStatsForCampaigns(rows.map(r => r.id));
    const pagesByCampaign = await Promise.all(
      rows.map(r => campaigns.listCampaignPages(r.id).then(pages => ({ id: r.id, pages })))
    );
    const pageMap = Object.fromEntries(pagesByCampaign.map(p => [p.id, p.pages]));
    res.json({
      campaigns: rows.map(r => ({
        ...r,
        pages: pageMap[r.id] ?? [],
        stats: stats[r.id] ?? null,
      })),
    });
  }));

  app.get("/api/admin/subscription-campaigns/:id", requireAdmin, asyncHandler(async (req, res) => {
    const row = await campaigns.getSubscriptionCampaign(req.params.id);
    if (!row) return res.status(404).json({ error: "Campaign not found" });
    const [pages, stats] = await Promise.all([
      campaigns.listCampaignPages(row.id),
      campaigns.getCampaignStats(row.id),
    ]);
    res.json({ campaign: { ...row, pages, stats } });
  }));

  app.post("/api/admin/subscription-campaigns", requireAdmin, asyncHandler(async (req, res) => {
    const parsed = upsertSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "Ugyldig payload", details: parsed.error.flatten() });
    }

    // Verify plan exists.
    const plan = await subStorage.getSubscriptionPlan(parsed.data.planId);
    if (!plan) return res.status(400).json({ error: "Plan finnes ikke" });

    // Verify start phase belongs to the plan when provided.
    if (parsed.data.startPhaseId) {
      const phases = await subStorage.listPlanPhases(parsed.data.planId);
      if (!phases.some(p => p.id === parsed.data.startPhaseId)) {
        return res.status(400).json({ error: "Startfase tilhører ikke planen" });
      }
    }

    // Slug uniqueness pre-check (Postgres unique index would also catch this).
    const existing = await campaigns.getSubscriptionCampaignBySlug(parsed.data.slug);
    if (existing) return res.status(409).json({ error: "Slug er allerede i bruk" });

    const created = await campaigns.createSubscriptionCampaign({
      name: parsed.data.name,
      slug: parsed.data.slug,
      description: parsed.data.description ?? null,
      planId: parsed.data.planId,
      startPhaseId: parsed.data.startPhaseId ?? null,
      status: parsed.data.status,
      validFrom: toDate(parsed.data.validFrom),
      validUntil: toDate(parsed.data.validUntil),
      heroTitle: parsed.data.heroTitle ?? null,
      heroSubtitle: parsed.data.heroSubtitle ?? null,
      displayPriceText: parsed.data.displayPriceText ?? null,
      displayCycleText: parsed.data.displayCycleText ?? null,
      termsText: parsed.data.termsText ?? null,
      ctaLabel: parsed.data.ctaLabel ?? null,
      utmCampaign: parsed.data.utmCampaign ?? null,
      notes: parsed.data.notes ?? null,
      metaTitle: parsed.data.metaTitle ?? null,
      metaDescription: parsed.data.metaDescription ?? null,
      ogImage: parsed.data.ogImage ?? null,
      priority: parsed.data.priority,
      weight: parsed.data.weight,
    });

    const pages = await campaigns.replaceCampaignPages(created.id, parsed.data.pages);
    res.json({ campaign: { ...created, pages, stats: await campaigns.getCampaignStats(created.id) } });
  }));

  app.put("/api/admin/subscription-campaigns/:id", requireAdmin, asyncHandler(async (req, res) => {
    const existing = await campaigns.getSubscriptionCampaign(req.params.id);
    if (!existing) return res.status(404).json({ error: "Campaign not found" });

    const parsed = upsertSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "Ugyldig payload", details: parsed.error.flatten() });
    }

    // Re-verify plan + phase when changed.
    if (parsed.data.planId !== existing.planId) {
      const plan = await subStorage.getSubscriptionPlan(parsed.data.planId);
      if (!plan) return res.status(400).json({ error: "Plan finnes ikke" });
    }
    if (parsed.data.startPhaseId) {
      const phases = await subStorage.listPlanPhases(parsed.data.planId);
      if (!phases.some(p => p.id === parsed.data.startPhaseId)) {
        return res.status(400).json({ error: "Startfase tilhører ikke planen" });
      }
    }
    if (parsed.data.slug !== existing.slug) {
      const dup = await campaigns.getSubscriptionCampaignBySlug(parsed.data.slug);
      if (dup) return res.status(409).json({ error: "Slug er allerede i bruk" });
    }

    const updated = await campaigns.updateSubscriptionCampaignRow(existing.id, {
      name: parsed.data.name,
      slug: parsed.data.slug,
      description: parsed.data.description ?? null,
      planId: parsed.data.planId,
      startPhaseId: parsed.data.startPhaseId ?? null,
      status: parsed.data.status,
      validFrom: toDate(parsed.data.validFrom),
      validUntil: toDate(parsed.data.validUntil),
      heroTitle: parsed.data.heroTitle ?? null,
      heroSubtitle: parsed.data.heroSubtitle ?? null,
      displayPriceText: parsed.data.displayPriceText ?? null,
      displayCycleText: parsed.data.displayCycleText ?? null,
      termsText: parsed.data.termsText ?? null,
      ctaLabel: parsed.data.ctaLabel ?? null,
      utmCampaign: parsed.data.utmCampaign ?? null,
      notes: parsed.data.notes ?? null,
      metaTitle: parsed.data.metaTitle ?? null,
      metaDescription: parsed.data.metaDescription ?? null,
      ogImage: parsed.data.ogImage ?? null,
      priority: parsed.data.priority,
      weight: parsed.data.weight,
    });

    const pages = await campaigns.replaceCampaignPages(existing.id, parsed.data.pages);
    res.json({ campaign: { ...updated!, pages, stats: await campaigns.getCampaignStats(existing.id) } });
  }));

  // -------------------------------------------------------------------
  // Task #1270 — Konfig for full-bredde-forhåndsvisning. Returnerer
  // kampanje-slug + storefront public URL slik at admin-editoren kan
  // åpne `<storefront>/landing/<slug>?preview=draft` i en iframe og
  // sende ulagrede blokker via postMessage.
  // -------------------------------------------------------------------
  app.get(
    "/api/admin/subscription-campaigns/:id/preview-config",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const existing = await campaigns.getSubscriptionCampaign(req.params.id);
      if (!existing) return res.status(404).json({ error: "Campaign not found" });
      const storefrontUrl = (process.env.STOREFRONT_PUBLIC_URL ?? "").trim() || null;
      res.json({ slug: existing.slug, storefrontUrl });
    }),
  );

  // -------------------------------------------------------------------
  // Task #623 — Landings-side-blokker (admin-authoring).
  // -------------------------------------------------------------------
  app.get(
    "/api/admin/subscription-campaigns/:id/blocks",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const existing = await campaigns.getSubscriptionCampaign(req.params.id);
      if (!existing) return res.status(404).json({ error: "Campaign not found" });
      const blocks = await campaigns.listCampaignLandingBlocks(existing.id);
      res.json({ blocks });
    }),
  );

  app.put(
    "/api/admin/subscription-campaigns/:id/blocks",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const existing = await campaigns.getSubscriptionCampaign(req.params.id);
      if (!existing) return res.status(404).json({ error: "Campaign not found" });
      const parsed = blocksReplaceSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Ugyldig payload", details: parsed.error.flatten() });
      }
      try {
        const blocks = await campaigns.replaceCampaignLandingBlocks(
          existing.id,
          parsed.data.blocks.map((b) => ({
            kind: b.kind,
            position: b.position,
            props: (b.props ?? null) as Record<string, unknown> | null,
            styling: (b.styling ?? null) as Record<string, unknown> | null,
            propsBySegment: b.propsBySegment ?? null,
          })),
        );
        res.json({ blocks });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        logger.error("SubCampaignBlocks", "Kunne ikke lagre blokker", { error: message, campaignId: existing.id });
        res.status(400).json({ error: message });
      }
    }),
  );

  // -------------------------------------------------------------------
  // Task #1251 — Generer en signert utkast-preview-lenke. Lar admin dele
  // ulagret blokk-tilstand med kolleger/kunder før publisering.
  // -------------------------------------------------------------------
  app.post(
    "/api/admin/subscription-campaigns/:id/preview-token",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const existing = await campaigns.getSubscriptionCampaign(req.params.id);
      if (!existing) return res.status(404).json({ error: "Campaign not found" });
      const parsed = previewTokenSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Ugyldig payload", details: parsed.error.flatten() });
      }
      const ttlSeconds = parsed.data.ttlSeconds ?? PREVIEW_TOKEN_DEFAULT_TTL_SECONDS;
      const snapshotBlocks = parsed.data.blocks.map((b, i) => ({
        kind: b.kind,
        position: typeof b.position === "number" ? b.position : i,
        props: (b.props ?? {}) as Record<string, unknown>,
        styling: (b.styling ?? null) as Record<string, unknown> | null,
        propsBySegment: b.propsBySegment ?? null,
      }));

      const sessionAdmin = (req as { session?: { userId?: string } }).session;
      const createdBy = sessionAdmin?.userId ?? "ukjent-admin";

      const tokenRow = await createPreviewToken({
        campaignId: existing.id,
        campaignSlug: existing.slug,
        snapshot: { blocks: snapshotBlocks },
        createdBy,
        ttlSeconds,
      });

      const storefrontPublicUrl = (process.env.STOREFRONT_PUBLIC_URL ?? "").replace(/\/+$/, "");
      const path = `/landing/${encodeURIComponent(existing.slug)}?preview=${encodeURIComponent(tokenRow.token)}`;
      const url = storefrontPublicUrl ? `${storefrontPublicUrl}${path}` : path;

      try {
        await createAuditLog({
          adminUser: createdBy,
          action: "subscription_campaign.preview_token_created",
          entityType: "subscription_campaign",
          entityId: existing.id,
          details: {
            campaignSlug: existing.slug,
            blockCount: snapshotBlocks.length,
            ttlSeconds,
            expiresAt: tokenRow.expiresAt.toISOString(),
            // Bevisst utelatt: full token / previewUrlPath. Audit-loggen kan ha
            // bredere lese-tilgang enn token-utstederen, så vi logger kun et
            // kort prefix for sporbarhet uten å eksponere bearer-tokenet.
            tokenPrefix: tokenRow.token.slice(0, 8),
          },
          ipAddress: typeof req.ip === "string" ? req.ip : null,
        });
      } catch (err) {
        // Ikke fail hele requesten hvis audit-loggen feiler — preview-
        // tokenet er allerede opprettet og fungerer.
        logger.warn("SubCampaignPreview", "Audit-logg feilet", {
          err: err instanceof Error ? err.message : String(err),
        });
      }

      res.json({
        token: tokenRow.token,
        url,
        path,
        slug: existing.slug,
        expiresAt: tokenRow.expiresAt.toISOString(),
        ttlSeconds,
      });
    }),
  );

  app.delete("/api/admin/subscription-campaigns/:id", requireAdmin, asyncHandler(async (req, res) => {
    const existing = await campaigns.getSubscriptionCampaign(req.params.id);
    if (!existing) return res.status(404).json({ error: "Campaign not found" });
    const ok = await campaigns.deleteSubscriptionCampaign(req.params.id);
    res.json({ ok });
  }));

  // -------------------------------------------------------------------
  // Test order — runs the real order + subscription pipeline so the
  // operator can see exactly what the offer produces.
  // -------------------------------------------------------------------
  app.post("/api/admin/subscription-campaigns/:id/test-order", requireAdmin, asyncHandler(async (req, res) => {
    const campaign = await campaigns.getSubscriptionCampaign(req.params.id);
    if (!campaign) return res.status(404).json({ error: "Campaign not found" });

    const offer = await resolveOfferForRequest({ slug: campaign.slug });
    if (!offer) {
      return res.status(400).json({ error: "Kampanjen er ikke aktiv eller mangler en aktiv plan" });
    }

    const parsed = testOrderSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ error: "Ugyldig testdata", details: parsed.error.flatten() });
    }

    // Prefer an explicit start price for the test order so the operator
    // sees the real first-cycle amount, not the steady-state price.
    const startPriceOre = (() => {
      const phase = offer.startPhase;
      if (!phase) return offer.plan.basePriceOre;
      switch (phase.priceMode) {
        case "fixed":
        case "fixed_price": return phase.value;
        case "percent_off": return Math.max(0, Math.round(offer.plan.basePriceOre * (1 - phase.value / 100)));
        case "amount_off": return Math.max(0, offer.plan.basePriceOre - phase.value);
        case "free": return 0;
        default: return offer.plan.basePriceOre;
      }
    })();

    const order = await storage.createOrder({
      wooOrderId: null,
      firstName: parsed.data.firstName,
      lastName: parsed.data.lastName,
      email: parsed.data.email,
      phone: parsed.data.phone,
      address: parsed.data.address,
      zipCode: parsed.data.zipCode,
      city: parsed.data.city,
      orderValue: startPriceOre,
      status: "test",
      utmSource: "admin",
      utmMedium: "test-order",
      utmCampaign: campaign.utmCampaign ?? campaign.slug,
      referrer: null,
      landingPage: `/admin/test-order/${campaign.slug}`,
      sessionId: null,
      visitorId: null,
      gclid: null,
      fbclid: null,
      ipAddress: null,
      userAgent: "admin-test-order",
      customerId: null,
      fraudScore: 0,
      fraudFlags: null,
      currency: "NOK",
    });

    let subscription = null;
    try {
      subscription = await subStorage.createSubscriptionFromOrder({
        plan: offer.plan,
        order,
        customerId: null,
        subscriptionCampaignId: campaign.id,
        startPhaseId: offer.startPhase?.id ?? null,
      });
    } catch (err) {
      logger.error("SubCampaignTestOrder", `Failed to open subscription`, {
        error: err instanceof Error ? err.message : String(err),
        campaignId: campaign.id,
        orderId: order.id,
      });
    }

    invalidateOrderCaches();

    res.json({
      ok: true,
      orderId: order.id,
      subscriptionId: subscription?.id ?? null,
      campaign: { id: campaign.id, slug: campaign.slug, name: campaign.name },
      offer: serializeOffer(offer),
    });
  }));

  // Cancel test subscriptions for this campaign. Scoped strictly to
  // subscriptions whose source order was produced by the admin test-order
  // button above — i.e. orders with utm_source='admin', utm_medium='test-order'
  // and status='test'. This guards against accidentally cancelling real
  // customer subscriptions that share the same campaignId.
  app.post("/api/admin/subscription-campaigns/:id/cancel-test-subscriptions", requireAdmin, asyncHandler(async (req, res) => {
    const campaign = await campaigns.getSubscriptionCampaign(req.params.id);
    if (!campaign) return res.status(404).json({ error: "Campaign not found" });

    // Find the test orders for this campaign first.
    const testOrders = await db.select({ id: orders.id })
      .from(orders)
      .where(and(
        eq(orders.subscriptionCampaignId, campaign.id),
        eq(orders.status, "test"),
        eq(orders.utmSource, "admin"),
        eq(orders.utmMedium, "test-order"),
      ));

    if (testOrders.length === 0) {
      return res.json({ ok: true, cancelled: 0 });
    }

    const testOrderIds = testOrders.map(o => o.id);
    const rows = await db.select().from(subscriptions)
      .where(and(
        eq(subscriptions.subscriptionCampaignId, campaign.id),
        inArray(subscriptions.sourceOrderId, testOrderIds),
      ));

    let cancelled = 0;
    for (const sub of rows) {
      if (sub.status === "cancelled") continue;
      await subStorage.updateSubscription(sub.id, {
        status: "cancelled",
        cancelledDate: new Date(),
      });
      await subStorage.recordSubscriptionEvent({
        subscriptionId: sub.id,
        kind: "cancelled",
        actor: "admin",
        payload: { reason: "test-cleanup", campaignId: campaign.id, sourceOrderId: sub.sourceOrderId },
      });
      cancelled += 1;
    }
    invalidateOrderCaches();
    res.json({ ok: true, cancelled, scannedTestOrders: testOrderIds.length });
  }));
}
