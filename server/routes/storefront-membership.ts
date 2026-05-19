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
import { syncMembershipRoles, revokeProviderLink } from "../services/membership/community-bridge";
import * as gifting from "../services/membership/gifting";
import crypto from "crypto";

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

// =====================================================================
// Task #2323 — OAuth-flow for Discord/Slack community-kobling.
//
// Per-tenant bridge-config må inneholde clientId + clientSecret. Vi
// bruker en kortlevd in-memory state-store (10 min TTL) for CSRF-vern
// av OAuth-callback. State er signert ikke nødvendig her fordi den kun
// brukes som lookup-nøkkel — verdien (tenantId+customerId+provider) er
// bare gyldig fra serverens minne.
//
// Config-felter pr bridge (jsonb):
//   discord: { botToken, guildId, roleMap?, clientId, clientSecret,
//              redirectUri? }
//   slack:   { botToken, groupMap?, clientId, clientSecret,
//              redirectUri? }
// =====================================================================
type OauthState = {
  tenantId: string;
  customerId: string;
  provider: "discord" | "slack";
  returnTo: string;
  expiresAt: number;
};
const oauthStates = new Map<string, OauthState>();
function putOauthState(s: Omit<OauthState, "expiresAt">): string {
  const token = crypto.randomBytes(24).toString("base64url");
  oauthStates.set(token, { ...s, expiresAt: Date.now() + 10 * 60 * 1000 });
  // Beste-innsats GC for å unngå memory-lek på langtkjørende prosesser.
  if (oauthStates.size > 5000) {
    const now = Date.now();
    for (const [k, v] of oauthStates) if (v.expiresAt < now) oauthStates.delete(k);
  }
  return token;
}
function popOauthState(token: string): OauthState | null {
  const s = oauthStates.get(token);
  if (!s) return null;
  oauthStates.delete(token);
  if (s.expiresAt < Date.now()) return null;
  return s;
}

function resolveRedirectUri(req: Request, provider: string, override?: string): string {
  if (override && /^https?:\/\//i.test(override)) return override;
  const publicUrl = process.env.STOREFRONT_PUBLIC_URL?.replace(/\/$/, "");
  const proto = (req.headers["x-forwarded-proto"] as string | undefined)?.split(",")[0] ?? req.protocol;
  const host = req.headers.host ?? "";
  const base = publicUrl || `${proto}://${host}`;
  return `${base}/api/storefront/v1/membership/community/${provider}/callback`;
}

function safeReturnTo(raw: unknown): string {
  // Begrens til relative paths for å unngå open-redirect.
  if (typeof raw !== "string" || raw.length === 0) return "/min-side";
  if (!raw.startsWith("/") || raw.startsWith("//")) return "/min-side";
  return raw;
}

export function registerStorefrontMembershipRoutes(app: Express): void {
  const base = "/api/storefront/v1/membership";

  // GET /tiers — pakker som tilbys på fronten.
  // Task #2450 — Inkluderer `features` (entitlements-preview) slik at
  // storefront kan vise hva som er inkludert per tier uten ekstra
  // rundtur per pakke.
  app.get(`${base}/tiers`, asyncHandler(async (req: Request, res: Response) => {
    const tenantId = requireTenant(req, res);
    if (!tenantId) return;
    const tiers = await membershipStore.listTiers(tenantId, { status: "active" });
    const withFeatures = await Promise.all(tiers.map(async (t) => {
      const feats = await membershipStore.listTierFeatures(tenantId, t.id);
      return {
        id: t.id,
        slug: t.slug,
        name: t.name,
        description: t.description,
        priceMinor: t.priceOre,
        currency: t.currency,
        billingInterval: t.billingInterval,
        trialDays: t.trialDays,
        sortOrder: t.sortOrder,
        features: feats.map((f) => ({ key: f.featureKey, value: f.value })),
      };
    }));
    res.json({ tiers: withFeatures });
  }));

  // GET /me/content — Task #2450. Lister alt gated medlems-innhold
  // kunden faktisk har tilgang til (decision === 'allow') med
  // progresjons-status. Brukes av /min-side/medlemskap.
  app.get(`${base}/me/content`, asyncHandler(async (req: Request, res: Response) => {
    const tenantId = requireTenant(req, res);
    if (!tenantId) return;
    const customerId = customerIdOf(req);
    if (!customerId) return res.status(401).json({ error: "not_authenticated" });

    const country = countryOf(req);
    const items = await membershipStore.listContentItems(tenantId, { status: "published" });
    const progress = await membershipStore.listProgressForCustomer(customerId);
    const progressByContent = new Map(progress.map((p) => [p.contentId, p]));

    const accessible: Array<Record<string, unknown>> = [];
    for (const item of items) {
      const decision = await decideAccess(item, { tenantId, customerId, countryCode: country });
      if (decision.decision !== "allow") continue;
      const p = progressByContent.get(item.id) ?? null;
      // For 'download'-type: prøv å plukke en URL fra body/metadata slik
      // at frontend kan gi en direkte nedlastings-lenke uten ekstra kall.
      let downloadUrl: string | null = null;
      const body = item.body as Record<string, unknown> | null;
      const meta = item.metadata as Record<string, unknown> | null;
      if (item.type === "download") {
        const fromBody = body && typeof body.url === "string" ? body.url
          : body && typeof body.downloadUrl === "string" ? body.downloadUrl : null;
        const fromMeta = meta && typeof meta.url === "string" ? meta.url
          : meta && typeof meta.downloadUrl === "string" ? meta.downloadUrl : null;
        downloadUrl = fromBody ?? fromMeta ?? null;
      }
      accessible.push({
        id: item.id,
        slug: item.slug,
        title: item.title,
        type: item.type,
        publishedAt: item.publishedAt,
        totalUnits: item.totalUnits,
        issuesCertificate: item.issuesCertificate,
        certificationThresholdPct: item.certificationThresholdPct,
        downloadUrl,
        progress: p ? {
          progressPct: p.progressPct,
          unitsCompleted: p.unitsCompleted,
          completedAt: p.completedAt,
          lastSeenAt: p.lastSeenAt,
        } : null,
      });
    }

    res.json({ items: accessible });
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

  // ===== Task #2323 — Discord/Slack OAuth connect-flow =====
  //
  // Flyten:
  //   1. Innlogget kunde åpner /min-side og klikker "Koble Discord".
  //   2. Klient kaller GET /community/discord/connect → vi sjekker
  //      bridge-config, lager state, redirecter til Discord OAuth.
  //   3. Discord redirecter tilbake til /community/discord/callback med
  //      ?code=&state=. Vi bytter koden mot access_token, henter user-id,
  //      oppretter community_links-rad og kaller syncMembershipRoles.
  //   4. Bruker sendes tilbake til returnTo (default /min-side).
  app.get(`${base}/community/:provider/connect`, asyncHandler(async (req: Request, res: Response) => {
    const tenantId = requireTenant(req, res);
    if (!tenantId) return;
    const customerId = customerIdOf(req);
    if (!customerId) return res.status(401).json({ error: "not_authenticated" });
    const provider = req.params.provider;
    if (provider !== "discord" && provider !== "slack") {
      return res.status(400).json({ error: "unsupported_provider" });
    }
    const bridge = await membershipStore.getCommunityBridge(tenantId, provider);
    if (!bridge || bridge.status === "disabled") {
      return res.status(503).json({ error: "bridge_not_configured" });
    }
    const cfg = (bridge.config ?? {}) as Record<string, unknown>;
    const clientId = typeof cfg.clientId === "string" ? cfg.clientId : "";
    if (!clientId) return res.status(503).json({ error: "oauth_client_id_missing" });

    const returnTo = safeReturnTo(req.query.returnTo);
    const state = putOauthState({ tenantId, customerId, provider, returnTo });
    const redirectUri = resolveRedirectUri(req, provider, typeof cfg.redirectUri === "string" ? cfg.redirectUri : undefined);

    let authUrl: string;
    if (provider === "discord") {
      const params = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: "code",
        scope: "identify guilds.join",
        state,
        prompt: "consent",
      });
      authUrl = `https://discord.com/api/oauth2/authorize?${params.toString()}`;
    } else {
      // Slack "Sign in with Slack" gir oss authed_user.id.
      const params = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: "code",
        scope: "",
        user_scope: "openid",
        state,
      });
      authUrl = `https://slack.com/oauth/v2/authorize?${params.toString()}`;
    }
    res.redirect(302, authUrl);
  }));

  app.get(`${base}/community/:provider/callback`, asyncHandler(async (req: Request, res: Response) => {
    const provider = req.params.provider;
    if (provider !== "discord" && provider !== "slack") {
      return res.status(400).json({ error: "unsupported_provider" });
    }
    const code = typeof req.query.code === "string" ? req.query.code : "";
    const stateToken = typeof req.query.state === "string" ? req.query.state : "";
    if (!code || !stateToken) {
      return res.status(400).json({ error: "missing_oauth_params" });
    }
    const state = popOauthState(stateToken);
    if (!state || state.provider !== provider) {
      return res.status(400).json({ error: "invalid_or_expired_state" });
    }
    // Sjekk at sesjonen fortsatt tilhører samme kunde — ellers kunne en
    // annen bruker som tilfeldigvis henter callback-URL koble sin egen
    // konto til en annen kundes medlemskap.
    const sessionCustomer = customerIdOf(req);
    if (sessionCustomer && sessionCustomer !== state.customerId) {
      return res.status(403).json({ error: "session_customer_mismatch" });
    }

    const bridge = await membershipStore.getCommunityBridge(state.tenantId, provider);
    if (!bridge || bridge.status === "disabled") {
      return res.status(503).json({ error: "bridge_not_configured" });
    }
    const cfg = (bridge.config ?? {}) as Record<string, unknown>;
    const clientId = String(cfg.clientId ?? "");
    const clientSecret = String(cfg.clientSecret ?? "");
    if (!clientId || !clientSecret) {
      return res.status(503).json({ error: "oauth_credentials_missing" });
    }
    const redirectUri = resolveRedirectUri(req, provider, typeof cfg.redirectUri === "string" ? cfg.redirectUri : undefined);

    let externalUserId = "";
    try {
      if (provider === "discord") {
        const tokenRes = await fetch("https://discord.com/api/oauth2/token", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            client_id: clientId,
            client_secret: clientSecret,
            grant_type: "authorization_code",
            code,
            redirect_uri: redirectUri,
          }).toString(),
        });
        if (!tokenRes.ok) {
          return res.status(502).json({ error: "discord_token_exchange_failed", status: tokenRes.status });
        }
        const tokenJson = (await tokenRes.json()) as { access_token?: string };
        if (!tokenJson.access_token) {
          return res.status(502).json({ error: "discord_token_missing" });
        }
        const userRes = await fetch("https://discord.com/api/users/@me", {
          headers: { Authorization: `Bearer ${tokenJson.access_token}` },
        });
        if (!userRes.ok) {
          return res.status(502).json({ error: "discord_user_lookup_failed", status: userRes.status });
        }
        const user = (await userRes.json()) as { id?: string };
        if (!user.id) return res.status(502).json({ error: "discord_user_id_missing" });
        externalUserId = user.id;

        // Beste-innsats: legg brukeren inn i guilden hvis vi har bot-token.
        // Krever at brukeren ga `guilds.join`-scope (gjort i connect).
        const botToken = String(cfg.botToken ?? "");
        const guildId = String(cfg.guildId ?? "");
        if (botToken && guildId) {
          await fetch(`https://discord.com/api/v10/guilds/${encodeURIComponent(guildId)}/members/${encodeURIComponent(externalUserId)}`, {
            method: "PUT",
            headers: { Authorization: `Bot ${botToken}`, "Content-Type": "application/json" },
            body: JSON.stringify({ access_token: tokenJson.access_token }),
          }).catch(() => null);
        }
      } else {
        const tokenRes = await fetch("https://slack.com/api/oauth.v2.access", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            client_id: clientId,
            client_secret: clientSecret,
            code,
            redirect_uri: redirectUri,
          }).toString(),
        });
        if (!tokenRes.ok) {
          return res.status(502).json({ error: "slack_token_exchange_failed", status: tokenRes.status });
        }
        const tokenJson = (await tokenRes.json()) as {
          ok?: boolean;
          error?: string;
          authed_user?: { id?: string };
        };
        if (!tokenJson.ok || !tokenJson.authed_user?.id) {
          return res.status(502).json({ error: "slack_oauth_failed", detail: tokenJson.error ?? "missing_user_id" });
        }
        externalUserId = tokenJson.authed_user.id;
      }
    } catch (err) {
      return res.status(502).json({
        error: "oauth_exception",
        detail: err instanceof Error ? err.message : String(err),
      });
    }

    await membershipStore.upsertCommunityLink({
      tenantId: state.tenantId,
      customerId: state.customerId,
      provider,
      externalUserId,
      status: "linked",
      assignedRoles: [],
    });

    // Tildel roller umiddelbart hvis kunden har aktivt medlemskap.
    // Beste-innsats — vi blokkerer ikke redirect på sync-feil.
    try {
      await syncMembershipRoles(state.tenantId, state.customerId);
    } catch {
      // ignored — community-bridge-retry-scheduler tar igjen.
    }

    res.redirect(302, state.returnTo);
  }));

  // POST /community/:provider/disconnect — kunden kobler fra integrasjonen.
  // Vi setter status='revoked' så syncMembershipRoles hopper over linken,
  // og kjører én sync til for å rydde opp roller på provider-siden.
  app.post(`${base}/community/:provider/disconnect`, asyncHandler(async (req: Request, res: Response) => {
    const tenantId = requireTenant(req, res);
    if (!tenantId) return;
    const customerId = customerIdOf(req);
    if (!customerId) return res.status(401).json({ error: "not_authenticated" });
    const provider = req.params.provider;
    if (provider !== "discord" && provider !== "slack") {
      return res.status(400).json({ error: "unsupported_provider" });
    }
    const links = await membershipStore.listCommunityLinks(tenantId, customerId);
    const existing = links.find((l) => l.provider === provider);
    if (!existing) return res.status(404).json({ error: "not_linked" });
    // Eksplisitt revocation av provider-roller FØR vi flagger link som
    // revoked — ellers ville sync re-applisert roller (active medlemskap
    // gir fortsatt desiredRoles=member/tier:*). Bruker revokeProviderLink
    // som kaller adapter direkte med desiredRoles=[].
    let revokeError: string | undefined;
    try {
      const result = await revokeProviderLink({
        tenantId,
        provider,
        externalUserId: existing.externalUserId,
      });
      if (!result.ok) revokeError = result.error;
    } catch (err) {
      revokeError = err instanceof Error ? err.message : "revoke_exception";
    }
    await membershipStore.upsertCommunityLink({
      tenantId,
      customerId,
      provider,
      externalUserId: existing.externalUserId,
      status: "revoked",
      assignedRoles: [],
    });
    res.json({ ok: true, revokeError: revokeError ?? null });
  }));

  // GET /community/me — liste over kundens koblinger (for /min-side).
  app.get(`${base}/community/me`, asyncHandler(async (req: Request, res: Response) => {
    const tenantId = requireTenant(req, res);
    if (!tenantId) return;
    const customerId = customerIdOf(req);
    if (!customerId) return res.status(401).json({ error: "not_authenticated" });
    const links = await membershipStore.listCommunityLinks(tenantId, customerId);
    const bridges = await membershipStore.listCommunityBridges(tenantId);
    const available = bridges
      .filter((b) => b.status !== "disabled")
      .filter((b) => {
        const cfg = (b.config ?? {}) as Record<string, unknown>;
        return typeof cfg.clientId === "string" && (cfg.clientId as string).length > 0;
      })
      .map((b) => ({ provider: b.provider, label: b.label }));
    res.json({
      links: links.map((l) => ({
        provider: l.provider,
        status: l.status,
        externalUserId: l.externalUserId,
        assignedRoles: l.assignedRoles ?? [],
        linkedAt: l.linkedAt,
        lastSyncedAt: l.lastSyncedAt,
      })),
      available,
    });
  }));

  // ===== Task #2754 — Gifting + transfer av medlemskap =====
  //
  // Gaveflyt:
  //   POST /gift           — kunde oppretter gave (foreløpig gratis;
  //                          paid-gift gjøres via /checkout/membership
  //                          med giftId i metadata i en oppfølger).
  //   GET  /me/gifts       — gaver giveren har sendt.
  //   POST /gift/:id/cancel — kansellerer egen ventende gave.
  //   POST /gift/claim/:token — mottakeren løser inn (krever login +
  //                          e-post-match).
  //
  // Overføring av eksisterende medlemskap:
  //   POST /me/transfer    — eier starter overføring til e-post.
  //   POST /me/transfer/:id/cancel — kansellerer ventende overføring.
  //   POST /transfer/claim/:token — mottakeren tar over medlemskapet.
  app.post(`${base}/gift`, asyncHandler(async (req: Request, res: Response) => {
    const tenantId = requireTenant(req, res);
    if (!tenantId) return;
    const customerId = customerIdOf(req);
    if (!customerId) return res.status(401).json({ error: "not_authenticated" });
    const schema = z.object({
      recipientEmail: z.string().email(),
      recipientName: z.string().max(200).optional(),
      tierId: z.string().min(1),
      periodsGranted: z.number().int().min(1).max(60).optional(),
      message: z.string().max(1000).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "validation_failed", details: parsed.error.flatten() });
    }
    try {
      const gift = await gifting.createGift({
        tenantId,
        fromCustomerId: customerId,
        brandId: req.front?.front.primaryBrandId ?? null,
        frontId: req.front?.front.id ?? null,
        recipientEmail: parsed.data.recipientEmail,
        recipientName: parsed.data.recipientName,
        tierId: parsed.data.tierId,
        periodsGranted: parsed.data.periodsGranted,
        message: parsed.data.message,
      });
      // NB: For paid gifts skal frontend deretter starte PSP-checkout
      // (Stripe/Vipps) for `gift.amountOre` med `metadata.giftId=gift.id`.
      // Webhook setter providerPaymentRef. Frikjøps-gifter (priceOre=0)
      // kan claim'es umiddelbart.
      res.status(201).json({ gift });
    } catch (err) {
      const code = err instanceof Error ? err.message : "internal_error";
      if (code === "tier_not_in_tenant") return res.status(404).json({ error: code });
      throw err;
    }
  }));

  app.get(`${base}/me/gifts`, asyncHandler(async (req: Request, res: Response) => {
    const tenantId = requireTenant(req, res);
    if (!tenantId) return;
    const customerId = customerIdOf(req);
    if (!customerId) return res.status(401).json({ error: "not_authenticated" });
    const gifts = await membershipStore.listGifts(tenantId, { fromCustomerId: customerId });
    res.json({ gifts });
  }));

  app.post(`${base}/gift/:id/cancel`, asyncHandler(async (req: Request, res: Response) => {
    const tenantId = requireTenant(req, res);
    if (!tenantId) return;
    const customerId = customerIdOf(req);
    if (!customerId) return res.status(401).json({ error: "not_authenticated" });
    try {
      const gift = await gifting.cancelGift(tenantId, req.params.id, customerId);
      if (!gift) return res.status(404).json({ error: "not_found" });
      res.json({ gift });
    } catch (err) {
      const code = err instanceof Error ? err.message : "internal_error";
      if (code === "not_gift_owner") return res.status(403).json({ error: code });
      return res.status(409).json({ error: code });
    }
  }));

  app.post(`${base}/gift/claim/:token`, asyncHandler(async (req: Request, res: Response) => {
    const customerId = customerIdOf(req);
    if (!customerId) return res.status(401).json({ error: "not_authenticated" });
    try {
      const result = await gifting.claimGift({
        token: req.params.token,
        claimingCustomerId: customerId,
      });
      res.status(201).json({
        gift: { id: result.gift.id, status: result.gift.status },
        membership: result.membership,
      });
    } catch (err) {
      const code = err instanceof Error ? err.message : "internal_error";
      if (code === "gift_not_found") return res.status(404).json({ error: code });
      if (code === "recipient_email_mismatch") return res.status(403).json({ error: code });
      // Task #2773 — paid gift uten bekreftet PSP-betaling. 402 lar
      // klienten skille fra vanlig 409-konflikt og kan tilby å fullføre
      // betaling først (POST /api/checkout/membership/gift).
      if (code === "gift_pending_payment") return res.status(402).json({ error: code });
      return res.status(409).json({ error: code });
    }
  }));

  app.post(`${base}/me/transfer`, asyncHandler(async (req: Request, res: Response) => {
    const tenantId = requireTenant(req, res);
    if (!tenantId) return;
    const customerId = customerIdOf(req);
    if (!customerId) return res.status(401).json({ error: "not_authenticated" });
    const schema = z.object({
      toEmail: z.string().email(),
      reason: z.string().max(500).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "validation_failed", details: parsed.error.flatten() });
    }
    try {
      const transfer = await gifting.createTransfer({
        tenantId,
        fromCustomerId: customerId,
        toEmail: parsed.data.toEmail,
        reason: parsed.data.reason,
      });
      res.status(201).json({ transfer });
    } catch (err) {
      const code = err instanceof Error ? err.message : "internal_error";
      if (code === "no_active_membership") return res.status(404).json({ error: code });
      return res.status(409).json({ error: code });
    }
  }));

  app.post(`${base}/me/transfer/:id/cancel`, asyncHandler(async (req: Request, res: Response) => {
    const tenantId = requireTenant(req, res);
    if (!tenantId) return;
    const customerId = customerIdOf(req);
    if (!customerId) return res.status(401).json({ error: "not_authenticated" });
    try {
      const transfer = await membershipStore.getTransferById(tenantId, req.params.id);
      if (!transfer) return res.status(404).json({ error: "not_found" });
      if (transfer.fromCustomerId !== customerId) return res.status(403).json({ error: "not_transfer_owner" });
      if (transfer.status !== "pending") return res.status(409).json({ error: `transfer_${transfer.status}` });
      const updated = await membershipStore.updateTransfer(tenantId, transfer.id, { status: "cancelled" });
      res.json({ transfer: updated });
    } catch (err) {
      throw err;
    }
  }));

  app.post(`${base}/transfer/claim/:token`, asyncHandler(async (req: Request, res: Response) => {
    const customerId = customerIdOf(req);
    if (!customerId) return res.status(401).json({ error: "not_authenticated" });
    try {
      const result = await gifting.claimTransfer({
        token: req.params.token,
        claimingCustomerId: customerId,
      });
      res.status(200).json({
        transfer: { id: result.transfer.id, status: result.transfer.status },
        membership: result.membership,
      });
    } catch (err) {
      const code = err instanceof Error ? err.message : "internal_error";
      if (code === "transfer_not_found") return res.status(404).json({ error: code });
      if (code === "recipient_email_mismatch") return res.status(403).json({ error: code });
      return res.status(409).json({ error: code });
    }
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
