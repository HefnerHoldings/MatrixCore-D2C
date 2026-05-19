// Task #2389 — Admin SSO-konfigurasjon. Erstatter mock-data i SsoKonfig.tsx.
//
// Endepunkter (alle scopet til caller's tenant via `req.tenantContext`):
//   GET    /api/admin/sso/configs                — list konfig-er for tenant
//   GET    /api/admin/sso/configs/:id            — hent én konfig
//   POST   /api/admin/sso/configs                — opprett konfig
//   PATCH  /api/admin/sso/configs/:id            — oppdater konfig
//   DELETE /api/admin/sso/configs/:id            — slett konfig
//   POST   /api/admin/sso/configs/:id/test       — markér konfig som testet
//
// Multi-tenant access control:
//   - Tenant-grensa er hard: ALLE queries inkluderer
//     `sso_idp_configs.tenant_id = ctx.tenantId`. En bruker i tenant A kan
//     aldri se eller endre en konfig i tenant B, heller ikke
//     `tenant_owner` med implicit cross-org (som kun gjelder cross-org
//     INNAD i samme tenant).
//   - I tenant-en: vanlig admin er låst til sin `organizationId`. Bruker
//     med implicit cross-org eller en eksplisitt cross-org-grant for
//     `manage_sso` (eller `read_sso` for GET) kan se andre orgs i samme
//     tenant. `platform_super_admin` kan i tillegg krysse tenant-grensa
//     ved å oppgi `organizationId` eksplisitt på POST.
//   - Uten gyldig context: 403.
import type { Express, Request, Response } from "express";
import { z } from "zod";
import { db } from "../db";
import { ssoIdpConfigs } from "@shared/schema";
import { eq, and, desc, inArray, sql } from "drizzle-orm";
import { requireAdmin } from "../auth";
import { logAudit } from "../audit";
import { logger } from "../logger";
import { tenantScopeMiddleware, type TenantContext } from "../middleware/tenant-scope";
import { organizations } from "@shared/schema/multi-tenant";
import { buildSpMetadataXml, getOrCreateSpKey } from "../services/sso-sp-keys";

const TAG = "AdminSso";

const ALLOWED_PROVIDERS = ["google", "microsoft", "okta", "saml-generic"] as const;

const attributeMappingSchema = z.record(z.string(), z.string()).default({});
const securitySettingsSchema = z
  .object({
    force2fa: z.boolean().optional(),
    maxSessionHours: z.number().int().min(1).max(168).optional(),
    ipAllowlist: z.array(z.string().min(1)).optional(),
    autoProvision: z.boolean().optional(),
  })
  .partial()
  .default({});

const createSchema = z.object({
  organizationId: z.string().min(1).nullable().optional(),
  provider: z.enum(ALLOWED_PROVIDERS),
  displayName: z.string().min(1).max(120),
  domain: z.string().min(1).max(253).toLowerCase(),
  ssoUrl: z.string().url().max(2048).nullable().optional(),
  certificatePem: z.string().max(16384).nullable().optional(),
  attributeMapping: attributeMappingSchema.optional(),
  securitySettings: securitySettingsSchema.optional(),
  isActive: z.boolean().optional(),
});

const updateSchema = createSchema.partial();

// Returnerer listen av org-id-er INNENFOR ctx.tenantId som caller har lov
// til å se SSO-konfig for. NULL = "alle orgs i tenant-en". Tenant-grensa
// håndheves uavhengig av denne listen — alle SQL-queries filtrerer
// alltid på tenantId.
function allowedOrgIdsInTenant(ctx: TenantContext): string[] | null {
  // Bare implicit cross-org (tenant_owner) og platform_super_admin gir
  // tilgang til SSO-konfig på tvers av orgs i tenant-en. Ingen av de
  // eksisterende `cross_org_view:*`-grantene impliserer rett til å se
  // eller endre SSO-secrets (least privilege) — disse er kun for data-
  // lesing i nabo-orgs, ikke administrasjon av identitets-leverandøren.
  if (ctx.hasImplicitCrossOrg || ctx.roles.includes("platform_super_admin")) return null;
  const orgs = new Set<string>();
  if (ctx.organizationId) orgs.add(ctx.organizationId);
  return Array.from(orgs);
}

// Bygger Drizzle-where for "innenfor caller's tenant + tillatte orgs".
function buildScopeFilter(ctx: TenantContext) {
  const tenantFilter = eq(ssoIdpConfigs.tenantId, ctx.tenantId);
  const allowed = allowedOrgIdsInTenant(ctx);
  if (allowed === null) return tenantFilter;
  if (allowed.length === 0) {
    // Tom whitelist — match ingenting (men hold tenant-filteret slik at
    // platform_super_admin via cross-tenant aldri kan trigges av tom liste).
    return and(tenantFilter, sql`false`)!;
  }
  return and(tenantFilter, inArray(ssoIdpConfigs.organizationId, allowed))!;
}

// Validerer at en target-org ligger i caller's tenant og at caller har
// tilgang til den. Returnerer den verifiserte orgId-en eller null/feil.
async function resolveTargetOrg(ctx: TenantContext, requested: string | null): Promise<
  { kind: "ok"; orgId: string | null } | { kind: "denied"; reason: string }
> {
  if (!requested) {
    // Ingen org oppgitt: bruk caller's aktive org.
    const orgId = ctx.organizationId;
    if (!orgId && !ctx.roles.includes("platform_super_admin")) {
      return { kind: "denied", reason: "Ingen aktiv organisasjon valgt" };
    }
    return { kind: "ok", orgId };
  }
  // Target-org må ligge i samme tenant (med mindre platform_super_admin).
  const [row] = await db
    .select({ tenantId: organizations.tenantId })
    .from(organizations)
    .where(eq(organizations.id, requested))
    .limit(1);
  if (!row) return { kind: "denied", reason: "Ukjent organisasjon" };
  if (row.tenantId !== ctx.tenantId && !ctx.roles.includes("platform_super_admin")) {
    return { kind: "denied", reason: "Organisasjonen tilhører en annen tenant" };
  }
  // Innenfor tenant: sjekk org-whitelist for ikke-superadmin.
  const allowed = allowedOrgIdsInTenant(ctx);
  if (allowed !== null && !allowed.includes(requested)) {
    return { kind: "denied", reason: "Ikke tilgang til denne organisasjonen" };
  }
  return { kind: "ok", orgId: requested };
}

// Henter konfig-rad og verifiserer både tenant-grense og org-tilgang.
async function loadConfigForCaller(req: Request): Promise<
  | { kind: "ok"; row: typeof ssoIdpConfigs.$inferSelect; ctx: TenantContext }
  | { kind: "no-context" }
  | { kind: "not-found" }
  | { kind: "forbidden" }
> {
  const ctx = req.tenantContext ?? null;
  if (!ctx) return { kind: "no-context" };
  const [row] = await db
    .select()
    .from(ssoIdpConfigs)
    .where(eq(ssoIdpConfigs.id, req.params.id))
    .limit(1);
  if (!row) return { kind: "not-found" };
  // Tenant-grense — hard regel.
  if (row.tenantId !== ctx.tenantId && !ctx.roles.includes("platform_super_admin")) {
    return { kind: "not-found" }; // 404 (ikke 403) for å ikke lekke eksistens
  }
  // Org-grense innenfor tenant.
  const allowed = allowedOrgIdsInTenant(ctx);
  if (allowed !== null) {
    if (!row.organizationId || !allowed.includes(row.organizationId)) {
      return { kind: "forbidden" };
    }
  }
  return { kind: "ok", row, ctx };
}

export function registerAdminSsoRoutes(app: Express): void {
  // Sikrer at context attaches også på denne mount-stien (hvis ikke
  // allerede gjort via `/api/admin`-globalt mount).
  app.use("/api/admin/sso", tenantScopeMiddleware);

  app.get("/api/admin/sso/configs", requireAdmin, async (req: Request, res: Response) => {
    try {
      const ctx = req.tenantContext;
      if (!ctx) return res.status(403).json({ error: "Mangler tenant-kontekst" });
      const where = buildScopeFilter(ctx);
      const rows = await db
        .select()
        .from(ssoIdpConfigs)
        .where(where)
        .orderBy(desc(ssoIdpConfigs.updatedAt));
      res.json({ configs: rows, organizationId: ctx.organizationId, tenantId: ctx.tenantId });
    } catch (err) {
      logger.error(TAG, "Kunne ikke liste SSO-konfigurasjon", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke hente SSO-konfigurasjon" });
    }
  });

  app.get("/api/admin/sso/configs/:id", requireAdmin, async (req: Request, res: Response) => {
    try {
      const r = await loadConfigForCaller(req);
      if (r.kind === "no-context") return res.status(403).json({ error: "Mangler tenant-kontekst" });
      if (r.kind === "not-found") return res.status(404).json({ error: "Fant ikke konfigurasjonen" });
      if (r.kind === "forbidden") return res.status(403).json({ error: "Ikke tilgang" });
      res.json(r.row);
    } catch (err) {
      logger.error(TAG, "Kunne ikke hente SSO-konfig", { error: String(err) });
      res.status(500).json({ error: "Feil ved henting" });
    }
  });

  app.post("/api/admin/sso/configs", requireAdmin, async (req: Request, res: Response) => {
    try {
      const ctx = req.tenantContext;
      if (!ctx) return res.status(403).json({ error: "Mangler tenant-kontekst" });
      const parsed = createSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.errors[0]?.message ?? "Ugyldig data" });
      }
      const target = await resolveTargetOrg(ctx, parsed.data.organizationId ?? null);
      if (target.kind === "denied") return res.status(403).json({ error: target.reason });

      // Tenant-id på den nye raden = tenant-en target-org tilhører.
      // Hvis target-org er null (tenant-wide default), bruk caller's
      // tenantId — kun super-admin kan ende opp her.
      let tenantId = ctx.tenantId;
      if (target.orgId) {
        const [orgRow] = await db
          .select({ tenantId: organizations.tenantId })
          .from(organizations)
          .where(eq(organizations.id, target.orgId))
          .limit(1);
        if (!orgRow) return res.status(400).json({ error: "Ukjent organisasjon" });
        tenantId = orgRow.tenantId;
      }

      const [row] = await db
        .insert(ssoIdpConfigs)
        .values({
          tenantId,
          organizationId: target.orgId,
          provider: parsed.data.provider,
          displayName: parsed.data.displayName,
          domain: parsed.data.domain,
          ssoUrl: parsed.data.ssoUrl ?? null,
          certificatePem: parsed.data.certificatePem ?? null,
          attributeMapping: parsed.data.attributeMapping ?? {},
          securitySettings: parsed.data.securitySettings ?? {},
          isActive: parsed.data.isActive ?? false,
        })
        .returning();
      logAudit(req, "create", "sso_idp_config", row.id, {
        provider: row.provider,
        domain: row.domain,
        tenantId: row.tenantId,
        organizationId: row.organizationId,
      });
      res.status(201).json(row);
    } catch (err) {
      const msg = String(err);
      if (msg.includes("sso_idp_configs_org_domain_uq")) {
        return res.status(409).json({ error: "Domenet er allerede konfigurert for denne organisasjonen" });
      }
      logger.error(TAG, "Kunne ikke opprette SSO-konfig", { error: msg });
      res.status(500).json({ error: "Kunne ikke lagre" });
    }
  });

  app.patch("/api/admin/sso/configs/:id", requireAdmin, async (req: Request, res: Response) => {
    try {
      const guard = await loadConfigForCaller(req);
      if (guard.kind === "no-context") return res.status(403).json({ error: "Mangler tenant-kontekst" });
      if (guard.kind === "not-found") return res.status(404).json({ error: "Fant ikke konfigurasjonen" });
      if (guard.kind === "forbidden") return res.status(403).json({ error: "Ikke tilgang" });

      const parsed = updateSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.errors[0]?.message ?? "Ugyldig data" });
      }
      // tenantId/organizationId er IKKE oppdaterbare via PATCH — ellers
      // kunne en admin flytte sin egen konfig til en annen tenant/org.
      const patch: Record<string, unknown> = { updatedAt: new Date() };
      for (const k of Object.keys(parsed.data) as Array<keyof typeof parsed.data>) {
        if (k === "organizationId") continue;
        const v = parsed.data[k];
        if (v !== undefined) patch[k] = v;
      }
      const [row] = await db
        .update(ssoIdpConfigs)
        .set(patch)
        .where(and(eq(ssoIdpConfigs.id, req.params.id), eq(ssoIdpConfigs.tenantId, guard.row.tenantId)))
        .returning();
      if (!row) return res.status(404).json({ error: "Fant ikke konfigurasjonen" });
      logAudit(req, "update", "sso_idp_config", row.id, { fields: Object.keys(parsed.data) });
      res.json(row);
    } catch (err) {
      logger.error(TAG, "Kunne ikke oppdatere SSO-konfig", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke lagre" });
    }
  });

  app.delete("/api/admin/sso/configs/:id", requireAdmin, async (req: Request, res: Response) => {
    try {
      const guard = await loadConfigForCaller(req);
      if (guard.kind === "no-context") return res.status(403).json({ error: "Mangler tenant-kontekst" });
      if (guard.kind === "not-found") return res.status(404).json({ error: "Fant ikke konfigurasjonen" });
      if (guard.kind === "forbidden") return res.status(403).json({ error: "Ikke tilgang" });

      const result = await db
        .delete(ssoIdpConfigs)
        .where(and(eq(ssoIdpConfigs.id, req.params.id), eq(ssoIdpConfigs.tenantId, guard.row.tenantId)))
        .returning();
      if (result.length === 0) return res.status(404).json({ error: "Fant ikke konfigurasjonen" });
      logAudit(req, "delete", "sso_idp_config", req.params.id, {});
      res.json({ ok: true });
    } catch (err) {
      logger.error(TAG, "Kunne ikke slette SSO-konfig", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke slette" });
    }
  });

  // Task #2697 — SP-metadata for nedlasting til IdP-konfig. Returnerer
  // tenant-spesifikk metadata (genererer SP-nøkkel lazily ved første kall).
  app.get("/api/admin/sso/sp-metadata", requireAdmin, async (req: Request, res: Response) => {
    try {
      const ctx = req.tenantContext;
      if (!ctx) return res.status(403).json({ error: "Mangler tenant-kontekst" });
      const spKey = await getOrCreateSpKey(ctx.tenantId);
      const proto =
        (req.headers["x-forwarded-proto"] as string)?.split(",")[0] || req.protocol;
      const host = req.headers["x-forwarded-host"] || req.headers.host;
      const root =
        (process.env.STOREFRONT_ADMIN_BASE_URL ||
          process.env.ADMIN_BASE_URL ||
          process.env.PUBLIC_URL ||
          `${proto}://${host}`).replace(/\/+$/, "");
      const spEntityId = process.env.SAML_SP_ENTITY_ID || `${root}/api/auth/sso`;
      const acsUrl = `${root}/api/auth/sso/callback`;
      const xml = buildSpMetadataXml({ entityId: spEntityId, acsUrl, certPem: spKey.certificatePem });
      res.setHeader("Content-Type", "application/samlmetadata+xml; charset=utf-8");
      if (req.query.download) {
        res.setHeader(
          "Content-Disposition",
          `attachment; filename="matrixcore-sp-metadata.xml"`,
        );
      }
      res.send(xml);
    } catch (err) {
      logger.error(TAG, "Kunne ikke bygge SP-metadata", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke bygge metadata" });
    }
  });

  // Task #2697 — JSON-variant av SP-metadata for admin-UIet (viser felter
  // uten å måtte parse XML i klienten).
  app.get("/api/admin/sso/sp-metadata.json", requireAdmin, async (req: Request, res: Response) => {
    try {
      const ctx = req.tenantContext;
      if (!ctx) return res.status(403).json({ error: "Mangler tenant-kontekst" });
      const spKey = await getOrCreateSpKey(ctx.tenantId);
      const proto =
        (req.headers["x-forwarded-proto"] as string)?.split(",")[0] || req.protocol;
      const host = req.headers["x-forwarded-host"] || req.headers.host;
      const root =
        (process.env.STOREFRONT_ADMIN_BASE_URL ||
          process.env.ADMIN_BASE_URL ||
          process.env.PUBLIC_URL ||
          `${proto}://${host}`).replace(/\/+$/, "");
      res.json({
        entityId: process.env.SAML_SP_ENTITY_ID || `${root}/api/auth/sso`,
        acsUrl: `${root}/api/auth/sso/callback`,
        metadataUrl: `${root}/api/admin/sso/sp-metadata?download=1`,
        certificatePem: spKey.certificatePem,
        createdAt: spKey.createdAt,
      });
    } catch (err) {
      logger.error(TAG, "Kunne ikke hente SP-metadata-json", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke hente metadata" });
    }
  });

  app.post("/api/admin/sso/configs/:id/test", requireAdmin, async (req: Request, res: Response) => {
    try {
      const guard = await loadConfigForCaller(req);
      if (guard.kind === "no-context") return res.status(403).json({ error: "Mangler tenant-kontekst" });
      if (guard.kind === "not-found") return res.status(404).json({ error: "Fant ikke konfigurasjonen" });
      if (guard.kind === "forbidden") return res.status(403).json({ error: "Ikke tilgang" });
      const existing = guard.row;

      // Minimums-validering: en aktiv konfig krever ssoUrl + sertifikat.
      const errors: string[] = [];
      if (!existing.ssoUrl) errors.push("SSO URL mangler");
      if (!existing.certificatePem || existing.certificatePem.trim().length < 32) errors.push("Sertifikat mangler");
      const status = errors.length === 0 ? "ok" : "error";
      const [row] = await db
        .update(ssoIdpConfigs)
        .set({ lastTestedAt: new Date(), lastTestStatus: status, updatedAt: new Date() })
        .where(and(eq(ssoIdpConfigs.id, req.params.id), eq(ssoIdpConfigs.tenantId, guard.row.tenantId)))
        .returning();
      logAudit(req, "test", "sso_idp_config", req.params.id, { status, errors });
      res.json({ ok: status === "ok", status, errors, config: row });
    } catch (err) {
      logger.error(TAG, "Kunne ikke teste SSO-konfig", { error: String(err) });
      res.status(500).json({ error: "Test feilet" });
    }
  });
}

/**
 * Slår opp SSO-konfig basert på e-post-domene. Brukes av auth-laget når en
 * bruker prøver å logge inn via SSO. Returnerer kun aktive konfig-rader.
 * NB: Caller MÅ selv håndtere multi-domene-kollisjoner (samme domene i
 * to tenants) ved å sjekke ekstra context — denne returnerer første treff.
 */
export async function findActiveSsoConfigForEmail(email: string): Promise<typeof ssoIdpConfigs.$inferSelect | null> {
  const at = email.indexOf("@");
  if (at < 0) return null;
  const domain = email.slice(at + 1).trim().toLowerCase();
  if (!domain) return null;
  const [row] = await db
    .select()
    .from(ssoIdpConfigs)
    .where(and(eq(ssoIdpConfigs.domain, domain), eq(ssoIdpConfigs.isActive, true)))
    .limit(1);
  return row ?? null;
}
