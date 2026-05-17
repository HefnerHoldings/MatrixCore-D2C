// Task #2557 — Admin-API for Domeneshop-integrasjon.
//
// Endpoints:
//   GET  /api/admin/domeneshop/status              → konfig-status
//   GET  /api/admin/domeneshop/domains             → liste alle domener på kontoen
//   POST /api/admin/domeneshop/resolve-zone        → finn zone for et FQDN
//   POST /api/admin/domeneshop/apply-dns           → idempotent upsert av records
//
// Phase 1 bruker globale env-credentials. Phase 2 vil legge til
// per-tenant lookup via `connector_secrets`.

import type { Express, Request, Response } from "express";
import { z } from "zod";
import { requireSuperAdmin } from "../auth";
import { logger } from "../logger";
import {
  isDomeneshopConfigured,
  listDomains,
  resolveZone,
  applyDnsRecords,
  DomeneshopError,
  type DomeneshopDnsRecord,
} from "../services/domeneshop";

const TAG = "AdminDomeneshop";

function handleError(res: Response, err: unknown): void {
  if (err instanceof DomeneshopError) {
    res.status(err.status >= 400 && err.status < 600 ? err.status : 502).json({
      ok: false,
      error: err.message,
      status: err.status,
    });
    return;
  }
  if (err instanceof z.ZodError) {
    res.status(400).json({ ok: false, error: "Ugyldig request", details: err.errors });
    return;
  }
  logger.error(TAG, "ukjent feil", { error: String(err) });
  res.status(500).json({ ok: false, error: String(err) });
}

const recordTypes = ["A", "AAAA", "CNAME", "MX", "TXT", "SRV", "ALIAS", "NS", "CAA"] as const;

const applyDnsSchema = z.object({
  // Fullt kvalifisert domene som records skal settes på (f.eks. "butikk.dittfirma.no").
  fqdn: z.string().min(3).max(253),
  records: z.array(z.object({
    type: z.enum(recordTypes),
    data: z.string().min(1).max(500),
    // host: hvis tom → utledes fra fqdn ↔ zone. Hvis satt, brukes direkte (relativt til zone).
    host: z.string().max(253).optional(),
    ttl: z.number().int().min(60).max(86400).optional(),
    priority: z.string().optional(),
  })).min(1).max(10),
});

const resolveZoneSchema = z.object({ fqdn: z.string().min(3).max(253) });

export function registerAdminDomeneshopRoutes(app: Express): void {
  // Phase 1 bruker globale credentials som spenner alle Hefner Holdings sine
  // domener. Vi gater derfor alle endepunktene til superadmin slik at
  // partner-admins ikke kan endre DNS for fronter de ikke eier. Phase 2 vil
  // åpne for vanlig admin når credentials er per-tenant.
  app.get("/api/admin/domeneshop/status", requireSuperAdmin, (_req: Request, res: Response) => {
    res.json({ configured: isDomeneshopConfigured() });
  });

  // GET /api/admin/domeneshop/domains — listing av kontoens domener.
  app.get("/api/admin/domeneshop/domains", requireSuperAdmin, async (_req: Request, res: Response) => {
    try {
      const domains = await listDomains();
      // Returner kun det vi trenger i UI — ikke lek interne felt unødig.
      const trimmed = domains.map((d) => ({
        id: d.id,
        domain: d.domain,
        status: d.status,
        expiryDate: d.expiry_date,
        dnsActive: d.services?.dns ?? false,
      }));
      res.json({ ok: true, domains: trimmed });
    } catch (err) {
      handleError(res, err);
    }
  });

  // POST /api/admin/domeneshop/resolve-zone { fqdn }
  // Returnerer { domain, zone, host } for å vise admin hvilken sone som matcher.
  app.post("/api/admin/domeneshop/resolve-zone", requireSuperAdmin, async (req: Request, res: Response) => {
    try {
      const { fqdn } = resolveZoneSchema.parse(req.body);
      const domains = await listDomains();
      const match = resolveZone(fqdn, domains);
      if (!match) {
        res.status(404).json({
          ok: false,
          error: `Fant ingen Domeneshop-sone som matcher «${fqdn}». Domenet må være registrert på kontoen.`,
        });
        return;
      }
      res.json({
        ok: true,
        zone: match.domain.domain,
        host: match.host,
        domainId: match.domain.id,
        dnsActive: match.domain.services?.dns ?? false,
      });
    } catch (err) {
      handleError(res, err);
    }
  });

  // POST /api/admin/domeneshop/apply-dns { fqdn, records[] }
  // Idempotent upsert. Avleder zone fra fqdn ved å matche mot kontoens domener.
  app.post("/api/admin/domeneshop/apply-dns", requireSuperAdmin, async (req: Request, res: Response) => {
    try {
      const body = applyDnsSchema.parse(req.body);
      const domains = await listDomains();
      const match = resolveZone(body.fqdn, domains);
      if (!match) {
        res.status(404).json({
          ok: false,
          error: `Fant ingen Domeneshop-sone som matcher «${body.fqdn}».`,
        });
        return;
      }
      if (match.domain.services?.dns === false) {
        res.status(409).json({
          ok: false,
          error: `Domeneshop håndterer ikke DNS for «${match.domain.domain}». Aktiver DNS hos Domeneshop først, eller bruk en annen nameserver.`,
        });
        return;
      }

      const records = body.records.map((r) => ({
        host: r.host && r.host.length > 0 ? r.host : match.host,
        type: r.type as DomeneshopDnsRecord["type"],
        data: r.data,
        ttl: r.ttl,
        priority: r.priority,
      }));

      const result = await applyDnsRecords(match.domain.id, match.domain.domain, records);
      logger.info(TAG, `apply-dns ok zone=${match.domain.domain} fqdn=${body.fqdn} records=${result.records.length}`);
      res.json(result);
    } catch (err) {
      handleError(res, err);
    }
  });
}
