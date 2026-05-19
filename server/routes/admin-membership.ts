// Admin-API for Membership-modulen — Task #2299.
// Tier-konfigurator, medlems-liste, content-gating, progresjon, donor.
// Mountes på /api/admin/membership/*. Krever requireAdmin og scopes på
// req.tenantContext.tenantId der det er relevant.
//
// SIKKERHET: Alle resource-by-id-handlers SKAL hente tenantId fra
// req.tenantContext og videresende til storage-laget. tenantOf() kaster
// 403 hvis kontekst mangler — vi tillater IKKE at en bruker uten
// tenant-scope treffer disse rutene.

import type { Express, Request, Response } from "express";
import { z } from "zod";
import { requireAdmin } from "../auth";
import { asyncHandler } from "./shared";
import { requireTenantContext } from "../middleware/tenant-scope";
import * as membershipStore from "../storage/membership";
import { resolveEntitlements } from "../services/membership/entitlements";
import { decideAccess } from "../services/membership/gating";
import { maybeIssueCertificate } from "../services/membership/certificates";
import {
  issueTaxReceiptForCustomer,
  buildSkatteetatenXmlExport,
  NORWAY_TAX_DEDUCTION_MIN_ORE,
} from "../services/membership/donor";
import { syncMembershipRoles } from "../services/membership/community-bridge";
import * as gifting from "../services/membership/gifting";
import { insertCommunityBridgeSchema } from "@shared/schema";
import * as tierEngine from "../services/membership/tier-engine";
import { logAudit } from "../audit";
import {
  insertMembershipTierSchema,
  insertMembershipSchema,
  insertMembershipContentItemSchema,
  insertDonationCampaignSchema,
  insertDonationSchema,
  insertCommunityLinkSchema,
} from "@shared/schema";

class TenantRequiredError extends Error {
  status = 403;
  code = "tenant_context_required";
  constructor() { super("tenant_context_required"); }
}

function tenantOf(req: Request): string {
  // Krev gyldig tenant-kontekst — fallback til "matrixcore" er fjernet
  // bevisst (kunne ellers gi sammenblanding på tvers av tenants).
  const ctx = requireTenantContext(req);
  if (!ctx?.tenantId) throw new TenantRequiredError();
  return ctx.tenantId;
}

// Pr-skjema "uten tenantId" — vi bruker omit({ tenantId: true })
// direkte på hvert insert-skjema slik at klienten ikke kan overstyre
// tenant-tilhørighet. Routes fyller tenantId server-side og re-parser
// med fullt insert-skjema for å validere notNull-feltene riktig.

// =====================================================================
// Tiers
// =====================================================================

const tierBodySchema = insertMembershipTierSchema.omit({ tenantId: true }).partial();
const membershipBodySchemaBase = insertMembershipSchema.omit({ tenantId: true }).partial();
const contentBodySchemaBase = insertMembershipContentItemSchema.omit({ tenantId: true }).partial();
const campaignBodySchemaBase = insertDonationCampaignSchema.omit({ tenantId: true }).partial();
const donationBodySchemaBase = insertDonationSchema.omit({ tenantId: true }).partial();
const communityLinkBodySchemaBase = insertCommunityLinkSchema.omit({ tenantId: true }).partial();

async function listTiersHandler(req: Request, res: Response) {
  const tenantId = tenantOf(req);
  const status = typeof req.query.status === "string" ? req.query.status : undefined;
  const tiers = await membershipStore.listTiers(tenantId, { status });
  // Inkluder features for hvert tier — billig nok ved få tiers pr tenant.
  const withFeatures = await Promise.all(tiers.map(async (t) => ({
    ...t,
    features: await membershipStore.listTierFeatures(tenantId, t.id),
  })));
  res.json({ tiers: withFeatures });
}

async function createTierHandler(req: Request, res: Response) {
  const tenantId = tenantOf(req);
  const parsed = tierBodySchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "validation_failed", details: parsed.error.flatten() });
  // Felt som er .notNull() i schema må være satt — la zod på underliggende
  // insert-skjemaet validere ved å re-parse med tenantId i bagasjen.
  const fullParsed = insertMembershipTierSchema.safeParse({ ...parsed.data, tenantId });
  if (!fullParsed.success) return res.status(400).json({ error: "validation_failed", details: fullParsed.error.flatten() });
  const tier = await membershipStore.createTier(fullParsed.data);
  res.status(201).json({ tier });
}

async function updateTierHandler(req: Request, res: Response) {
  const tenantId = tenantOf(req);
  const parsed = tierBodySchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "validation_failed", details: parsed.error.flatten() });
  const tier = await membershipStore.updateTier(tenantId, req.params.id, parsed.data);
  if (!tier) return res.status(404).json({ error: "not_found" });
  res.json({ tier });
}

async function archiveTierHandler(req: Request, res: Response) {
  const tenantId = tenantOf(req);
  const ok = await membershipStore.archiveTier(tenantId, req.params.id);
  if (!ok) return res.status(404).json({ error: "not_found" });
  res.json({ ok: true });
}

async function setTierFeaturesHandler(req: Request, res: Response) {
  const tenantId = tenantOf(req);
  const schema = z.object({ features: z.record(z.string()) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "validation_failed", details: parsed.error.flatten() });
  const ok = await membershipStore.setTierFeatures(tenantId, req.params.id, parsed.data.features);
  if (!ok) return res.status(404).json({ error: "not_found" });
  res.json({ ok: true });
}

// =====================================================================
// Memberships
// =====================================================================

const membershipBodySchema = membershipBodySchemaBase;

async function listMembershipsHandler(req: Request, res: Response) {
  const tenantId = tenantOf(req);
  const tierId = typeof req.query.tierId === "string" ? req.query.tierId : undefined;
  const status = typeof req.query.status === "string" ? req.query.status : undefined;
  const list = await membershipStore.listMemberships(tenantId, { tierId, status });
  res.json({ memberships: list });
}

async function createMembershipHandler(req: Request, res: Response) {
  const tenantId = tenantOf(req);
  const parsed = membershipBodySchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "validation_failed", details: parsed.error.flatten() });
  const fullParsed = insertMembershipSchema.safeParse({ ...parsed.data, tenantId });
  if (!fullParsed.success) return res.status(400).json({ error: "validation_failed", details: fullParsed.error.flatten() });
  const membership = await membershipStore.createMembership(fullParsed.data);
  // Auto-rolle-sync ved opprettelse hvis kunden allerede har community-link.
  await syncMembershipRoles(tenantId, membership.customerId).catch(() => null);
  res.status(201).json({ membership });
}

// Task #2442 — Pro-rata beregnes ALLTID server-side via tier-engine.
// `overrideProratedAmountOre` aksepteres kun fra admin-flate hvis caller
// eksplisitt sender det (legacy-kompatibilitet) — storefront-flate
// bruker aldri override.
const changeTierSchema = z.object({
  toTierId: z.string().min(1),
  // Klient-styrt override — beholdt for legacy-admin-bruk men ignoreres
  // dersom 0 eller mangler. Storefront-routes må aldri sette dette.
  proratedAmountOre: z.number().int().optional(),
  reason: z.string().max(500).optional(),
});

async function changeTierHandler(req: Request, res: Response) {
  const tenantId = tenantOf(req);
  const parsed = changeTierSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "validation_failed", details: parsed.error.flatten() });
  try {
    const result = await tierEngine.changeTier({
      tenantId,
      membershipId: req.params.id,
      toTierId: parsed.data.toTierId,
      reason: parsed.data.reason ?? null,
      changedByUserId: req.session?.userId ?? null,
      overrideProratedAmountOre: parsed.data.proratedAmountOre,
    });
    // Sync community roles for nytt tier.
    await syncMembershipRoles(tenantId, result.membership.customerId).catch(() => null);
    await logAudit(req, "b2c_membership_change", "membership", result.membership.id, {
      fromTierId: result.fromTier.id,
      toTierId: result.toTier.id,
      proratedAmountOre: result.proration.proratedAmountOre,
    });
    res.json({ membership: result.membership, proration: result.proration });
  } catch (err: unknown) {
    const code = err instanceof Error ? err.message : "internal_error";
    if (code === "membership_not_found") return res.status(404).json({ error: code });
    if (code === "same_tier") return res.status(409).json({ error: code });
    if (code === "tier_not_in_tenant" || code === "from_tier_missing") {
      return res.status(400).json({ error: code });
    }
    throw err;
  }
}

async function pauseMembershipHandler(req: Request, res: Response) {
  const tenantId = tenantOf(req);
  const schema = z.object({ pausedUntil: z.string().datetime() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "validation_failed", details: parsed.error.flatten() });
  const membership = await membershipStore.getMembership(tenantId, req.params.id);
  if (!membership) return res.status(404).json({ error: "not_found" });
  const updated = await membershipStore.updateMembership(tenantId, req.params.id, {
    status: "paused",
    pausedUntil: new Date(parsed.data.pausedUntil),
  });
  if (!updated) return res.status(404).json({ error: "not_found" });
  await tierEngine.recordLifecycleEvent({
    tenantId,
    membershipId: updated.id,
    customerId: updated.customerId,
    eventType: "paused",
    fromTierId: updated.tierId,
    payload: { pausedUntil: parsed.data.pausedUntil },
  });
  await logAudit(req, "b2c_membership_pause", "membership", updated.id, {
    pausedUntil: parsed.data.pausedUntil,
  });
  res.json({ membership: updated });
}

async function cancelMembershipHandler(req: Request, res: Response) {
  const tenantId = tenantOf(req);
  const schema = z.object({
    atPeriodEnd: z.boolean().default(true),
    reason: z.string().max(500).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "validation_failed", details: parsed.error.flatten() });
  try {
    const updated = await tierEngine.cancelTier({
      tenantId,
      membershipId: req.params.id,
      atPeriodEnd: parsed.data.atPeriodEnd,
      reason: parsed.data.reason ?? null,
      changedByUserId: req.session?.userId ?? null,
    });
    await logAudit(req, "b2c_membership_cancel", "membership", updated.id, {
      atPeriodEnd: parsed.data.atPeriodEnd,
      reason: parsed.data.reason ?? null,
    });
    res.json({ membership: updated });
  } catch (err: unknown) {
    const code = err instanceof Error ? err.message : "internal_error";
    if (code === "membership_not_found") return res.status(404).json({ error: code });
    throw err;
  }
}

// =====================================================================
// Lifecycle events (Task #2442) — admin-konsoll: vis hva som har skjedd
// med medlemskap over tid. Filtrerbar på membershipId/customerId.
// =====================================================================
async function listLifecycleEventsHandler(req: Request, res: Response) {
  const tenantId = tenantOf(req);
  const membershipId = typeof req.query.membershipId === "string" ? req.query.membershipId : undefined;
  const customerId = typeof req.query.customerId === "string" ? req.query.customerId : undefined;
  const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 100));
  const events = await tierEngine.listLifecycleEvents(tenantId, { membershipId, customerId, limit });
  res.json({ events });
}

// =====================================================================
// Entitlements (admin-debug)
// =====================================================================

async function getCustomerEntitlementsHandler(req: Request, res: Response) {
  const tenantId = tenantOf(req);
  const ent = await resolveEntitlements(tenantId, req.params.customerId);
  res.json({ entitlements: ent });
}

// =====================================================================
// Content items + gating + progress + certificates
// =====================================================================

const contentBodySchema = contentBodySchemaBase;

async function listContentHandler(req: Request, res: Response) {
  const tenantId = tenantOf(req);
  const frontId = typeof req.query.frontId === "string" ? req.query.frontId : undefined;
  const status = typeof req.query.status === "string" ? req.query.status : undefined;
  const items = await membershipStore.listContentItems(tenantId, { frontId, status });
  res.json({ items });
}

async function createContentHandler(req: Request, res: Response) {
  const tenantId = tenantOf(req);
  const parsed = contentBodySchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "validation_failed", details: parsed.error.flatten() });
  const fullParsed = insertMembershipContentItemSchema.safeParse({ ...parsed.data, tenantId });
  if (!fullParsed.success) return res.status(400).json({ error: "validation_failed", details: fullParsed.error.flatten() });
  const item = await membershipStore.createContentItem(fullParsed.data);
  res.status(201).json({ item });
}

async function updateContentHandler(req: Request, res: Response) {
  const tenantId = tenantOf(req);
  const parsed = contentBodySchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "validation_failed", details: parsed.error.flatten() });
  const item = await membershipStore.updateContentItem(tenantId, req.params.id, parsed.data);
  if (!item) return res.status(404).json({ error: "not_found" });
  res.json({ item });
}

async function previewGatingHandler(req: Request, res: Response) {
  const tenantId = tenantOf(req);
  const item = await membershipStore.getContentItem(tenantId, req.params.id);
  if (!item) return res.status(404).json({ error: "not_found" });
  const customerId = typeof req.query.customerId === "string" ? req.query.customerId : null;
  const country = typeof req.query.country === "string" ? req.query.country : null;
  const decision = await decideAccess(item, { tenantId, customerId, countryCode: country });
  res.json({ decision });
}

async function listProgressHandler(req: Request, res: Response) {
  const tenantId = tenantOf(req);
  // Sjekk content-eierskap eksplisitt så 404 vs 403 er konsistent.
  const item = await membershipStore.getContentItem(tenantId, req.params.id);
  if (!item) return res.status(404).json({ error: "not_found" });
  const rows = await membershipStore.listProgressForContent(tenantId, req.params.id);
  res.json({ progress: rows });
}

async function issueCertHandler(req: Request, res: Response) {
  const tenantId = tenantOf(req);
  const schema = z.object({
    customerId: z.string().min(1),
    contentId: z.string().min(1),
    recipientName: z.string().min(1),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "validation_failed", details: parsed.error.flatten() });
  const result = await maybeIssueCertificate({ tenantId, ...parsed.data });
  res.json(result);
}

// =====================================================================
// Donor-modul
// =====================================================================

const campaignBodySchema = campaignBodySchemaBase;

async function listCampaignsHandler(req: Request, res: Response) {
  const tenantId = tenantOf(req);
  const campaigns = await membershipStore.listDonationCampaigns(tenantId);
  res.json({ campaigns });
}

async function createCampaignHandler(req: Request, res: Response) {
  const tenantId = tenantOf(req);
  const parsed = campaignBodySchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "validation_failed", details: parsed.error.flatten() });
  const fullParsed = insertDonationCampaignSchema.safeParse({ ...parsed.data, tenantId });
  if (!fullParsed.success) return res.status(400).json({ error: "validation_failed", details: fullParsed.error.flatten() });
  const campaign = await membershipStore.createDonationCampaign(fullParsed.data);
  res.status(201).json({ campaign });
}

async function updateCampaignHandler(req: Request, res: Response) {
  const tenantId = tenantOf(req);
  const parsed = campaignBodySchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "validation_failed", details: parsed.error.flatten() });
  const campaign = await membershipStore.updateDonationCampaign(tenantId, req.params.id, parsed.data);
  if (!campaign) return res.status(404).json({ error: "not_found" });
  res.json({ campaign });
}

async function listDonationsHandler(req: Request, res: Response) {
  const tenantId = tenantOf(req);
  const campaignId = typeof req.query.campaignId === "string" ? req.query.campaignId : undefined;
  const year = typeof req.query.year === "string" ? Number(req.query.year) : undefined;
  const list = await membershipStore.listDonations(tenantId, {
    campaignId,
    year: year && !Number.isNaN(year) ? year : undefined,
  });
  res.json({ donations: list });
}

async function createDonationHandler(req: Request, res: Response) {
  const tenantId = tenantOf(req);
  const parsed = donationBodySchemaBase.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "validation_failed", details: parsed.error.flatten() });
  const fullParsed = insertDonationSchema.safeParse({ ...parsed.data, tenantId });
  if (!fullParsed.success) return res.status(400).json({ error: "validation_failed", details: fullParsed.error.flatten() });
  const donation = await membershipStore.createDonation(fullParsed.data);
  res.status(201).json({ donation });
}

async function confirmDonationHandler(req: Request, res: Response) {
  const tenantId = tenantOf(req);
  const schema = z.object({ providerPaymentRef: z.string().optional() });
  const parsed = schema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: "validation_failed", details: parsed.error.flatten() });
  const donation = await membershipStore.confirmDonation(tenantId, req.params.id, parsed.data.providerPaymentRef);
  if (!donation) return res.status(409).json({ error: "not_pending_or_missing" });
  res.json({ donation });
}

const issueTaxReceiptSchema = z.object({
  customerId: z.string().min(1),
  recipientName: z.string().min(1),
  recipientEmail: z.string().email().optional(),
  year: z.number().int().min(2000).max(2100),
});

async function issueTaxReceiptHandler(req: Request, res: Response) {
  const tenantId = tenantOf(req);
  const parsed = issueTaxReceiptSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "validation_failed", details: parsed.error.flatten() });
  const result = await issueTaxReceiptForCustomer({
    tenantId,
    customerId: parsed.data.customerId,
    recipientName: parsed.data.recipientName,
    recipientEmail: parsed.data.recipientEmail ?? null,
    year: parsed.data.year,
  });
  res.json({ result, minimumOre: NORWAY_TAX_DEDUCTION_MIN_ORE });
}

async function listTaxReceiptsHandler(req: Request, res: Response) {
  const tenantId = tenantOf(req);
  const year = Number(req.query.year);
  if (!Number.isFinite(year)) return res.status(400).json({ error: "year_required" });
  const receipts = await membershipStore.listTaxReceipts(tenantId, year);
  res.json({ receipts });
}

const xmlExportSchema = z.object({
  organizationNumber: z.string().min(9).max(11),
  year: z.number().int().min(2000).max(2100),
});

async function xmlExportHandler(req: Request, res: Response) {
  const tenantId = tenantOf(req);
  const parsed = xmlExportSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "validation_failed", details: parsed.error.flatten() });
  const receipts = await membershipStore.listTaxReceipts(tenantId, parsed.data.year);
  const xml = buildSkatteetatenXmlExport({
    tenantId,
    organizationNumber: parsed.data.organizationNumber,
    year: parsed.data.year,
    receipts: receipts.map((r) => ({
      recipientName: r.recipientName,
      totalAmountOre: r.totalAmountOre,
      receiptNumber: r.receiptNumber,
    })),
  });
  // Persistert snapshot — slik at vi kan laste ned akkurat den filen
  // som ble innrapportert, selv om donations endrer seg senere.
  await membershipStore.saveTaxReportArtifact({
    tenantId,
    year: parsed.data.year,
    receiptCount: receipts.length,
    totalAmountOre: receipts.reduce((s, r) => s + (r.totalAmountOre ?? 0), 0),
    source: "manual",
    xml,
  });
  res.type("application/xml").send(xml);
}

async function listTaxReportArtifactsHandler(req: Request, res: Response) {
  const tenantId = tenantOf(req);
  const year = Number(req.query.year);
  const artifacts = await membershipStore.listTaxReportArtifacts(
    tenantId,
    Number.isFinite(year) ? year : undefined,
  );
  // Ikke send hele XML i listen — bare metadata. Klient laster ned via :id.
  res.json({ artifacts: artifacts.map(({ xml: _xml, ...rest }) => rest) });
}

async function downloadTaxReportArtifactHandler(req: Request, res: Response) {
  const tenantId = tenantOf(req);
  const artifact = await membershipStore.getTaxReportArtifact(tenantId, req.params.id);
  if (!artifact) return res.status(404).json({ error: "not_found" });
  res
    .type("application/xml")
    .set("Content-Disposition", `attachment; filename="skatt-${artifact.year}-${artifact.id}.xml"`)
    .send(artifact.xml);
}

// =====================================================================
// Community bridge
// =====================================================================

async function listCommunityLinksHandler(req: Request, res: Response) {
  const tenantId = tenantOf(req);
  const links = await membershipStore.listCommunityLinks(tenantId, req.params.customerId);
  res.json({ links });
}

async function upsertCommunityLinkHandler(req: Request, res: Response) {
  const tenantId = tenantOf(req);
  const parsed = communityLinkBodySchemaBase.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "validation_failed", details: parsed.error.flatten() });
  const fullParsed = insertCommunityLinkSchema.safeParse({ ...parsed.data, tenantId });
  if (!fullParsed.success) return res.status(400).json({ error: "validation_failed", details: fullParsed.error.flatten() });
  const link = await membershipStore.upsertCommunityLink(fullParsed.data);
  res.status(201).json({ link });
}

async function syncRolesHandler(req: Request, res: Response) {
  const tenantId = tenantOf(req);
  const result = await syncMembershipRoles(tenantId, req.params.customerId);
  res.json(result);
}

// ===== Task #2498 — community_bridges CRUD =====

const bridgeBodySchema = insertCommunityBridgeSchema.omit({ tenantId: true }).partial();

async function listBridgesHandler(req: Request, res: Response) {
  const tenantId = tenantOf(req);
  const bridges = await membershipStore.listCommunityBridges(tenantId);
  // Maskér secrets før vi sender til frontend — admin kan rotere men
  // ikke lese eksisterende secret-verdi.
  const masked = bridges.map((b) => {
    const cfg = (b.config ?? {}) as Record<string, unknown>;
    const out: Record<string, unknown> = { ...cfg };
    for (const key of Object.keys(out)) {
      if (/secret|token/i.test(key) && typeof out[key] === "string" && (out[key] as string).length > 0) {
        out[key] = "•••";
      }
    }
    return { ...b, config: out };
  });
  res.json({ bridges: masked });
}

async function upsertBridgeHandler(req: Request, res: Response) {
  const tenantId = tenantOf(req);
  const parsed = bridgeBodySchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "validation_failed", details: parsed.error.flatten() });
  if (!parsed.data.provider) return res.status(400).json({ error: "provider_required" });
  const fullParsed = insertCommunityBridgeSchema.safeParse({ ...parsed.data, tenantId });
  if (!fullParsed.success) return res.status(400).json({ error: "validation_failed", details: fullParsed.error.flatten() });

  // Secret-retention: bevar eksisterende secret/token-verdier hvis
  // klienten enten (a) sender masken "•••" eller (b) utelater nøkkelen
  // helt. Uten (b) ville et PATCH-style payload uten secret-feltene
  // overskrevet config-objektet og dermed slettet bot-tokens i jsonb.
  const existing = await membershipStore.getCommunityBridge(tenantId, fullParsed.data.provider);
  const incomingCfg = (fullParsed.data.config ?? {}) as Record<string, unknown>;
  if (existing) {
    const existingCfg = (existing.config ?? {}) as Record<string, unknown>;
    // (a) demaskering
    for (const k of Object.keys(incomingCfg)) {
      if (/secret|token/i.test(k) && incomingCfg[k] === "•••" && typeof existingCfg[k] === "string") {
        incomingCfg[k] = existingCfg[k];
      }
    }
    // (b) bevar utelatte secret/token-felter
    for (const k of Object.keys(existingCfg)) {
      if (/secret|token/i.test(k) && !(k in incomingCfg) && typeof existingCfg[k] === "string") {
        incomingCfg[k] = existingCfg[k];
      }
    }
  }
  const bridge = await membershipStore.upsertCommunityBridge({
    ...fullParsed.data,
    config: incomingCfg,
  });
  res.status(201).json({ bridge });
}

async function deleteBridgeHandler(req: Request, res: Response) {
  const tenantId = tenantOf(req);
  const ok = await membershipStore.deleteCommunityBridge(tenantId, req.params.provider);
  if (!ok) return res.status(404).json({ error: "not_found" });
  res.json({ ok: true });
}

// =====================================================================
// Registrering
// =====================================================================

export function registerAdminMembershipRoutes(app: Express): void {
  // Tiers
  app.get("/api/admin/membership/tiers", requireAdmin, asyncHandler(listTiersHandler));
  app.post("/api/admin/membership/tiers", requireAdmin, asyncHandler(createTierHandler));
  app.patch("/api/admin/membership/tiers/:id", requireAdmin, asyncHandler(updateTierHandler));
  app.delete("/api/admin/membership/tiers/:id", requireAdmin, asyncHandler(archiveTierHandler));
  app.put("/api/admin/membership/tiers/:id/features", requireAdmin, asyncHandler(setTierFeaturesHandler));

  // Memberships
  app.get("/api/admin/membership/memberships", requireAdmin, asyncHandler(listMembershipsHandler));
  app.post("/api/admin/membership/memberships", requireAdmin, asyncHandler(createMembershipHandler));
  app.post("/api/admin/membership/memberships/:id/change-tier", requireAdmin, asyncHandler(changeTierHandler));
  app.post("/api/admin/membership/memberships/:id/pause", requireAdmin, asyncHandler(pauseMembershipHandler));
  app.post("/api/admin/membership/memberships/:id/cancel", requireAdmin, asyncHandler(cancelMembershipHandler));
  app.get("/api/admin/membership/lifecycle-events", requireAdmin, asyncHandler(listLifecycleEventsHandler));

  // Entitlements debug
  app.get("/api/admin/membership/customers/:customerId/entitlements", requireAdmin, asyncHandler(getCustomerEntitlementsHandler));

  // Content + gating + progress + certificates
  app.get("/api/admin/membership/content", requireAdmin, asyncHandler(listContentHandler));
  app.post("/api/admin/membership/content", requireAdmin, asyncHandler(createContentHandler));
  app.patch("/api/admin/membership/content/:id", requireAdmin, asyncHandler(updateContentHandler));
  app.get("/api/admin/membership/content/:id/preview-gating", requireAdmin, asyncHandler(previewGatingHandler));
  app.get("/api/admin/membership/content/:id/progress", requireAdmin, asyncHandler(listProgressHandler));
  app.post("/api/admin/membership/certificates/issue", requireAdmin, asyncHandler(issueCertHandler));

  // Donor-modul
  app.get("/api/admin/membership/donor/campaigns", requireAdmin, asyncHandler(listCampaignsHandler));
  app.post("/api/admin/membership/donor/campaigns", requireAdmin, asyncHandler(createCampaignHandler));
  app.patch("/api/admin/membership/donor/campaigns/:id", requireAdmin, asyncHandler(updateCampaignHandler));
  app.get("/api/admin/membership/donor/donations", requireAdmin, asyncHandler(listDonationsHandler));
  app.post("/api/admin/membership/donor/donations", requireAdmin, asyncHandler(createDonationHandler));
  app.post("/api/admin/membership/donor/donations/:id/confirm", requireAdmin, asyncHandler(confirmDonationHandler));
  app.post("/api/admin/membership/donor/tax-receipts/issue", requireAdmin, asyncHandler(issueTaxReceiptHandler));
  app.get("/api/admin/membership/donor/tax-receipts", requireAdmin, asyncHandler(listTaxReceiptsHandler));
  app.post("/api/admin/membership/donor/skatteetaten-export", requireAdmin, asyncHandler(xmlExportHandler));
  app.get("/api/admin/membership/donor/skatteetaten-artifacts", requireAdmin, asyncHandler(listTaxReportArtifactsHandler));
  app.get("/api/admin/membership/donor/skatteetaten-artifacts/:id", requireAdmin, asyncHandler(downloadTaxReportArtifactHandler));

  // Community bridge
  app.get("/api/admin/membership/community/links/:customerId", requireAdmin, asyncHandler(listCommunityLinksHandler));
  app.post("/api/admin/membership/community/links", requireAdmin, asyncHandler(upsertCommunityLinkHandler));
  app.post("/api/admin/membership/community/sync/:customerId", requireAdmin, asyncHandler(syncRolesHandler));

  // Task #2498 — community_bridges (Discourse / Discord / Slack-config).
  app.get("/api/admin/membership/community/bridges", requireAdmin, asyncHandler(listBridgesHandler));
  app.post("/api/admin/membership/community/bridges", requireAdmin, asyncHandler(upsertBridgeHandler));
  app.delete("/api/admin/membership/community/bridges/:provider", requireAdmin, asyncHandler(deleteBridgeHandler));

  // Task #2754 — Gifting: admin kan tildele/komp medlemskaps-gave til
  // en e-post (fromCustomerId=null), eller kansellere ventende gaver.
  app.get("/api/admin/membership/gifts", requireAdmin, asyncHandler(async (req, res) => {
    const tenantId = tenantOf(req);
    const status = typeof req.query.status === "string" ? req.query.status : undefined;
    const gifts = await membershipStore.listGifts(tenantId, { status });
    res.json({ gifts });
  }));

  app.post("/api/admin/membership/gifts", requireAdmin, asyncHandler(async (req, res) => {
    const tenantId = tenantOf(req);
    const schema = z.object({
      recipientEmail: z.string().email(),
      recipientName: z.string().max(200).optional(),
      tierId: z.string().min(1),
      periodsGranted: z.number().int().min(1).max(60).optional(),
      message: z.string().max(1000).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "validation_failed", details: parsed.error.flatten() });
    try {
      const gift = await gifting.createGift({
        tenantId,
        fromCustomerId: null, // admin
        recipientEmail: parsed.data.recipientEmail,
        recipientName: parsed.data.recipientName,
        tierId: parsed.data.tierId,
        periodsGranted: parsed.data.periodsGranted,
        message: parsed.data.message,
        // Task #2773 — admin-tildelte gaver er comp og krever ikke PSP-betaling.
        skipPayment: true,
      });
      await logAudit(req, "membership.gift.create", { giftId: gift.id, tierId: gift.tierId, recipientEmail: gift.recipientEmail });
      res.status(201).json({ gift });
    } catch (err) {
      const code = err instanceof Error ? err.message : "internal_error";
      if (code === "tier_not_in_tenant") return res.status(404).json({ error: code });
      throw err;
    }
  }));

  app.post("/api/admin/membership/gifts/:id/cancel", requireAdmin, asyncHandler(async (req, res) => {
    const tenantId = tenantOf(req);
    try {
      const gift = await gifting.cancelGift(tenantId, req.params.id, null);
      if (!gift) return res.status(404).json({ error: "not_found" });
      await logAudit(req, "membership.gift.cancel", { giftId: gift.id });
      res.json({ gift });
    } catch (err) {
      const code = err instanceof Error ? err.message : "internal_error";
      return res.status(409).json({ error: code });
    }
  }));
}
