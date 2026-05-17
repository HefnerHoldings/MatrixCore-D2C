// Task #2558 — Admin-API for det generiske Domain Provider-systemet.
//
// Endepunkter (alle prefikset `/api/admin/domain-providers`):
//   GET    /providers                          → liste tilgjengelige adaptere (metadata)
//   GET    /connections                        → liste tenant-scopede koblinger
//   POST   /connections                        → opprett (validerer creds før save)
//   DELETE /connections/:id                    → slett
//   POST   /connections/:id/test               → verifiser (oppdaterer lastTest*)
//   GET    /connections/:id/domains            → liste domener hos provideren
//   POST   /connections/:id/resolve-zone       → finn zone for et FQDN
//   POST   /connections/:id/apply-dns          → idempotent upsert av records
//
// Auth: `requireAdmin` for alle. Tenant-scoping via `req.tenantContext`
// (platform_super_admin ser på tvers). Connection-eierskap valideres
// alltid mot tenantId før vi laster creds.

import type { Express, Request, Response } from "express";
import { eq, and } from "drizzle-orm";
import { z } from "zod";
import { requireAdmin } from "../auth";
import { logger } from "../logger";
import { db } from "../db";
import { domainProviderConnections, DOMAIN_PROVIDER_KINDS } from "@shared/schema/domain-providers";
import { encryptValue, decryptValue } from "../services/connectors/secret-store";
import { listProviders, getAdapter } from "../services/domain-providers/registry";
import { DomainProviderError, type DnsRecordType } from "../services/domain-providers/types";

const TAG = "AdminDomainProviders";

function handleError(res: Response, err: unknown): void {
  if (err instanceof DomainProviderError) {
    const status = err.status >= 400 && err.status < 600 ? err.status : 502;
    res.status(status).json({ ok: false, error: err.message, status: err.status });
    return;
  }
  if (err instanceof z.ZodError) {
    res.status(400).json({ ok: false, error: "Ugyldig request", details: err.errors });
    return;
  }
  // Maskerer interne feil utad — fulle stack-traces kun i logg.
  const message = err instanceof Error ? err.message : String(err);
  logger.error(TAG, "ukjent feil", { error: message });
  res.status(500).json({ ok: false, error: "Intern feil" });
}

function isSuperAdmin(req: Request): boolean {
  return req.tenantContext?.roles?.includes("platform_super_admin") ?? false;
}

/** Henter tenantId fra request — returnerer null hvis ingen kontekst.
 *  Superadmin uten aktiv tenant kan jobbe på tvers (returnerer null → ingen filter). */
function tenantIdFor(req: Request): string | null {
  return req.tenantContext?.tenantId ?? null;
}

/** Lazy ensure: opprett tabellen hvis db-push ikke har kjørt enda. Defensiv.
 *  CREATE TABLE IF NOT EXISTS er idempotent og billig. */
let ensured = false;
async function ensureTable(): Promise<void> {
  if (ensured) return;
  await db.execute(/* sql */`
    CREATE TABLE IF NOT EXISTS domain_provider_connections (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id varchar NOT NULL,
      provider text NOT NULL,
      label text NOT NULL,
      credentials_ciphertext text NOT NULL,
      credentials_iv text NOT NULL,
      credentials_auth_tag text NOT NULL,
      credentials_key_version integer NOT NULL DEFAULT 1,
      last_tested_at timestamp,
      last_test_status text,
      last_test_error text,
      created_by text,
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS domain_provider_connections_tenant_idx ON domain_provider_connections(tenant_id);
    CREATE INDEX IF NOT EXISTS domain_provider_connections_provider_idx ON domain_provider_connections(provider);
    CREATE UNIQUE INDEX IF NOT EXISTS domain_provider_connections_tenant_label_uq ON domain_provider_connections(tenant_id, label);
  ` as unknown as string);
  ensured = true;
}

function publicConnection(row: typeof domainProviderConnections.$inferSelect) {
  return {
    id: row.id,
    provider: row.provider,
    label: row.label,
    lastTestedAt: row.lastTestedAt,
    lastTestStatus: row.lastTestStatus,
    lastTestError: row.lastTestError,
    createdAt: row.createdAt,
  };
}

async function loadConnectionForRequest(req: Request, id: string): Promise<typeof domainProviderConnections.$inferSelect | null> {
  await ensureTable();
  const tid = tenantIdFor(req);
  const superAdmin = isSuperAdmin(req);
  // Defensiv: ikke-superadmin uten tenant-context kan ALDRI laste noe — fail-closed.
  if (!superAdmin && !tid) return null;
  const whereExpr = superAdmin && !tid
    ? eq(domainProviderConnections.id, id)
    : and(eq(domainProviderConnections.id, id), eq(domainProviderConnections.tenantId, tid!));
  const rows = await db.select().from(domainProviderConnections).where(whereExpr).limit(1);
  return rows[0] ?? null;
}

function decryptCreds(row: typeof domainProviderConnections.$inferSelect): unknown {
  const plain = decryptValue({
    ciphertext: row.credentialsCiphertext,
    iv: row.credentialsIv,
    authTag: row.credentialsAuthTag,
    keyVersion: row.credentialsKeyVersion,
  });
  return JSON.parse(plain);
}

const createSchema = z.object({
  provider: z.enum(DOMAIN_PROVIDER_KINDS),
  label: z.string().min(2).max(80).trim(),
  credentials: z.record(z.string(), z.unknown()),
});

const recordTypes = ["A", "AAAA", "CNAME", "MX", "TXT", "SRV", "NS", "CAA"] as const;
const applyDnsSchema = z.object({
  fqdn: z.string().min(3).max(253),
  records: z.array(z.object({
    type: z.enum(recordTypes),
    data: z.string().min(1).max(500),
    host: z.string().max(253).optional(),
    ttl: z.number().int().min(60).max(86400).optional(),
    priority: z.number().int().min(0).max(65535).optional(),
  })).min(1).max(20),
});

const resolveZoneSchema = z.object({ fqdn: z.string().min(3).max(253) });

export function registerAdminDomainProvidersRoutes(app: Express): void {
  // -------------------------------------------------------------------
  // GET /providers — statisk metadata om alle innebygde adaptere.
  // Brukes av UI for å rendre provider-dropdown + dynamisk creds-skjema.
  // -------------------------------------------------------------------
  app.get("/api/admin/domain-providers/providers", requireAdmin, (_req: Request, res: Response) => {
    res.json({
      ok: true,
      providers: listProviders().map((a) => ({
        id: a.id,
        label: a.label,
        description: a.description,
        fields: a.credentialFields,
      })),
    });
  });

  // -------------------------------------------------------------------
  // GET /connections — liste tenant-scopede koblinger (ingen creds).
  // -------------------------------------------------------------------
  app.get("/api/admin/domain-providers/connections", requireAdmin, async (req: Request, res: Response) => {
    try {
      await ensureTable();
      const tid = tenantIdFor(req);
      if (!tid && !isSuperAdmin(req)) {
        res.status(403).json({ ok: false, error: "Mangler tenant-kontekst" });
        return;
      }
      const rows = tid && !isSuperAdmin(req)
        ? await db.select().from(domainProviderConnections).where(eq(domainProviderConnections.tenantId, tid))
        : await db.select().from(domainProviderConnections);
      res.json({ ok: true, connections: rows.map(publicConnection) });
    } catch (err) { handleError(res, err); }
  });

  // -------------------------------------------------------------------
  // POST /connections — opprett + verifiser creds før vi lagrer.
  // -------------------------------------------------------------------
  app.post("/api/admin/domain-providers/connections", requireAdmin, async (req: Request, res: Response) => {
    try {
      await ensureTable();
      const tid = tenantIdFor(req);
      if (!tid) {
        res.status(403).json({ ok: false, error: "Mangler tenant-kontekst — kan ikke opprette kobling" });
        return;
      }
      const body = createSchema.parse(req.body);
      const adapter = getAdapter(body.provider);
      if (!adapter) {
        res.status(400).json({ ok: false, error: `Ukjent provider: ${body.provider}` });
        return;
      }
      // Valider creds mot adapter-schema før vi krypterer.
      const validated = adapter.credentialsSchema.safeParse(body.credentials);
      if (!validated.success) {
        res.status(400).json({ ok: false, error: "Ugyldige credentials", details: validated.error.format() });
        return;
      }
      // Verifiser at credentials faktisk virker (ett nettverkskall).
      const verify = await adapter.verify(validated.data);
      if (!verify.ok) {
        res.status(400).json({ ok: false, error: `Credentials avvist: ${verify.message}` });
        return;
      }

      const enc = encryptValue(JSON.stringify(validated.data));
      const inserted = await db.insert(domainProviderConnections).values({
        tenantId: tid,
        provider: body.provider,
        label: body.label,
        credentialsCiphertext: enc.ciphertext,
        credentialsIv: enc.iv,
        credentialsAuthTag: enc.authTag,
        credentialsKeyVersion: enc.keyVersion,
        lastTestedAt: new Date(),
        lastTestStatus: "ok",
        lastTestError: null,
        createdBy: req.tenantContext?.userId ?? null,
      }).returning();

      logger.info(TAG, `created connection provider=${body.provider} tenant=${tid}`);
      res.status(201).json({ ok: true, connection: publicConnection(inserted[0]), verifyMessage: verify.message });
    } catch (err) { handleError(res, err); }
  });

  // -------------------------------------------------------------------
  // DELETE /connections/:id — slett.
  // -------------------------------------------------------------------
  app.delete("/api/admin/domain-providers/connections/:id", requireAdmin, async (req: Request, res: Response) => {
    try {
      const row = await loadConnectionForRequest(req, req.params.id);
      if (!row) { res.status(404).json({ ok: false, error: "Fant ikke kobling" }); return; }
      await db.delete(domainProviderConnections).where(eq(domainProviderConnections.id, row.id));
      logger.info(TAG, `deleted connection ${row.id}`);
      res.json({ ok: true });
    } catch (err) { handleError(res, err); }
  });

  // -------------------------------------------------------------------
  // POST /connections/:id/test — verifiser og oppdater lastTest*.
  // -------------------------------------------------------------------
  app.post("/api/admin/domain-providers/connections/:id/test", requireAdmin, async (req: Request, res: Response) => {
    try {
      const row = await loadConnectionForRequest(req, req.params.id);
      if (!row) { res.status(404).json({ ok: false, error: "Fant ikke kobling" }); return; }
      const adapter = getAdapter(row.provider);
      if (!adapter) { res.status(400).json({ ok: false, error: `Ukjent provider: ${row.provider}` }); return; }

      const creds = decryptCreds(row);
      const verify = await adapter.verify(creds);
      await db.update(domainProviderConnections).set({
        lastTestedAt: new Date(),
        lastTestStatus: verify.ok ? "ok" : "failed",
        lastTestError: verify.ok ? null : verify.message,
        updatedAt: new Date(),
      }).where(eq(domainProviderConnections.id, row.id));

      res.json({ ok: verify.ok, message: verify.message });
    } catch (err) { handleError(res, err); }
  });

  // -------------------------------------------------------------------
  // GET /connections/:id/domains — liste domener på kontoen.
  // -------------------------------------------------------------------
  app.get("/api/admin/domain-providers/connections/:id/domains", requireAdmin, async (req: Request, res: Response) => {
    try {
      const row = await loadConnectionForRequest(req, req.params.id);
      if (!row) { res.status(404).json({ ok: false, error: "Fant ikke kobling" }); return; }
      const adapter = getAdapter(row.provider);
      if (!adapter) { res.status(400).json({ ok: false, error: `Ukjent provider: ${row.provider}` }); return; }
      const domains = await adapter.listDomains(decryptCreds(row));
      res.json({ ok: true, domains });
    } catch (err) { handleError(res, err); }
  });

  // -------------------------------------------------------------------
  // POST /connections/:id/resolve-zone { fqdn }
  // -------------------------------------------------------------------
  app.post("/api/admin/domain-providers/connections/:id/resolve-zone", requireAdmin, async (req: Request, res: Response) => {
    try {
      const row = await loadConnectionForRequest(req, req.params.id);
      if (!row) { res.status(404).json({ ok: false, error: "Fant ikke kobling" }); return; }
      const adapter = getAdapter(row.provider);
      if (!adapter) { res.status(400).json({ ok: false, error: `Ukjent provider: ${row.provider}` }); return; }

      const { fqdn } = resolveZoneSchema.parse(req.body);
      const zone = await adapter.resolveZone(fqdn, decryptCreds(row));
      if (!zone) {
        res.status(404).json({ ok: false, error: `Fant ingen sone som matcher «${fqdn}» hos ${adapter.label}.` });
        return;
      }
      res.json({ ok: true, ...zone });
    } catch (err) { handleError(res, err); }
  });

  // -------------------------------------------------------------------
  // POST /connections/:id/apply-dns { fqdn, records[] }
  // -------------------------------------------------------------------
  app.post("/api/admin/domain-providers/connections/:id/apply-dns", requireAdmin, async (req: Request, res: Response) => {
    try {
      const row = await loadConnectionForRequest(req, req.params.id);
      if (!row) { res.status(404).json({ ok: false, error: "Fant ikke kobling" }); return; }
      const adapter = getAdapter(row.provider);
      if (!adapter) { res.status(400).json({ ok: false, error: `Ukjent provider: ${row.provider}` }); return; }

      const body = applyDnsSchema.parse(req.body);
      const records = body.records.map((r) => ({
        type: r.type as DnsRecordType,
        data: r.data,
        host: r.host,
        ttl: r.ttl,
        priority: r.priority,
      }));
      const result = await adapter.applyDnsRecords(body.fqdn, records, decryptCreds(row));
      logger.info(TAG, `apply-dns ok provider=${row.provider} zone=${result.zone} count=${result.records.length}`);
      res.json(result);
    } catch (err) { handleError(res, err); }
  });
}
