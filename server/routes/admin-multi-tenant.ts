// Task #2294 — Admin-API for multi-tenant fundament.
//
// Endepunkter:
//   GET    /api/admin/me/tenant-context       — full kontekst for innlogget bruker
//   GET    /api/admin/me/orgs                  — orgs brukeren kan velge
//   GET    /api/admin/me/brands                — brands brukeren kan velge
//   POST   /api/admin/me/active-org            — sett aktiv org i sesjonen
//   POST   /api/admin/me/active-brand          — sett aktiv brand-filter
//
//   GET    /api/admin/tenants                  — liste tenants (super-admin only)
//   GET    /api/admin/tenants/:id/orgs         — orgs i en tenant
//   GET    /api/admin/orgs/:id/brands          — brands i en org
//   POST   /api/admin/orgs/:id/brands          — opprett brand
//
//   GET    /api/admin/fronts/:id/assortment    — front-brand-assortment
//   PUT    /api/admin/fronts/:id/assortment    — overskriv assortment
//   PATCH  /api/admin/fronts/:id/primary-brand — sett primary_brand_id
//
//   GET    /api/admin/tenants/:id/sharing-policy   — datadelings-policy
//   PUT    /api/admin/tenants/:id/sharing-policy   — oppdater policy
//
//   GET    /api/admin/tenants/:id/cross-org-grants — cross-org-grants
//   POST   /api/admin/tenants/:id/cross-org-grants — tildel grant
//   DELETE /api/admin/tenants/:id/cross-org-grants/:grantId — tilbakekall
//
//   GET    /api/admin/tenants/:id/cross-org-log    — siste tilgangs-events
import type { Express, Request, Response } from "express";
import { z } from "zod";
import { sql, eq, and, desc, isNull } from "drizzle-orm";
import { db } from "../db";
import {
  tenants,
  organizations,
  brands,
  frontBrandAssortment,
  tenantDataSharingPolicy,
  userCrossOrgGrants,
  crossOrgAccessLog,
  fronts,
  CROSS_ORG_PERMISSIONS,
  SHARING_DOMAINS,
  SHARING_MODES,
  type CrossOrgPermission,
} from "@shared/schema";
import { canAdminTenant, canAdminOrg } from "@shared/permissions";
import { requireAdmin, requireSuperAdmin } from "../auth";
import {
  tenantScopeMiddleware,
  invalidateFrontOrgCache,
  brandBelongsToTenant,
} from "../middleware/tenant-scope";
import { logAudit } from "../audit";
import { logger } from "../logger";
import { getHefnerTenantId } from "../services/multi-tenant-bootstrap";
import { recordCrossOrgAccessForRequest } from "../services/cross-org-access-log";
import type { TenantContext } from "../middleware/tenant-scope";

// ---------------------------------------------------------------------------
// Felles autorisasjons-helpers (Task #2294 sikkerhets-hardning).
// ---------------------------------------------------------------------------

/** Gir true bare for super-admin eller når targetTenantId == ctx.tenantId. */
function tenantInScope(ctx: TenantContext | undefined, targetTenantId: string): boolean {
  if (!ctx) return false;
  if (ctx.roles.includes("platform_super_admin")) return true;
  return ctx.tenantId === targetTenantId;
}

/** True om brukeren har en aktiv grant som matcher BÅDE permission OG dekker
 *  target-org via scope_org_ids ([] = alle orgs i tenant). */
function hasGrantForOrg(ctx: TenantContext, targetOrgId: string, permission: CrossOrgPermission): boolean {
  return ctx.crossOrgGrants.some((g) =>
    g.permission === permission &&
    (g.scopeOrgIds.length === 0 || g.scopeOrgIds.includes(targetOrgId))
  );
}

/** Slår opp orgens tenantId og krever at brukeren har scope mot den.
 *  `permission`: hvilken cross-org-permission grant-en MÅ ha for å gi tilgang
 *  når orgen er en annen enn brukerens egen. Pass `null` for å si "kun
 *  implisitt cross-org godtas" (f.eks. setActiveOrg / scope-switch). */
async function assertOrgInScope(
  ctx: TenantContext | undefined,
  orgId: string,
  permission: CrossOrgPermission | null,
): Promise<{ ok: true; tenantId: string; isCrossOrg: boolean } | { ok: false; status: number; error: string }> {
  if (!ctx) return { ok: false, status: 403, error: "Mangler tenant-kontekst" };
  const [row] = await db.select({ tenantId: organizations.tenantId }).from(organizations).where(eq(organizations.id, orgId)).limit(1);
  if (!row) return { ok: false, status: 404, error: "Selskap ikke funnet" };
  if (!tenantInScope(ctx, row.tenantId)) return { ok: false, status: 403, error: "Selskap i annen tenant" };
  const isCrossOrg = ctx.organizationId != null && ctx.organizationId !== orgId;
  if (isCrossOrg && !ctx.roles.includes("platform_super_admin") && !ctx.hasImplicitCrossOrg) {
    if (permission == null || !hasGrantForOrg(ctx, orgId, permission)) {
      return { ok: false, status: 403, error: "Mangler cross-org-tilgang for dette selskapet" };
    }
  }
  return { ok: true, tenantId: row.tenantId, isCrossOrg };
}

/** Slår opp frontens org og krever scope mot org. */
export async function assertFrontInScope(
  ctx: TenantContext | undefined,
  frontId: string,
  permission: CrossOrgPermission | null,
): Promise<{ ok: true; tenantId: string; organizationId: string | null; isCrossOrg: boolean } | { ok: false; status: number; error: string }> {
  if (!ctx) return { ok: false, status: 403, error: "Mangler tenant-kontekst" };
  const [row] = await db
    .select({ orgId: fronts.organizationId, primaryBrandId: fronts.primaryBrandId })
    .from(fronts).where(eq(fronts.id, frontId)).limit(1);
  if (!row) return { ok: false, status: 404, error: "Front ikke funnet" };
  if (row.orgId) {
    const orgCheck = await assertOrgInScope(ctx, row.orgId, permission);
    if (!orgCheck.ok) return orgCheck;
    return { ok: true, tenantId: orgCheck.tenantId, organizationId: row.orgId, isCrossOrg: orgCheck.isCrossOrg };
  }
  // Front uten org — kun super-admin kan røre den.
  if (!ctx.roles.includes("platform_super_admin")) {
    return { ok: false, status: 403, error: "Front mangler org — krever super-admin" };
  }
  return { ok: true, tenantId: ctx.tenantId, organizationId: null, isCrossOrg: false };
}

// ---------------------------------------------------------------------------
// GET /api/admin/me/tenant-context
// ---------------------------------------------------------------------------
async function meTenantContext(req: Request, res: Response) {
  if (!req.tenantContext) {
    return res.json({ tenantContext: null });
  }
  const { tenantId, organizationId, brandId, roles, hasImplicitCrossOrg, crossOrgPermissions } = req.tenantContext;
  // Hent navnene for UI-visning.
  const [tenantRow] = await db.select({ name: tenants.name, slug: tenants.slug }).from(tenants).where(eq(tenants.id, tenantId)).limit(1);
  const orgRow = organizationId
    ? (await db.select({ name: organizations.name, slug: organizations.slug }).from(organizations).where(eq(organizations.id, organizationId)).limit(1))[0]
    : null;
  const brandRow = brandId
    ? (await db.select({ name: brands.name, slug: brands.slug }).from(brands).where(eq(brands.id, brandId)).limit(1))[0]
    : null;
  res.json({
    tenantContext: {
      tenant: tenantRow ? { id: tenantId, name: tenantRow.name, slug: tenantRow.slug } : null,
      organization: orgRow ? { id: organizationId, name: orgRow.name, slug: orgRow.slug } : null,
      brand: brandRow ? { id: brandId, name: brandRow.name, slug: brandRow.slug } : null,
      roles,
      hasImplicitCrossOrg,
      crossOrgPermissions,
    },
  });
}

// ---------------------------------------------------------------------------
// GET /api/admin/me/orgs
// ---------------------------------------------------------------------------
async function listMyOrgs(req: Request, res: Response) {
  try {
    const ctx = req.tenantContext;
    if (!ctx) return res.json({ orgs: [] });
    // Tenant-owners + platform-admins ser alle orgs i tenant. Andre ser bare
    // sin egen aktive org (multi-org-tilhørighet via egne tabeller kommer senere).
    if (canAdminTenant(ctx.roles)) {
      const all = await db
        .select({ id: organizations.id, slug: organizations.slug, name: organizations.name, isActive: organizations.isActive })
        .from(organizations)
        .where(eq(organizations.tenantId, ctx.tenantId))
        .orderBy(organizations.name);
      return res.json({ orgs: all, activeOrgId: ctx.organizationId });
    }
    if (!ctx.organizationId) return res.json({ orgs: [], activeOrgId: null });
    const own = await db
      .select({ id: organizations.id, slug: organizations.slug, name: organizations.name, isActive: organizations.isActive })
      .from(organizations)
      .where(eq(organizations.id, ctx.organizationId))
      .limit(1);
    res.json({ orgs: own, activeOrgId: ctx.organizationId });
  } catch (err) {
    logger.error("AdminMultiTenant", "listMyOrgs failed", { error: String(err) });
    res.status(500).json({ error: "Kunne ikke hente selskaper" });
  }
}

// ---------------------------------------------------------------------------
// GET /api/admin/me/brands
// ---------------------------------------------------------------------------
async function listMyBrands(req: Request, res: Response) {
  try {
    const ctx = req.tenantContext;
    if (!ctx?.organizationId) return res.json({ brands: [], activeBrandId: null });
    const list = await db
      .select({ id: brands.id, slug: brands.slug, name: brands.name, organizationId: brands.organizationId, isActive: brands.isActive })
      .from(brands)
      .where(eq(brands.organizationId, ctx.organizationId))
      .orderBy(brands.name);
    res.json({ brands: list, activeBrandId: ctx.brandId });
  } catch (err) {
    logger.error("AdminMultiTenant", "listMyBrands failed", { error: String(err) });
    res.status(500).json({ error: "Kunne ikke hente brands" });
  }
}

// ---------------------------------------------------------------------------
// POST /api/admin/me/active-org
// ---------------------------------------------------------------------------
const setActiveOrgSchema = z.object({ organizationId: z.string().min(1) });
async function setActiveOrg(req: Request, res: Response) {
  try {
    const parsed = setActiveOrgSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.errors[0]?.message });
    const ctx = req.tenantContext;
    if (!ctx) return res.status(403).json({ error: "Mangler tenant-kontekst" });
    // Bruker må ha tilgang til target-org: enten egen org, super-admin,
    // implisitt cross-org (tenant_owner/org_admin), eller eksplisitt grant.
    // Scope-bytte krever implisitt cross-org (super-admin/tenant_owner/
    // org_admin) — eksplisitte lese-grants flytter ikke aktiv org-kontekst.
    const check = await assertOrgInScope(ctx, parsed.data.organizationId, null);
    if (!check.ok) return res.status(check.status).json({ error: check.error });
    req.session.activeOrgId = parsed.data.organizationId;
    // Bytte av org nullstiller brand-filter (gammelt brand kan tilhøre annen org).
    req.session.activeBrandId = null;
    await new Promise<void>((resolve, reject) => req.session.save((e) => (e ? reject(e) : resolve())));
    logAudit(req, "update", "session_active_org", parsed.data.organizationId, {});
    res.json({ ok: true, organizationId: parsed.data.organizationId });
  } catch (err) {
    logger.error("AdminMultiTenant", "setActiveOrg failed", { error: String(err) });
    res.status(500).json({ error: "Kunne ikke bytte selskap" });
  }
}

// ---------------------------------------------------------------------------
// POST /api/admin/me/active-brand
// ---------------------------------------------------------------------------
const setActiveBrandSchema = z.object({ brandId: z.string().nullable() });
async function setActiveBrand(req: Request, res: Response) {
  try {
    const parsed = setActiveBrandSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.errors[0]?.message });
    const ctx = req.tenantContext;
    if (!ctx) return res.status(403).json({ error: "Mangler tenant-kontekst" });
    if (parsed.data.brandId) {
      // Brand må tilhøre en org brukeren har scope mot. Ved cross-org velg
      // bytter vi atomisk activeOrgId til brandets org så context forblir
      // koherent (ingen "brand fra annen org enn aktiv org"-leakage).
      const [brandRow] = await db.select({ organizationId: brands.organizationId }).from(brands).where(eq(brands.id, parsed.data.brandId)).limit(1);
      if (!brandRow) return res.status(404).json({ error: "Brand ikke funnet" });
      const orgCheck = await assertOrgInScope(ctx, brandRow.organizationId, null);
      if (!orgCheck.ok) return res.status(orgCheck.status).json({ error: "Brand tilhører ikke en org du har tilgang til" });
      if (ctx.organizationId !== brandRow.organizationId) {
        req.session.activeOrgId = brandRow.organizationId;
      }
    }
    req.session.activeBrandId = parsed.data.brandId;
    await new Promise<void>((resolve, reject) => req.session.save((e) => (e ? reject(e) : resolve())));
    logAudit(req, "update", "session_active_brand", parsed.data.brandId ?? "null", {});
    res.json({ ok: true, brandId: parsed.data.brandId });
  } catch (err) {
    logger.error("AdminMultiTenant", "setActiveBrand failed", { error: String(err) });
    res.status(500).json({ error: "Kunne ikke bytte brand" });
  }
}

// ---------------------------------------------------------------------------
// GET /api/admin/tenants — superadmin
// ---------------------------------------------------------------------------
async function listTenants(_req: Request, res: Response) {
  const all = await db.select().from(tenants).orderBy(tenants.name);
  res.json({ tenants: all });
}

async function listOrgsInTenant(req: Request, res: Response) {
  const ctx = req.tenantContext;
  if (!tenantInScope(ctx, req.params.id)) return res.status(403).json({ error: "Tenant ikke i scope" });
  const orgs = await db.select().from(organizations).where(eq(organizations.tenantId, req.params.id)).orderBy(organizations.name);
  res.json({ orgs });
}

async function listBrandsInOrg(req: Request, res: Response) {
  const ctx = req.tenantContext;
  const check = await assertOrgInScope(ctx, req.params.id, "cross_org_view:products");
  if (!check.ok) return res.status(check.status).json({ error: check.error });
  const list = await db.select().from(brands).where(eq(brands.organizationId, req.params.id)).orderBy(brands.name);
  if (check.isCrossOrg && ctx) {
    recordCrossOrgAccessForRequest(req, {
      targetOrgId: req.params.id,
      resourceType: "brands",
      via: ctx.hasImplicitCrossOrg ? "via_role" : "via_grant",
    });
  }
  res.json({ brands: list });
}

const createBrandSchema = z.object({
  slug: z.string().min(1).max(64).regex(/^[a-z0-9-]+$/, "Slug må være lower-case bokstaver/siffer/bindestrek"),
  name: z.string().min(1).max(120),
  logoUrl: z.string().url().nullable().optional(),
});
async function createBrand(req: Request, res: Response) {
  try {
    const parsed = createBrandSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.errors[0]?.message });
    const ctx = req.tenantContext;
    if (!ctx || !canAdminOrg(ctx.roles)) return res.status(403).json({ error: "Krever org-admin-tilgang" });
    // Skriv-operasjon: krever implisitt cross-org (ingen lese-grant skal
    // tillate brand-create i annen org).
    const orgCheck = await assertOrgInScope(ctx, req.params.id, null);
    if (!orgCheck.ok) return res.status(orgCheck.status).json({ error: orgCheck.error });
    const [row] = await db.insert(brands).values({
      organizationId: req.params.id,
      slug: parsed.data.slug,
      name: parsed.data.name,
      logoUrl: parsed.data.logoUrl ?? null,
      isActive: true,
    }).returning();
    logAudit(req, "create", "brand", row.id, { slug: row.slug });
    res.json({ brand: row });
  } catch (err) {
    if (String(err).includes("brands_org_slug_uq")) {
      return res.status(409).json({ error: "Brand-slug finnes allerede i selskapet" });
    }
    logger.error("AdminMultiTenant", "createBrand failed", { error: String(err) });
    res.status(500).json({ error: "Kunne ikke opprette brand" });
  }
}

// ---------------------------------------------------------------------------
// front-brand-assortment
// ---------------------------------------------------------------------------
async function getFrontAssortment(req: Request, res: Response) {
  const ctx = req.tenantContext;
  const fcheck = await assertFrontInScope(ctx, req.params.id, "cross_org_view:products");
  if (!fcheck.ok) return res.status(fcheck.status).json({ error: fcheck.error });
  if (fcheck.isCrossOrg && ctx && fcheck.organizationId) {
    recordCrossOrgAccessForRequest(req, {
      targetOrgId: fcheck.organizationId,
      resourceType: "front_brand_assortment",
      resourceId: req.params.id,
      via: ctx.hasImplicitCrossOrg ? "via_role" : "via_grant",
    });
  }
  const list = await db
    .select({
      id: frontBrandAssortment.id,
      brandId: frontBrandAssortment.brandId,
      brandName: brands.name,
      brandSlug: brands.slug,
      status: frontBrandAssortment.status,
      includedCategories: frontBrandAssortment.includedCategories,
      excludedProductIds: frontBrandAssortment.excludedProductIds,
    })
    .from(frontBrandAssortment)
    .innerJoin(brands, eq(brands.id, frontBrandAssortment.brandId))
    .where(eq(frontBrandAssortment.frontId, req.params.id));
  const [front] = await db
    .select({ id: fronts.id, primaryBrandId: fronts.primaryBrandId, organizationId: fronts.organizationId })
    .from(fronts).where(eq(fronts.id, req.params.id)).limit(1);
  res.json({ front, assortment: list });
}

const putAssortmentSchema = z.object({
  brands: z.array(z.object({
    brandId: z.string().min(1),
    status: z.enum(["active", "paused"]).default("active"),
    includedCategories: z.array(z.string()).optional(),
    excludedProductIds: z.array(z.string()).optional(),
  })),
});
async function putFrontAssortment(req: Request, res: Response) {
  try {
    const parsed = putAssortmentSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.errors[0]?.message });
    const ctx = req.tenantContext;
    if (!ctx || !canAdminOrg(ctx.roles)) return res.status(403).json({ error: "Krever org-admin-tilgang" });
    const frontId = req.params.id;
    const fcheck = await assertFrontInScope(ctx, frontId, null);
    if (!fcheck.ok) return res.status(fcheck.status).json({ error: fcheck.error });
    // Valider at alle brands tilhører tenant.
    for (const b of parsed.data.brands) {
      const ok = await brandBelongsToTenant(b.brandId, ctx.tenantId);
      if (!ok) return res.status(403).json({ error: `Brand ${b.brandId} tilhører ikke din tenant` });
    }
    await db.transaction(async (tx) => {
      await tx.delete(frontBrandAssortment).where(eq(frontBrandAssortment.frontId, frontId));
      if (parsed.data.brands.length > 0) {
        await tx.insert(frontBrandAssortment).values(parsed.data.brands.map((b) => ({
          frontId,
          brandId: b.brandId,
          status: b.status,
          includedCategories: b.includedCategories ?? [],
          excludedProductIds: b.excludedProductIds ?? [],
        })));
      }
    });
    logAudit(req, "update", "front_brand_assortment", frontId, { count: parsed.data.brands.length });
    res.json({ ok: true });
  } catch (err) {
    logger.error("AdminMultiTenant", "putFrontAssortment failed", { error: String(err) });
    res.status(500).json({ error: "Kunne ikke oppdatere sortiment" });
  }
}

const setPrimaryBrandSchema = z.object({ primaryBrandId: z.string().nullable() });
async function setFrontPrimaryBrand(req: Request, res: Response) {
  try {
    const parsed = setPrimaryBrandSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.errors[0]?.message });
    const ctx = req.tenantContext;
    if (!ctx || !canAdminOrg(ctx.roles)) return res.status(403).json({ error: "Krever org-admin-tilgang" });
    const fcheck = await assertFrontInScope(ctx, req.params.id, null);
    if (!fcheck.ok) return res.status(fcheck.status).json({ error: fcheck.error });
    if (parsed.data.primaryBrandId) {
      const ok = await brandBelongsToTenant(parsed.data.primaryBrandId, ctx.tenantId);
      if (!ok) return res.status(403).json({ error: "Brand tilhører ikke din tenant" });
    }
    await db.update(fronts).set({ primaryBrandId: parsed.data.primaryBrandId }).where(eq(fronts.id, req.params.id));
    invalidateFrontOrgCache(req.params.id);
    logAudit(req, "update", "front_primary_brand", req.params.id, { primaryBrandId: parsed.data.primaryBrandId });
    res.json({ ok: true });
  } catch (err) {
    logger.error("AdminMultiTenant", "setFrontPrimaryBrand failed", { error: String(err) });
    res.status(500).json({ error: "Kunne ikke sette primær-brand" });
  }
}

// ---------------------------------------------------------------------------
// sharing-policy
// ---------------------------------------------------------------------------
async function getSharingPolicy(req: Request, res: Response) {
  if (!tenantInScope(req.tenantContext, req.params.id)) return res.status(403).json({ error: "Tenant ikke i scope" });
  const list = await db.select().from(tenantDataSharingPolicy).where(eq(tenantDataSharingPolicy.tenantId, req.params.id));
  res.json({ policies: list });
}

const putPolicySchema = z.object({
  policies: z.array(z.object({
    sharingDomain: z.enum(SHARING_DOMAINS),
    sharingMode: z.enum(SHARING_MODES),
    scopeOrgIds: z.array(z.string()).optional(),
    requiresConsent: z.boolean().optional(),
    notes: z.string().nullable().optional(),
  })),
});
async function putSharingPolicy(req: Request, res: Response) {
  try {
    const parsed = putPolicySchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.errors[0]?.message });
    const ctx = req.tenantContext;
    if (!ctx || !canAdminTenant(ctx.roles)) return res.status(403).json({ error: "Krever tenant-eier-tilgang" });
    const tenantId = req.params.id;
    if (tenantId !== ctx.tenantId && !ctx.roles.includes("platform_super_admin")) {
      return res.status(403).json({ error: "Tenant matcher ikke" });
    }
    for (const p of parsed.data.policies) {
      // customers + fraud_signals er always-shared og kan ikke endres.
      if ((p.sharingDomain === "customers" || p.sharingDomain === "fraud_signals") && p.sharingMode !== "always-shared") {
        return res.status(400).json({ error: `${p.sharingDomain} er låst til always-shared` });
      }
      await db.execute(sql`
        INSERT INTO tenant_data_sharing_policy (tenant_id, sharing_domain, sharing_mode, scope_org_ids, requires_consent, notes, updated_by)
        VALUES (${tenantId}, ${p.sharingDomain}, ${p.sharingMode}, ${p.scopeOrgIds ?? []}, ${p.requiresConsent ?? false}, ${p.notes ?? null}, ${ctx.userId})
        ON CONFLICT (tenant_id, sharing_domain) DO UPDATE
          SET sharing_mode = EXCLUDED.sharing_mode,
              scope_org_ids = EXCLUDED.scope_org_ids,
              requires_consent = EXCLUDED.requires_consent,
              notes = EXCLUDED.notes,
              updated_by = EXCLUDED.updated_by,
              updated_at = NOW()
      `);
    }
    logAudit(req, "update", "tenant_data_sharing_policy", tenantId, { count: parsed.data.policies.length });
    res.json({ ok: true });
  } catch (err) {
    logger.error("AdminMultiTenant", "putSharingPolicy failed", { error: String(err) });
    res.status(500).json({ error: "Kunne ikke lagre policy" });
  }
}

// ---------------------------------------------------------------------------
// cross-org-grants
// ---------------------------------------------------------------------------
async function listGrants(req: Request, res: Response) {
  const ctx = req.tenantContext;
  if (!ctx || !canAdminTenant(ctx.roles)) return res.status(403).json({ error: "Krever tenant-eier-tilgang" });
  if (!tenantInScope(ctx, req.params.id)) return res.status(403).json({ error: "Tenant ikke i scope" });
  const list = await db.select().from(userCrossOrgGrants).where(and(eq(userCrossOrgGrants.tenantId, req.params.id), isNull(userCrossOrgGrants.revokedAt)));
  res.json({ grants: list });
}

const createGrantSchema = z.object({
  userId: z.string().min(1),
  permission: z.enum(CROSS_ORG_PERMISSIONS),
  scopeOrgIds: z.array(z.string()).optional(),
  expiresAt: z.string().datetime().nullable().optional(),
  notes: z.string().nullable().optional(),
});
async function createGrant(req: Request, res: Response) {
  try {
    const parsed = createGrantSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.errors[0]?.message });
    const ctx = req.tenantContext;
    if (!ctx || !canAdminTenant(ctx.roles)) return res.status(403).json({ error: "Krever tenant-eier-tilgang" });
    if (!tenantInScope(ctx, req.params.id)) return res.status(403).json({ error: "Tenant ikke i scope" });
    const [row] = await db.insert(userCrossOrgGrants).values({
      tenantId: req.params.id,
      userId: parsed.data.userId,
      permission: parsed.data.permission as CrossOrgPermission,
      scopeOrgIds: parsed.data.scopeOrgIds ?? [],
      grantedBy: ctx.userId,
      expiresAt: parsed.data.expiresAt ? new Date(parsed.data.expiresAt) : null,
      notes: parsed.data.notes ?? null,
    }).returning();
    logAudit(req, "create", "user_cross_org_grant", row.id, { userId: row.userId, permission: row.permission });
    res.json({ grant: row });
  } catch (err) {
    if (String(err).includes("user_cross_org_grants_uq")) {
      return res.status(409).json({ error: "Grant finnes allerede" });
    }
    logger.error("AdminMultiTenant", "createGrant failed", { error: String(err) });
    res.status(500).json({ error: "Kunne ikke opprette grant" });
  }
}

async function revokeGrant(req: Request, res: Response) {
  try {
    const ctx = req.tenantContext;
    if (!ctx || !canAdminTenant(ctx.roles)) return res.status(403).json({ error: "Krever tenant-eier-tilgang" });
    if (!tenantInScope(ctx, req.params.id)) return res.status(403).json({ error: "Tenant ikke i scope" });
    await db.update(userCrossOrgGrants)
      .set({ revokedAt: new Date(), revokedBy: ctx.userId })
      .where(and(eq(userCrossOrgGrants.tenantId, req.params.id), eq(userCrossOrgGrants.id, req.params.grantId)));
    logAudit(req, "delete", "user_cross_org_grant", req.params.grantId, {});
    res.json({ ok: true });
  } catch (err) {
    logger.error("AdminMultiTenant", "revokeGrant failed", { error: String(err) });
    res.status(500).json({ error: "Kunne ikke tilbakekalle grant" });
  }
}

async function listCrossOrgLog(req: Request, res: Response) {
  const ctx = req.tenantContext;
  if (!ctx || !canAdminTenant(ctx.roles)) return res.status(403).json({ error: "Krever tenant-eier-tilgang" });
  if (!tenantInScope(ctx, req.params.id)) return res.status(403).json({ error: "Tenant ikke i scope" });
  const limit = Math.min(Math.max(parseInt(String(req.query.limit ?? "100"), 10) || 100, 1), 500);
  const rows = await db.select().from(crossOrgAccessLog)
    .where(eq(crossOrgAccessLog.tenantId, req.params.id))
    .orderBy(desc(crossOrgAccessLog.createdAt))
    .limit(limit);
  res.json({ events: rows, total: rows.length });
}

// ---------------------------------------------------------------------------
// Bootstrap-status (super-admin diagnostikk).
// ---------------------------------------------------------------------------
async function bootstrapStatus(_req: Request, res: Response) {
  const tenantId = await getHefnerTenantId();
  const tenantsCount = (await db.select({ c: sql<number>`count(*)::int` }).from(tenants))[0]?.c ?? 0;
  const orgsCount = (await db.select({ c: sql<number>`count(*)::int` }).from(organizations))[0]?.c ?? 0;
  const brandsCount = (await db.select({ c: sql<number>`count(*)::int` }).from(brands))[0]?.c ?? 0;
  res.json({ hefnerTenantId: tenantId, tenants: tenantsCount, orgs: orgsCount, brands: brandsCount });
}

// ---------------------------------------------------------------------------
// Routes-registrering. Mountes ETTER tenantScopeMiddleware på /api/admin/*.
// ---------------------------------------------------------------------------
export function registerAdminMultiTenantRoutes(app: Express) {
  // Sørger for at /api/admin/* har tenantContext attached (idempotent).
  app.use("/api/admin", tenantScopeMiddleware);

  app.get("/api/admin/me/tenant-context", requireAdmin, meTenantContext);
  app.get("/api/admin/me/orgs", requireAdmin, listMyOrgs);
  app.get("/api/admin/me/brands", requireAdmin, listMyBrands);
  app.post("/api/admin/me/active-org", requireAdmin, setActiveOrg);
  app.post("/api/admin/me/active-brand", requireAdmin, setActiveBrand);

  app.get("/api/admin/tenants", requireSuperAdmin, listTenants);
  app.get("/api/admin/tenants/:id/orgs", requireAdmin, listOrgsInTenant);
  app.get("/api/admin/orgs/:id/brands", requireAdmin, listBrandsInOrg);
  app.post("/api/admin/orgs/:id/brands", requireAdmin, createBrand);

  app.get("/api/admin/fronts/:id/assortment", requireAdmin, getFrontAssortment);
  app.put("/api/admin/fronts/:id/assortment", requireAdmin, putFrontAssortment);
  app.patch("/api/admin/fronts/:id/primary-brand", requireAdmin, setFrontPrimaryBrand);

  app.get("/api/admin/tenants/:id/sharing-policy", requireAdmin, getSharingPolicy);
  app.put("/api/admin/tenants/:id/sharing-policy", requireAdmin, putSharingPolicy);

  app.get("/api/admin/tenants/:id/cross-org-grants", requireAdmin, listGrants);
  app.post("/api/admin/tenants/:id/cross-org-grants", requireAdmin, createGrant);
  app.delete("/api/admin/tenants/:id/cross-org-grants/:grantId", requireAdmin, revokeGrant);
  app.get("/api/admin/tenants/:id/cross-org-log", requireAdmin, listCrossOrgLog);

  app.get("/api/admin/multi-tenant/bootstrap-status", requireSuperAdmin, bootstrapStatus);
}
