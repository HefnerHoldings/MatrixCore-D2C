// Storefront-API for Membership-modulen — Task #2299.
// Mountes på /api/storefront/v1/membership/*. Brukes av storefront-SDK
// for å vise tier-pakker, hente entitlements for innlogget kunde og
// rendre paywall-variant av gated content.
//
// Server-side gating er sannhets-kilden — frontend SDK må ALDRI stole på
// klient-side flagg alene.
//
// SIKKERHET: tenantId hentes fra den resolvede fronten (front.tenantId).
// Hvis fronten ikke kan resolves, eller fronten mangler tenant-binding,
// returneres 503/404 — vi faller IKKE tilbake til en default-tenant.
// Det gamle fallback-mønsteret kunne ellers servert "tenant matrixcore"
// sin data fra en hvilken som helst host som ikke matchet noen front.

import type { Express, Request, Response } from "express";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { db } from "../db";
import { customers } from "@shared/schema/orders";
import { asyncHandler } from "./shared";
import * as membershipStore from "../storage/membership";
import { resolveEntitlements } from "../services/membership/entitlements";
import { decideAccess } from "../services/membership/gating";
import {
  maybeIssueCertificate,
  verifyCertificateToken,
} from "../services/membership/certificates";
import * as tierEngine from "../services/membership/tier-engine";
import {
  verifyIncomingSso,
  buildSsoReturn,
} from "../services/membership/discourse-sso";

// Returnerer tenantId hvis fronten har en tenant-binding, ellers null.
// Caller MÅ håndtere null som "ingen kontekst" — fail-closed.
function tenantOf(req: Request): string | null {
  const t = req.front?.front.tenantId;
  return typeof t === "string" && t.length > 0 ? t : null;
}

function requireTenant(req: Request, res: Response): string | null {
  const tenantId = tenantOf(req);
  if (!tenantId) {
    res.status(503).json({ error: "tenant_unresolved", message: "Front has no tenant binding" });
    return null;
  }
  return tenantId;
}

function customerIdOf(req: Request): string | null {
  const sess = (req as Request & { session?: { customerId?: string } }).session;
  return sess?.customerId ?? null;
}

function countryOf(req: Request): string | null {
  // Bruker CF-IPCountry-headeren hvis fronten ligger bak Cloudflare. Vi
  // har ikke geoip-pipeline på storefront-routene per nå — full geoip
  // gjøres i checkout-laget.
  const cf = req.header("CF-IPCountry");
  if (cf && cf !== "XX") return cf.toUpperCase();
  return null;
}

// Henter visningsnavn for kunde — brukes ved sertifikat-utstedelse.
// Faller tilbake til e-post hvis navn mangler, og til "Medlem" hvis
// kunden ikke finnes (skal i praksis ikke skje for autentisert sesjon).
async function fetchCustomerDisplayName(customerId: string): Promise<string> {
  const rows = await db.select({
    firstName: customers.firstName,
    lastName: customers.lastName,
    email: customers.email,
  }).from(customers).where(eq(customers.id, customerId)).limit(1);
  const c = rows[0];
  if (!c) return "Medlem";
  const full = [c.firstName, c.lastName].filter(Boolean).join(" ").trim();
  if (full) return full;
  if (c.email) return c.email;
  return "Medlem";
}

const progressSchema = z.object({
  progressPct: z.number().min(0).max(100),
  unitsCompleted: z.number().int().min(0).optional(),
});

export function registerStorefrontMembershipRoutes(app: Express): void {
  const base = "/api/storefront/v1/membership";

  // GET /tiers — pakker som tilbys på fronten.
  app.get(`${base}/tiers`, asyncHandler(async (req: Request, res: Response) => {
    const tenantId = requireTenant(req, res);
    if (!tenantId) return;
    const tiers = await membershipStore.listTiers(tenantId, { status: "active" });
    res.json({
      tiers: tiers.map((t) => ({
        id: t.id,
        slug: t.slug,
        name: t.name,
        description: t.description,
        priceMinor: t.priceOre,
        currency: t.currency,
        billingInterval: t.billingInterval,
        trialDays: t.trialDays,
        sortOrder: t.sortOrder,
      })),
    });
  }));

  // GET /entitlements — full kontekst for innlogget kunde.
  app.get(`${base}/entitlements`, asyncHandler(async (req: Request, res: Response) => {
    const tenantId = requireTenant(req, res);
    if (!tenantId) return;
    const customerId = customerIdOf(req);
    if (!customerId) {
      return res.status(401).json({ error: "not_authenticated" });
    }
    const ent = await resolveEntitlements(tenantId, customerId);
    res.json({ entitlements: ent });
  }));

  // GET /content/:slug — returnerer enten innholdet (allow), paywall-variant
  // med smooth-cut, eller 451-style geo-blocked-svar. Anonyme requests
  // returnerer paywall (med smoothPaywallPct hvis satt).
  app.get(`${base}/content/:slug`, asyncHandler(async (req: Request, res: Response) => {
    const tenantId = requireTenant(req, res);
    if (!tenantId) return;
    const item = await membershipStore.getContentItemBySlug(tenantId, req.params.slug);
    if (!item) return res.status(404).json({ error: "not_found" });

    const decision = await decideAccess(item, {
      tenantId,
      customerId: customerIdOf(req),
      countryCode: countryOf(req),
    });

    // Ved paywall: rendre delvis body. Vi kapper på nærmeste tegn-grense
    // — body er JSON så vi serialiserer + slicer som tekst hvis mulig.
    let body: unknown = item.body;
    if (decision.decision === "paywall") {
      const visible = decision.visiblePct;
      if (visible <= 0) {
        body = null;
      } else if (visible < 100) {
        try {
          const asText = typeof item.body === "string" ? item.body : JSON.stringify(item.body);
          const cut = Math.max(0, Math.floor(asText.length * (visible / 100)));
          body = asText.slice(0, cut);
        } catch {
          body = null;
        }
      }
    } else if (decision.decision !== "allow") {
      body = null;
    }

    res.json({
      item: {
        id: item.id,
        slug: item.slug,
        title: item.title,
        type: item.type,
        publishedAt: item.publishedAt,
        body,
      },
      decision,
    });
  }));

  // POST /content/:id/progress — kunden rapporterer leseframgang.
  // Hvis progress passerer certificationThresholdPct og innholdet har
  // issuesCertificate=true, utsteder vi sertifikat automatisk her.
  // Idempotens er sikret av maybeIssueCertificate (én pr kunde+content).
  app.post(`${base}/content/:id/progress`, asyncHandler(async (req: Request, res: Response) => {
    const tenantId = requireTenant(req, res);
    if (!tenantId) return;
    const customerId = customerIdOf(req);
    if (!customerId) return res.status(401).json({ error: "not_authenticated" });
    const parsed = progressSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "validation_failed", details: parsed.error.flatten() });
    }
    // Verifiser at content-id tilhører fronts tenant — ellers kunne klient
    // bumpet progress mot annen tenants content via gjettet id.
    const item = await membershipStore.getContentItem(tenantId, req.params.id);
    if (!item) return res.status(404).json({ error: "not_found" });

    // Entitlement-sjekk FØR vi godtar progress eller utsteder sertifikat.
    // Ellers kunne en kunde uten gyldig tier farme sertifikater for premium-
    // innhold ved å POSTe progress=100 mot gjettet content-id (IDOR).
    const decision = await decideAccess(item, {
      tenantId,
      customerId,
      countryCode: countryOf(req),
    });
    if (decision.decision !== "allow") {
      return res.status(403).json({
        error: "no_access",
        decision: decision.decision,
        reason: decision.reason,
      });
    }

    const row = await membershipStore.upsertProgress({
      customerId,
      contentId: item.id,
      progressPct: parsed.data.progressPct,
      unitsCompleted: parsed.data.unitsCompleted ?? 0,
    });

    // Auto-utsted sertifikat ved nådd terskel. Best-effort — vi feiler
    // ikke progress-callet hvis cert-utstedelse skulle krasje.
    let certificate: { issued: boolean; certificateId: string | null; reason?: string } | null = null;
    if (item.issuesCertificate && row.progressPct >= item.certificationThresholdPct) {
      try {
        const recipientName = await fetchCustomerDisplayName(customerId);
        certificate = await maybeIssueCertificate({
          tenantId,
          customerId,
          contentId: item.id,
          recipientName,
        });
      } catch (err) {
        // eslint-disable-next-line no-console
        console.warn("[storefront-membership] cert auto-issue failed", err);
      }
    }

    res.json({ progress: row, certificate });
  }));

  // ===== Task #2442 — Self-service: my-membership / subscribe / change-tier / cancel =====

  // GET /me — kundens aktive medlemskap + tilgjengelig handling. Anonym ⇒ 401.
  app.get(`${base}/me`, asyncHandler(async (req: Request, res: Response) => {
    const tenantId = requireTenant(req, res);
    if (!tenantId) return;
    const customerId = customerIdOf(req);
    if (!customerId) return res.status(401).json({ error: "not_authenticated" });
    const membership = await membershipStore.getActiveMembershipForCustomer(tenantId, customerId);
    if (!membership) return res.json({ membership: null, tier: null });
    const tier = await membershipStore.getTier(tenantId, membership.tierId);
    res.json({
      membership: {
        id: membership.id,
        tierId: membership.tierId,
        status: membership.status,
        startedAt: membership.startedAt,
        currentPeriodEnd: membership.currentPeriodEnd,
        cancelAtPeriodEnd: membership.cancelAtPeriodEnd,
        trialEndsAt: membership.trialEndsAt,
      },
      tier: tier ? {
        id: tier.id, slug: tier.slug, name: tier.name,
        priceMinor: tier.priceOre, currency: tier.currency,
        billingInterval: tier.billingInterval,
      } : null,
    });
  }));

  // POST /subscribe — kunden tegner medlemskap på et tier.
  //
  // SIKKERHET: Paid tiers (tier.priceOre > 0) får IKKE aktivt medlemskap
  // her — vi returnerer 402 `payment_required` med tier-info så klienten
  // kan rute til PSP-checkout. Aktivering skjer først når PSP-webhooken
  // (Stripe/Vipps) bekrefter betalt første-faktura, ellers kunne en
  // kunde få paid entitlements gratis. Free tiers (priceOre = 0) og
  // tiers med trial aktiveres umiddelbart — trial håndteres av engine
  // (`trialEndsAt`) og blokkeres av entitlements ved utløp.
  // Faktisk PSP-binding kommer i follow-up #2449.
  app.post(`${base}/subscribe`, asyncHandler(async (req: Request, res: Response) => {
    const tenantId = requireTenant(req, res);
    if (!tenantId) return;
    const customerId = customerIdOf(req);
    if (!customerId) return res.status(401).json({ error: "not_authenticated" });
    const schema = z.object({ tierId: z.string().min(1) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "validation_failed", details: parsed.error.flatten() });
    }
    // Hindre dobbelt-tegning — kunden får ett aktivt medlemskap pr tenant.
    const existing = await membershipStore.getActiveMembershipForCustomer(tenantId, customerId);
    if (existing) {
      return res.status(409).json({ error: "already_subscribed", membershipId: existing.id });
    }
    try {
      const tier = await membershipStore.getTier(tenantId, parsed.data.tierId);
      if (!tier || tier.status !== "active") {
        return res.status(404).json({ error: "tier_not_available" });
      }
      // Paid tier uten trial ⇒ må gå via PSP-checkout først. Vi oppretter
      // INGEN medlemskap her; klienten kaller PSP-flow som webhook-aktiverer.
      if (tier.priceOre > 0 && tier.trialDays <= 0) {
        return res.status(402).json({
          error: "payment_required",
          message: "Paid tier krever PSP-checkout. Kall /api/checkout/membership for å starte betaling.",
          tier: {
            id: tier.id,
            slug: tier.slug,
            name: tier.name,
            priceMinor: tier.priceOre,
            currency: tier.currency,
            billingInterval: tier.billingInterval,
          },
        });
      }
      const membership = await tierEngine.startMembership({
        tenantId,
        customerId,
        tierId: parsed.data.tierId,
        frontId: req.front?.front.id ?? null,
      });
      res.status(201).json({
        membership,
        requiresPayment: false,
        trial: tier.trialDays > 0,
      });
    } catch (err: unknown) {
      const code = err instanceof Error ? err.message : "internal_error";
      if (code === "tier_not_in_tenant") return res.status(404).json({ error: code });
      throw err;
    }
  }));

  // POST /me/change-tier — kunden bytter tier selv. Pro-rata regnes ut
  // server-side; klienten kan kalle /me/preview-change først for å vise
  // beløpet før bekreftelse.
  app.post(`${base}/me/change-tier`, asyncHandler(async (req: Request, res: Response) => {
    const tenantId = requireTenant(req, res);
    if (!tenantId) return;
    const customerId = customerIdOf(req);
    if (!customerId) return res.status(401).json({ error: "not_authenticated" });
    const schema = z.object({ toTierId: z.string().min(1), reason: z.string().max(500).optional() });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "validation_failed", details: parsed.error.flatten() });
    }
    const membership = await membershipStore.getActiveMembershipForCustomer(tenantId, customerId);
    if (!membership) return res.status(404).json({ error: "no_active_membership" });
    try {
      // SIKKERHET: pre-flight pro-rata før vi commit'er. Hvis bytte ville
      // medføre en POSITIV charge (oppgrader, eller fra/til ulikt nivå med
      // høyere pris) krever vi PSP-leg først — ellers ville kunden få paid
      // entitlements uten å betale. Negativ proration (downgrade ⇒ kreditt)
      // og null (samme pris) lar vi gå gjennom direkte.
      const fromTier = await membershipStore.getTier(tenantId, membership.tierId);
      const toTier = await membershipStore.getTier(tenantId, parsed.data.toTierId);
      if (!toTier) return res.status(404).json({ error: "tier_not_in_tenant" });
      if (!fromTier) return res.status(500).json({ error: "current_tier_missing" });
      const preview = tierEngine.computeProration({
        fromTier: { priceOre: fromTier.priceOre, billingInterval: fromTier.billingInterval },
        toTier: { priceOre: toTier.priceOre, billingInterval: toTier.billingInterval },
        currentPeriodStart: membership.currentPeriodStart ?? new Date(),
        currentPeriodEnd: membership.currentPeriodEnd ?? new Date(),
        now: new Date(),
      });
      if (preview.proratedAmountOre > 0) {
        return res.status(402).json({
          error: "payment_required",
          message: "Bytte krever ekstra betaling — gå via PSP-checkout for å fullføre.",
          proration: preview,
          toTier: {
            id: toTier.id, slug: toTier.slug, name: toTier.name,
            priceMinor: toTier.priceOre, currency: toTier.currency,
            billingInterval: toTier.billingInterval,
          },
        });
      }
      const result = await tierEngine.changeTier({
        tenantId,
        membershipId: membership.id,
        toTierId: parsed.data.toTierId,
        reason: parsed.data.reason ?? "self_service",
        changedByUserId: `customer:${customerId}`,
      });
      res.json({ membership: result.membership, proration: result.proration });
    } catch (err: unknown) {
      const code = err instanceof Error ? err.message : "internal_error";
      if (code === "same_tier") return res.status(409).json({ error: code });
      if (code === "tier_not_in_tenant") return res.status(404).json({ error: code });
      throw err;
    }
  }));

  // POST /me/cancel — kunden kansellerer (default ved periode-slutt).
  app.post(`${base}/me/cancel`, asyncHandler(async (req: Request, res: Response) => {
    const tenantId = requireTenant(req, res);
    if (!tenantId) return;
    const customerId = customerIdOf(req);
    if (!customerId) return res.status(401).json({ error: "not_authenticated" });
    const schema = z.object({
      atPeriodEnd: z.boolean().default(true),
      reason: z.string().max(500).optional(),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ error: "validation_failed", details: parsed.error.flatten() });
    }
    const membership = await membershipStore.getActiveMembershipForCustomer(tenantId, customerId);
    if (!membership) return res.status(404).json({ error: "no_active_membership" });
    const updated = await tierEngine.cancelTier({
      tenantId,
      membershipId: membership.id,
      atPeriodEnd: parsed.data.atPeriodEnd,
      reason: parsed.data.reason ?? "self_service",
      changedByUserId: `customer:${customerId}`,
    });
    res.json({ membership: updated });
  }));

  // GET /certificates — kundens utstedte sertifikater (scopet til tenant).
  app.get(`${base}/certificates`, asyncHandler(async (req: Request, res: Response) => {
    const tenantId = requireTenant(req, res);
    if (!tenantId) return;
    const customerId = customerIdOf(req);
    if (!customerId) return res.status(401).json({ error: "not_authenticated" });
    const list = await membershipStore.listCertificatesForCustomer(tenantId, customerId);
    res.json({ certificates: list });
  }));

  // ===== Task #2498 — verifiserbart sertifikat =====
  // Public, ikke-tenant-scopet (vi ønsker at QR-kode/lenke i PDF skal
  // virke uavhengig av sesjonen og av hvilken front som serveres).
  // Token-basert autentisering hindrer at man kan enumerere på id alene.
  app.get(`${base}/certificates/verify/:id`, asyncHandler(async (req: Request, res: Response) => {
    const id = req.params.id;
    const token = typeof req.query.token === "string" ? req.query.token : "";
    if (!token || !verifyCertificateToken(id, token)) {
      return res.status(401).json({ valid: false, error: "invalid_token" });
    }
    const cert = await membershipStore.getCertificateById(id);
    if (!cert) return res.status(404).json({ valid: false, error: "not_found" });
    res.json({
      valid: true,
      certificate: {
        id: cert.id,
        certificateNumber: cert.certificateNumber,
        recipientName: cert.recipientName,
        contentId: cert.contentId,
        issuedAt: cert.issuedAt,
      },
    });
  }));

  // ===== Task #2498 — donor-profil + course-progress for /min-side =====

  // GET /me/donations — historikk + total skattefradrag-grunnlag for året.
  app.get(`${base}/me/donations`, asyncHandler(async (req: Request, res: Response) => {
    const tenantId = requireTenant(req, res);
    if (!tenantId) return;
    const customerId = customerIdOf(req);
    if (!customerId) return res.status(401).json({ error: "not_authenticated" });
    const all = await membershipStore.listDonationsForCustomer(tenantId, customerId);
    const year = new Date().getUTCFullYear();
    const yearTotalOre = all
      .filter((d) => d.status === "confirmed" && d.taxDeductible && d.confirmedAt
        && new Date(d.confirmedAt).getUTCFullYear() === year)
      .reduce((sum, d) => sum + d.amountOre, 0);
    res.json({
      donations: all.map((d) => ({
        id: d.id,
        amountOre: d.amountOre,
        currency: d.currency,
        status: d.status,
        taxDeductible: d.taxDeductible,
        campaignId: d.campaignId,
        confirmedAt: d.confirmedAt,
        createdAt: d.createdAt,
      })),
      summary: { year, yearTotalOre, count: all.length },
    });
  }));

  // GET /me/courses — fremdrift på alle gated content-elementer.
  // Kombinerer progress-tabellen med content-metadata slik at frontend
  // kan vise tittel/threshold uten ekstra rundtur per item.
  app.get(`${base}/me/courses`, asyncHandler(async (req: Request, res: Response) => {
    const tenantId = requireTenant(req, res);
    if (!tenantId) return;
    const customerId = customerIdOf(req);
    if (!customerId) return res.status(401).json({ error: "not_authenticated" });
    const progress = await membershipStore.listProgressForCustomer(customerId);
    const items = await Promise.all(progress.map(async (p) => {
      const item = await membershipStore.getContentItem(tenantId, p.contentId);
      // Filtrer bort progress mot innhold fra andre tenants (kunden kan
      // ha kjøpt flere medlemskap på tvers av MatrixCORE-tenants).
      if (!item) return null;
      return {
        contentId: p.contentId,
        slug: item.slug,
        title: item.title,
        progressPct: p.progressPct,
        unitsCompleted: p.unitsCompleted,
        completedAt: p.completedAt,
        certificateThresholdPct: item.certificationThresholdPct,
        issuesCertificate: item.issuesCertificate,
      };
    }));
    res.json({ courses: items.filter((x): x is NonNullable<typeof x> => x !== null) });
  }));

  // ===== Task #2498 — Discourse SSO =====
  //
  // Endpoint som forumet sender brukeren til. Vi krever en aktiv sesjon
  // (kunden må være logget inn på storefront-en). Hvis ikke: 401 — i
  // praksis vil forumet/storefronten redirecte til login med
  // ?returnTo=<denne URL-en>.
  app.get(`${base}/discourse/sso`, asyncHandler(async (req: Request, res: Response) => {
    const tenantId = requireTenant(req, res);
    if (!tenantId) return;
    const sso = typeof req.query.sso === "string" ? req.query.sso : "";
    const sig = typeof req.query.sig === "string" ? req.query.sig : "";
    if (!sso || !sig) {
      return res.status(400).json({ error: "missing_sso_params" });
    }
    const bridge = await membershipStore.getCommunityBridge(tenantId, "discourse");
    if (!bridge || bridge.status !== "active") {
      return res.status(503).json({ error: "discourse_bridge_not_configured" });
    }
    const cfg = (bridge.config ?? {}) as Record<string, unknown>;
    const ssoSecret = typeof cfg.ssoSecret === "string" ? cfg.ssoSecret : "";
    if (!ssoSecret) {
      return res.status(503).json({ error: "discourse_sso_secret_missing" });
    }

    let payload;
    try {
      payload = verifyIncomingSso({ sso, sig, ssoSecret });
    } catch (err) {
      return res.status(400).json({ error: "invalid_sso", reason: err instanceof Error ? err.message : "unknown" });
    }

    const customerId = customerIdOf(req);
    if (!customerId) {
      // Caller (forum eller front-app) ansvarlig for å sende brukeren
      // til login først. Vi returnerer 401 + en hint om hvor å redirecte
      // tilbake — frontend kan så bygge login-URL med returnTo.
      return res.status(401).json({ error: "not_authenticated", returnTo: req.originalUrl });
    }

    const rows = await db.select({
      firstName: customers.firstName,
      lastName: customers.lastName,
      email: customers.email,
    }).from(customers).where(eq(customers.id, customerId)).limit(1);
    const c = rows[0];
    if (!c?.email) return res.status(400).json({ error: "customer_missing_email" });

    const ent = await resolveEntitlements(tenantId, customerId);
    const groups: string[] = [];
    if (ent.tierId && ["trialing", "active", "past_due"].includes(ent.status)) {
      groups.push("member");
      if (ent.tierSlug) groups.push(`tier_${ent.tierSlug}`);
    }
    const removeGroups = ent.status === "expired" || ent.status === "cancelled" ? ["member"] : [];

    const returnSsoUrl = payload.returnSsoUrl
      ?? (bridge.baseUrl ? `${bridge.baseUrl.replace(/\/$/, "")}/session/sso_login` : null);
    if (!returnSsoUrl) {
      return res.status(503).json({ error: "no_return_url" });
    }
    const { url } = buildSsoReturn({
      ssoSecret,
      returnSsoUrl,
      nonce: payload.nonce,
      externalId: customerId,
      email: c.email,
      name: [c.firstName, c.lastName].filter(Boolean).join(" ").trim() || c.email,
      addGroups: groups,
      removeGroups,
    });
    res.redirect(302, url);
  }));
}
