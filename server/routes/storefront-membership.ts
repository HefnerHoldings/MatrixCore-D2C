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
import { maybeIssueCertificate } from "../services/membership/certificates";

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

  // GET /certificates — kundens utstedte sertifikater (scopet til tenant).
  app.get(`${base}/certificates`, asyncHandler(async (req: Request, res: Response) => {
    const tenantId = requireTenant(req, res);
    if (!tenantId) return;
    const customerId = customerIdOf(req);
    if (!customerId) return res.status(401).json({ error: "not_authenticated" });
    const list = await membershipStore.listCertificatesForCustomer(tenantId, customerId);
    res.json({ certificates: list });
  }));
}
