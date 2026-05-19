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
import { domainProviderConnections, domainDnsAuditLog, DOMAIN_PROVIDER_KINDS } from "@shared/schema/domain-providers";
import { fronts } from "@shared/schema/fronts";
import { encryptValue, decryptValue } from "../services/connectors/secret-store";
import { listProviders, getAdapter } from "../services/domain-providers/registry";
import { DomainProviderError, type DnsRecord, type DnsRecordInput, type DnsRecordType } from "../services/domain-providers/types";
import { buildAutoDnsPlan } from "../services/domain-providers/auto-dns";
import { desc, sql, inArray, or } from "drizzle-orm";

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
    CREATE TABLE IF NOT EXISTS domain_dns_audit_log (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id varchar NOT NULL,
      connection_id varchar NOT NULL,
      provider text NOT NULL,
      zone text NOT NULL,
      host text NOT NULL,
      record_type text NOT NULL,
      action text NOT NULL,
      data_before jsonb,
      data_after jsonb,
      actor_user_id text,
      provider_response_summary text,
      created_at timestamp NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS domain_dns_audit_log_tenant_idx ON domain_dns_audit_log(tenant_id);
    CREATE INDEX IF NOT EXISTS domain_dns_audit_log_connection_idx ON domain_dns_audit_log(connection_id);
    CREATE INDEX IF NOT EXISTS domain_dns_audit_log_created_idx ON domain_dns_audit_log(created_at DESC);
  ` as unknown as string);
  ensured = true;
}

/** Skriv én audit-rad. Audit-logging skal aldri kaste — vi sluker feil og logger. */
async function writeAudit(opts: {
  req: Request;
  connection: typeof domainProviderConnections.$inferSelect;
  zone: string;
  host: string;
  recordType: string;
  action: "create" | "update" | "delete" | "apply";
  dataBefore?: unknown;
  dataAfter?: unknown;
  summary?: string;
}): Promise<void> {
  try {
    await db.insert(domainDnsAuditLog).values({
      tenantId: opts.connection.tenantId,
      connectionId: opts.connection.id,
      provider: opts.connection.provider,
      zone: opts.zone,
      host: opts.host,
      recordType: opts.recordType,
      action: opts.action,
      dataBefore: (opts.dataBefore ?? null) as never,
      dataAfter: (opts.dataAfter ?? null) as never,
      actorUserId: opts.req.tenantContext?.userId ?? null,
      providerResponseSummary: opts.summary ?? null,
    });
  } catch (err) {
    logger.warn(TAG, "audit-skriving feilet", { error: err instanceof Error ? err.message : String(err) });
  }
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

const recordInputSchema = z.object({
  type: z.enum(recordTypes),
  host: z.string().max(253).optional().default("@"),
  data: z.string().min(1).max(500),
  ttl: z.number().int().min(60).max(86400).optional(),
  priority: z.number().int().min(0).max(65535).optional(),
});

const autoDnsSchema = z.object({
  connectionId: z.string().min(1),
  includeEmail: z.boolean().optional().default(true),
});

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
      // Task #2581 — audit-logg én rad per record som ble endret.
      for (const r of result.records) {
        await writeAudit({
          req, connection: row, zone: result.zone, host: r.host, recordType: r.type,
          action: "apply", dataAfter: { data: r.data, action: r.action },
          summary: r.action,
        });
      }
      res.json(result);
    } catch (err) { handleError(res, err); }
  });

  // ===================================================================
  // Task #2581 — Per-record CRUD + audit-log + auto-DNS.
  // ===================================================================

  // -------------------------------------------------------------------
  // GET /connections/:id/domains/:zoneRef/records — liste records i sone.
  // `zoneRef` er provider-spesifikk (Domeneshop: domain-id, Cloudflare:
  // zone-id, GoDaddy: domain-navn). UI henter denne fra `domains`-listen.
  // -------------------------------------------------------------------
  app.get("/api/admin/domain-providers/connections/:id/domains/:zoneRef/records", requireAdmin, async (req: Request, res: Response) => {
    try {
      const row = await loadConnectionForRequest(req, req.params.id);
      if (!row) { res.status(404).json({ ok: false, error: "Fant ikke kobling" }); return; }
      const adapter = getAdapter(row.provider);
      if (!adapter) { res.status(400).json({ ok: false, error: `Ukjent provider: ${row.provider}` }); return; }
      const records = await adapter.listDnsRecords(req.params.zoneRef, decryptCreds(row));
      res.json({ ok: true, zoneRef: req.params.zoneRef, records });
    } catch (err) { handleError(res, err); }
  });

  // -------------------------------------------------------------------
  // POST /connections/:id/domains/:zoneRef/records — opprett record.
  // -------------------------------------------------------------------
  app.post("/api/admin/domain-providers/connections/:id/domains/:zoneRef/records", requireAdmin, async (req: Request, res: Response) => {
    try {
      const row = await loadConnectionForRequest(req, req.params.id);
      if (!row) { res.status(404).json({ ok: false, error: "Fant ikke kobling" }); return; }
      const adapter = getAdapter(row.provider);
      if (!adapter) { res.status(400).json({ ok: false, error: `Ukjent provider: ${row.provider}` }); return; }

      const body = recordInputSchema.parse(req.body) as DnsRecordInput;
      const created = await adapter.createDnsRecord(req.params.zoneRef, body, decryptCreds(row));
      await writeAudit({
        req, connection: row, zone: req.params.zoneRef, host: created.host, recordType: created.type,
        action: "create", dataAfter: { data: created.data, ttl: created.ttl, priority: created.priority },
      });
      res.status(201).json({ ok: true, record: created });
    } catch (err) { handleError(res, err); }
  });

  // -------------------------------------------------------------------
  // PUT /connections/:id/domains/:zoneRef/records/:recordId — oppdater.
  // -------------------------------------------------------------------
  app.put("/api/admin/domain-providers/connections/:id/domains/:zoneRef/records/:recordId", requireAdmin, async (req: Request, res: Response) => {
    try {
      const row = await loadConnectionForRequest(req, req.params.id);
      if (!row) { res.status(404).json({ ok: false, error: "Fant ikke kobling" }); return; }
      const adapter = getAdapter(row.provider);
      if (!adapter) { res.status(400).json({ ok: false, error: `Ukjent provider: ${row.provider}` }); return; }

      const body = recordInputSchema.parse(req.body) as DnsRecordInput;
      // Hent before-state for audit — best effort.
      let before: DnsRecord | undefined;
      try {
        const all = await adapter.listDnsRecords(req.params.zoneRef, decryptCreds(row));
        before = all.find((r) => r.id === req.params.recordId);
      } catch { /* ignore */ }
      const updated = await adapter.updateDnsRecord(req.params.zoneRef, req.params.recordId, body, decryptCreds(row));
      await writeAudit({
        req, connection: row, zone: req.params.zoneRef, host: updated.host, recordType: updated.type,
        action: "update",
        dataBefore: before ? { data: before.data, ttl: before.ttl, priority: before.priority } : undefined,
        dataAfter: { data: updated.data, ttl: updated.ttl, priority: updated.priority },
      });
      res.json({ ok: true, record: updated });
    } catch (err) { handleError(res, err); }
  });

  // -------------------------------------------------------------------
  // DELETE /connections/:id/domains/:zoneRef/records/:recordId
  // -------------------------------------------------------------------
  app.delete("/api/admin/domain-providers/connections/:id/domains/:zoneRef/records/:recordId", requireAdmin, async (req: Request, res: Response) => {
    try {
      const row = await loadConnectionForRequest(req, req.params.id);
      if (!row) { res.status(404).json({ ok: false, error: "Fant ikke kobling" }); return; }
      const adapter = getAdapter(row.provider);
      if (!adapter) { res.status(400).json({ ok: false, error: `Ukjent provider: ${row.provider}` }); return; }

      let before: DnsRecord | undefined;
      try {
        const all = await adapter.listDnsRecords(req.params.zoneRef, decryptCreds(row));
        before = all.find((r) => r.id === req.params.recordId);
      } catch { /* ignore */ }
      await adapter.deleteDnsRecord(req.params.zoneRef, req.params.recordId, decryptCreds(row));
      await writeAudit({
        req, connection: row, zone: req.params.zoneRef,
        host: before?.host ?? "?", recordType: before?.type ?? "?",
        action: "delete",
        dataBefore: before ? { data: before.data, ttl: before.ttl, priority: before.priority } : undefined,
      });
      res.json({ ok: true });
    } catch (err) { handleError(res, err); }
  });

  // -------------------------------------------------------------------
  // GET /audit?connectionId=... — siste 200 audit-rader (tenant-scopet).
  // -------------------------------------------------------------------
  app.get("/api/admin/domain-providers/audit", requireAdmin, async (req: Request, res: Response) => {
    try {
      await ensureTable();
      const tid = tenantIdFor(req);
      const superAdmin = isSuperAdmin(req);
      if (!tid && !superAdmin) { res.status(403).json({ ok: false, error: "Mangler tenant-kontekst" }); return; }

      const connectionId = typeof req.query.connectionId === "string" ? req.query.connectionId : null;
      const limit = Math.min(Math.max(Number(req.query.limit ?? 200) || 200, 1), 500);

      const conds = [] as any[];
      if (!superAdmin && tid) conds.push(eq(domainDnsAuditLog.tenantId, tid));
      if (connectionId) conds.push(eq(domainDnsAuditLog.connectionId, connectionId));
      const where = conds.length === 0 ? undefined : conds.length === 1 ? conds[0] : and(...conds);
      const rows = await db.select().from(domainDnsAuditLog)
        .where(where as any)
        .orderBy(desc(domainDnsAuditLog.createdAt))
        .limit(limit);
      res.json({ ok: true, entries: rows });
    } catch (err) { handleError(res, err); }
  });

  // -------------------------------------------------------------------
  // POST /fronts/:frontId/auto-dns/preview { connectionId, includeEmail? }
  //   → returnerer plan + zone-info; gjør INGEN endringer.
  // POST /fronts/:frontId/auto-dns/apply   { connectionId, includeEmail? }
  //   → kjører `applyDnsRecords` per fqdn med planlagte records.
  // -------------------------------------------------------------------
  app.post("/api/admin/domain-providers/fronts/:frontId/auto-dns/preview", requireAdmin, async (req: Request, res: Response) => {
    try {
      const body = autoDnsSchema.parse(req.body);
      const row = await loadConnectionForRequest(req, body.connectionId);
      if (!row) { res.status(404).json({ ok: false, error: "Fant ikke kobling" }); return; }
      const adapter = getAdapter(row.provider);
      if (!adapter) { res.status(400).json({ ok: false, error: `Ukjent provider: ${row.provider}` }); return; }

      const plan = await buildAutoDnsPlan(req.params.frontId, { includeEmail: body.includeEmail });
      // Slå opp sone for hver unike fqdn-gruppe så UI kan vise hvilken sone records havner i.
      const creds = decryptCreds(row);
      const groups = await Promise.all(plan.byFqdn.map(async (g) => {
        const zone = await adapter.resolveZone(g.fqdn, creds).catch(() => null);
        return { ...g, zone, zoneFound: !!zone };
      }));
      res.json({ ok: true, provider: row.provider, plan: { ...plan, byFqdn: groups } });
    } catch (err) { handleError(res, err); }
  });

  app.post("/api/admin/domain-providers/fronts/:frontId/auto-dns/apply", requireAdmin, async (req: Request, res: Response) => {
    try {
      const body = autoDnsSchema.parse(req.body);
      const row = await loadConnectionForRequest(req, body.connectionId);
      if (!row) { res.status(404).json({ ok: false, error: "Fant ikke kobling" }); return; }
      const adapter = getAdapter(row.provider);
      if (!adapter) { res.status(400).json({ ok: false, error: `Ukjent provider: ${row.provider}` }); return; }

      const plan = await buildAutoDnsPlan(req.params.frontId, { includeEmail: body.includeEmail });
      if (plan.records.length === 0) {
        res.status(400).json({ ok: false, error: "Ingen records å publisere — sjekk at fronten har domene og/eller email-profil." });
        return;
      }

      const creds = decryptCreds(row);
      const results = [];
      for (const group of plan.byFqdn) {
        const records: DnsRecordInput[] = group.records.map((r) => ({
          type: r.type, host: r.host, data: r.data, ttl: r.ttl, priority: r.priority,
        }));
        try {
          const result = await adapter.applyDnsRecords(group.fqdn, records, creds);
          for (const r of result.records) {
            await writeAudit({
              req, connection: row, zone: result.zone, host: r.host, recordType: r.type,
              action: "apply", dataAfter: { data: r.data, action: r.action },
              summary: `auto-dns ${r.action}`,
            });
          }
          results.push({ fqdn: group.fqdn, ok: true, result });
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          results.push({ fqdn: group.fqdn, ok: false, error: message });
        }
      }
      const ok = results.every((r) => r.ok);
      res.status(ok ? 200 : 207).json({ ok, results, warnings: plan.warnings });
    } catch (err) { handleError(res, err); }
  });
}
