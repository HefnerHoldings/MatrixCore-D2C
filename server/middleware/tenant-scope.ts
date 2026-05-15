// Task #2294 — Multi-tenant scope middleware.
//
// Resolverer brukerens tenant/organization/brand-kontekst og legger den på
// `req.tenantContext`. Brukes av routes som skal scope queries pr. selskap
// eller filtrere bort cross-org data brukeren ikke har lov til å se.
//
// Middleware krasjer ALDRI requesten — hvis tenant ikke kan resolves, lar
// den `req.tenantContext = null` og lar route-en ta beslutningen. Dette
// matcher hvordan front-middleware fungerer i dag.
//
// NB: Faktisk håndhevelse skjer i route-laget (eller fremtidig RLS).
// Middleware er en attach-context-shim — den enforcer ikke isolasjon
// alene.
import type { Request, Response, NextFunction } from "express";
import { sql } from "drizzle-orm";
import { db } from "../db";
import {
  organizations,
  brands,
  userCrossOrgGrants,
  type CrossOrgPermission,
} from "@shared/schema";
import {
  hasImplicitCrossOrgAccess,
  type TenantRole,
} from "@shared/permissions";
import { logger } from "../logger";

export interface TenantContext {
  userId: string;
  tenantId: string;
  // Aktiv organization scoped i sesjonen (fra session.activeOrgId, eller
  // utledet via aktiv front).
  organizationId: string | null;
  // Aktiv brand-filter (valgfri — kun satt om brukeren har trykket på en
  // brand-pin). Når NULL får brukeren alle brands org-en eier.
  brandId: string | null;
  // Tenant-roller brukeren har i denne tenant-en.
  roles: TenantRole[];
  // Cross-org-grants brukeren har eksplisitt fått (utenfor implisitt-rolle).
  // Bare permission-listen — for full scope-sjekk, bruk crossOrgGrants.
  crossOrgPermissions: CrossOrgPermission[];
  // Råe grants med scope_org_ids ([] = alle orgs i tenant).
  crossOrgGrants: { permission: CrossOrgPermission; scopeOrgIds: string[] }[];
  // Convenience: kan denne brukeren se data fra hvilken som helst org i
  // tenant-en (uten ekstra grant)?
  hasImplicitCrossOrg: boolean;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      tenantContext?: TenantContext | null;
    }
  }
}

declare module "express-session" {
  interface SessionData {
    activeOrgId?: string | null;
    activeBrandId?: string | null;
  }
}

// Cache (process-local, kort TTL) for å unngå å treffe DB pr. request når
// front/org-mapping er stabilt. 60 s er nok — admin-bytter er sjeldne.
const FRONT_ORG_CACHE_TTL_MS = 60_000;
const frontOrgCache = new Map<string, { orgId: string | null; brandId: string | null; expiresAt: number }>();

async function resolveOrgFromFront(frontId: string): Promise<{ orgId: string | null; brandId: string | null }> {
  const cached = frontOrgCache.get(frontId);
  if (cached && cached.expiresAt > Date.now()) {
    return { orgId: cached.orgId, brandId: cached.brandId };
  }
  const rows = await db.execute(sql`
    SELECT organization_id, primary_brand_id
    FROM fronts
    WHERE id = ${frontId}
    LIMIT 1
  `);
  const data = (rows as unknown as { rows?: Array<{ organization_id: string | null; primary_brand_id: string | null }> }).rows ?? [];
  const row = data[0] ?? null;
  const result = {
    orgId: row?.organization_id ?? null,
    brandId: row?.primary_brand_id ?? null,
  };
  frontOrgCache.set(frontId, { ...result, expiresAt: Date.now() + FRONT_ORG_CACHE_TTL_MS });
  return result;
}

export function invalidateFrontOrgCache(frontId?: string): void {
  if (frontId) frontOrgCache.delete(frontId);
  else frontOrgCache.clear();
}

async function resolveTenantForOrg(orgId: string): Promise<string | null> {
  const rows = await db
    .select({ tenantId: organizations.tenantId })
    .from(organizations)
    .where(sql`${organizations.id} = ${orgId}`)
    .limit(1);
  return rows[0]?.tenantId ?? null;
}

async function resolveTenantContextForUser(req: Request): Promise<TenantContext | null> {
  const userId = req.session?.userId;
  if (!userId) return null;

  // Prøv aktiv org først (eksplisitt valg fra picker).
  let organizationId: string | null = req.session?.activeOrgId ?? null;
  let brandId: string | null = req.session?.activeBrandId ?? null;

  // Fallback: utled fra aktiv front.
  if (!organizationId && req.session?.frontId) {
    const fromFront = await resolveOrgFromFront(req.session.frontId);
    organizationId = fromFront.orgId;
    if (!brandId) brandId = fromFront.brandId;
  }

  if (!organizationId) return null;

  const tenantId = await resolveTenantForOrg(organizationId);
  if (!tenantId) return null;

  // Tenant-roller utledes fra system-rolle for nå (vil bli erstattet av
  // egen `user_tenant_roles`-tabell i en seinere task). Mapping:
  //   superadmin → platform_super_admin
  //   admin      → tenant_owner (legacy: én aktiv tenant per instans)
  //   editor     → operator
  //   marketer   → operator
  //   viewer     → read_only
  const sessionRole = req.session?.role ?? "viewer";
  const roles: TenantRole[] = [];
  if (sessionRole === "superadmin") roles.push("platform_super_admin");
  else if (sessionRole === "admin") roles.push("tenant_owner");
  else if (sessionRole === "editor" || sessionRole === "marketer") roles.push("operator");
  else roles.push("read_only");

  // Eksplisitte cross-org-grants.
  const grants = await db
    .select({ permission: userCrossOrgGrants.permission, scopeOrgIds: userCrossOrgGrants.scopeOrgIds })
    .from(userCrossOrgGrants)
    .where(sql`${userCrossOrgGrants.tenantId} = ${tenantId}
      AND ${userCrossOrgGrants.userId} = ${userId}
      AND ${userCrossOrgGrants.revokedAt} IS NULL
      AND (${userCrossOrgGrants.expiresAt} IS NULL OR ${userCrossOrgGrants.expiresAt} > NOW())`);

  const crossOrgGrants = grants.map((g) => ({
    permission: g.permission as CrossOrgPermission,
    scopeOrgIds: (g.scopeOrgIds as string[] | null) ?? [],
  }));

  return {
    userId,
    tenantId,
    organizationId,
    brandId,
    roles,
    crossOrgPermissions: crossOrgGrants.map((g) => g.permission),
    crossOrgGrants,
    hasImplicitCrossOrg: hasImplicitCrossOrgAccess(roles),
  };
}

// Express-middleware. Idempotent — om kontext allerede er satt (av en
// tidligere middleware eller test), gjør den ingenting.
export async function tenantScopeMiddleware(req: Request, _res: Response, next: NextFunction): Promise<void> {
  if (req.tenantContext !== undefined) return next();
  try {
    req.tenantContext = await resolveTenantContextForUser(req);
  } catch (err) {
    logger.warn("TenantScope", "resolve failed", { error: String(err) });
    req.tenantContext = null;
  }
  next();
}

// Helper for routes som krever tenant-kontekst.
export function requireTenantContext(req: Request): TenantContext | null {
  return req.tenantContext ?? null;
}

// Sjekker om brukeren har lov til å se data fra `targetOrgId` i sin tenant.
//   - Samme org som aktivt scope: alltid lov.
//   - Annen org i samme tenant: krever rolle eller eksplisitt grant.
//   - Org i annen tenant: aldri lov (med mindre platform_super_admin).
export interface CrossOrgCheckResult {
  allowed: boolean;
  reason: "same_org" | "implicit_role" | "explicit_grant" | "platform_admin" | "denied";
  via: "via_role" | "via_grant" | "self";
}

export async function checkCrossOrgAccess(
  ctx: TenantContext,
  targetOrgId: string,
  permission: CrossOrgPermission,
): Promise<CrossOrgCheckResult> {
  if (ctx.organizationId && targetOrgId === ctx.organizationId) {
    return { allowed: true, reason: "same_org", via: "self" };
  }
  if (ctx.roles.includes("platform_super_admin")) {
    return { allowed: true, reason: "platform_admin", via: "via_role" };
  }
  // For samme tenant — sjekk implicit eller explicit.
  const targetTenant = await resolveTenantForOrg(targetOrgId);
  if (targetTenant !== ctx.tenantId) {
    return { allowed: false, reason: "denied", via: "via_role" };
  }
  if (ctx.hasImplicitCrossOrg) {
    return { allowed: true, reason: "implicit_role", via: "via_role" };
  }
  // Krever en aktiv grant som matcher BÅDE permission OG scope (scopeOrgIds=[]
  // betyr "alle orgs i tenant-en").
  const matching = ctx.crossOrgGrants.find((g) =>
    g.permission === permission &&
    (g.scopeOrgIds.length === 0 || g.scopeOrgIds.includes(targetOrgId))
  );
  if (matching) {
    return { allowed: true, reason: "explicit_grant", via: "via_grant" };
  }
  return { allowed: false, reason: "denied", via: "via_role" };
}

// Helper for å validere at en brand-id tilhører tenant-en (anti-tenant-bleed).
export async function brandBelongsToTenant(brandId: string, tenantId: string): Promise<boolean> {
  const rows = await db
    .select({ tenantId: organizations.tenantId })
    .from(brands)
    .innerJoin(organizations, sql`${brands.organizationId} = ${organizations.id}`)
    .where(sql`${brands.id} = ${brandId}`)
    .limit(1);
  return rows[0]?.tenantId === tenantId;
}
