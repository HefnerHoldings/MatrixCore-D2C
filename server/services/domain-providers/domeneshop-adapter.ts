// Task #2558 — Domeneshop-adapter for det generiske domain-provider-systemet.
//
// Kaller direkte mot api.domeneshop.no med credentials fra connection-raden
// (per-tenant). Den eksisterende `server/services/domeneshop.ts` bruker
// fremdeles globale env-credentials for bakoverkompatibilitet med Phase 1-
// wizard-panelet — denne adapteret er per-tenant og kan brukes uten globale
// env-vars.

import { z } from "zod";
import { logger } from "../../logger";
import {
  DomainProviderError,
  suffixMatch,
  type ApplyDnsResult,
  type DnsRecord,
  type DnsRecordInput,
  type DnsRecordType,
  type DomainProviderAdapter,
  type DomainSummary,
  type ResolvedZone,
  type VerifyResult,
} from "./types";

const TAG = "DomeneshopAdapter";
const BASE_URL = "https://api.domeneshop.no/v0";

const credentialsSchema = z.object({
  token: z.string().min(4),
  secret: z.string().min(4),
});
type Creds = z.infer<typeof credentialsSchema>;

interface DsDomain {
  id: number;
  domain: string;
  expiry_date: string;
  status: string;
  services?: { dns?: boolean };
}

interface DsDnsRecord {
  id: number;
  host: string;
  ttl: number;
  type: DnsRecordType;
  data: string;
  priority?: string;
}

function parseCreds(creds: unknown): Creds {
  const parsed = credentialsSchema.safeParse(creds);
  if (!parsed.success) {
    throw new DomainProviderError("Ugyldige Domeneshop-credentials", 400, parsed.error.format());
  }
  return parsed.data;
}

async function call<T>(creds: Creds, method: "GET" | "POST" | "PUT" | "DELETE", path: string, body?: unknown): Promise<T> {
  const auth = `Basic ${Buffer.from(`${creds.token}:${creds.secret}`).toString("base64")}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await fetch(`${BASE_URL}${path}`, {
      method,
      headers: {
        Authorization: auth,
        Accept: "application/json",
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    if (res.status === 204) return undefined as T;
    const text = await res.text();
    let parsed: unknown = null;
    if (text) { try { parsed = JSON.parse(text); } catch { parsed = text; } }
    if (!res.ok) {
      const msg = typeof parsed === "object" && parsed && "help" in parsed
        ? String((parsed as { help: unknown }).help)
        : `Domeneshop returnerte ${res.status}`;
      throw new DomainProviderError(msg, res.status, parsed);
    }
    return parsed as T;
  } catch (err: unknown) {
    if (err instanceof DomainProviderError) throw err;
    if ((err as { name?: string }).name === "AbortError") {
      throw new DomainProviderError("Domeneshop timed out etter 15s", 504);
    }
    throw new DomainProviderError(`Nettverksfeil mot Domeneshop: ${String(err)}`, 502);
  } finally {
    clearTimeout(timer);
  }
}

async function listRawDomains(creds: Creds): Promise<DsDomain[]> {
  return call<DsDomain[]>(creds, "GET", "/domains");
}

export const domeneshopAdapter: DomainProviderAdapter = {
  id: "domeneshop",
  label: "Domeneshop",
  description: "Norsk registrar og DNS-host. Krever API-token + secret fra https://www.domeneshop.no/admin?view=api.",
  credentialsSchema,
  credentialFields: [
    { key: "token", label: "API-token", type: "text", placeholder: "Generert i Domeneshop admin" },
    { key: "secret", label: "API-secret", type: "password" },
  ],

  async verify(rawCreds): Promise<VerifyResult> {
    const creds = parseCreds(rawCreds);
    try {
      const domains = await listRawDomains(creds);
      return { ok: true, message: `Koblet til Domeneshop med ${domains.length} domene${domains.length === 1 ? "" : "r"}.` };
    } catch (err: unknown) {
      const msg = err instanceof DomainProviderError ? err.message : String(err);
      return { ok: false, message: msg };
    }
  },

  async listDomains(rawCreds): Promise<DomainSummary[]> {
    const creds = parseCreds(rawCreds);
    const raw = await listRawDomains(creds);
    return raw.map((d) => ({
      domain: d.domain,
      dnsActive: d.services?.dns ?? false,
      expiryDate: d.expiry_date,
      externalId: d.id,
    }));
  },

  async resolveZone(fqdn, rawCreds): Promise<ResolvedZone | null> {
    const creds = parseCreds(rawCreds);
    const domains = await listRawDomains(creds);
    const match = suffixMatch(fqdn, domains.map((d) => d.domain));
    if (!match) return null;
    const ds = domains.find((d) => d.domain.toLowerCase() === match.zone)!;
    return {
      zone: ds.domain,
      host: match.host,
      zoneId: String(ds.id),
      dnsActive: ds.services?.dns ?? false,
    };
  },

  async applyDnsRecords(fqdn, records, rawCreds): Promise<ApplyDnsResult> {
    const creds = parseCreds(rawCreds);
    const zone = await this.resolveZone(fqdn, creds);
    if (!zone) {
      throw new DomainProviderError(`Fant ingen Domeneshop-sone som matcher «${fqdn}».`, 404);
    }
    if (!zone.dnsActive) {
      throw new DomainProviderError(`Domeneshop håndterer ikke DNS for «${zone.zone}». Aktiver DNS hos Domeneshop først.`, 409);
    }
    const zoneId = Number(zone.zoneId);
    const existing = await call<DsDnsRecord[]>(creds, "GET", `/domains/${zoneId}/dns`);
    const out: ApplyDnsResult["records"] = [];
    for (const r of records) {
      const host = (r.host && r.host.length > 0) ? r.host : zone.host;
      const match = existing.find((e) => e.host === host && e.type === r.type);
      if (match && match.data === r.data) {
        out.push({ host, type: r.type, data: r.data, action: "unchanged" });
        continue;
      }
      const body = {
        host: host || "@",
        type: r.type,
        data: r.data,
        ttl: typeof r.ttl === "number" && r.ttl > 0 ? r.ttl : 3600,
        ...(r.priority !== undefined ? { priority: String(r.priority) } : {}),
      };
      if (match) {
        await call(creds, "PUT", `/domains/${zoneId}/dns/${match.id}`, body);
        out.push({ host, type: r.type, data: r.data, action: "updated" });
      } else {
        await call(creds, "POST", `/domains/${zoneId}/dns`, body);
        out.push({ host, type: r.type, data: r.data, action: "created" });
      }
    }
    logger.info(TAG, `apply zone=${zone.zone} count=${out.length}`);
    return { ok: true, zone: zone.zone, records: out };
  },

  // -------------------------------------------------------------------
  // Task #2581 — Per-record CRUD.
  // `zoneRef` = Domeneshop domain-id (numerisk string).
  // -------------------------------------------------------------------
  async listDnsRecords(zoneRef, rawCreds): Promise<DnsRecord[]> {
    const creds = parseCreds(rawCreds);
    const zoneId = Number(zoneRef);
    if (!Number.isFinite(zoneId)) throw new DomainProviderError(`Ugyldig Domeneshop sone-id: ${zoneRef}`, 400);
    const raw = await call<DsDnsRecord[]>(creds, "GET", `/domains/${zoneId}/dns`);
    return raw.map((r) => ({
      id: String(r.id),
      host: r.host,
      type: r.type,
      data: r.data,
      ttl: r.ttl,
      priority: r.priority !== undefined ? Number(r.priority) : undefined,
    }));
  },

  async createDnsRecord(zoneRef, input, rawCreds): Promise<DnsRecord> {
    const creds = parseCreds(rawCreds);
    const zoneId = Number(zoneRef);
    if (!Number.isFinite(zoneId)) throw new DomainProviderError(`Ugyldig Domeneshop sone-id: ${zoneRef}`, 400);
    const body = {
      host: input.host || "@",
      type: input.type,
      data: input.data,
      ttl: typeof input.ttl === "number" && input.ttl > 0 ? input.ttl : 3600,
      ...(input.priority !== undefined ? { priority: String(input.priority) } : {}),
    };
    const created = await call<{ id?: number } | void>(creds, "POST", `/domains/${zoneId}/dns`, body);
    const id = created && typeof created === "object" && "id" in created ? created.id : undefined;
    return {
      id: id !== undefined ? String(id) : `${body.host}:${body.type}`,
      host: body.host,
      type: body.type,
      data: body.data,
      ttl: body.ttl,
      priority: input.priority,
    };
  },

  async updateDnsRecord(zoneRef, recordId, input, rawCreds): Promise<DnsRecord> {
    const creds = parseCreds(rawCreds);
    const zoneId = Number(zoneRef);
    const rid = Number(recordId);
    if (!Number.isFinite(zoneId) || !Number.isFinite(rid)) {
      throw new DomainProviderError(`Ugyldig Domeneshop id`, 400);
    }
    const body = {
      host: input.host || "@",
      type: input.type,
      data: input.data,
      ttl: typeof input.ttl === "number" && input.ttl > 0 ? input.ttl : 3600,
      ...(input.priority !== undefined ? { priority: String(input.priority) } : {}),
    };
    await call(creds, "PUT", `/domains/${zoneId}/dns/${rid}`, body);
    return { id: recordId, host: body.host, type: body.type, data: body.data, ttl: body.ttl, priority: input.priority };
  },

  async deleteDnsRecord(zoneRef, recordId, rawCreds): Promise<void> {
    const creds = parseCreds(rawCreds);
    const zoneId = Number(zoneRef);
    const rid = Number(recordId);
    if (!Number.isFinite(zoneId) || !Number.isFinite(rid)) {
      throw new DomainProviderError(`Ugyldig Domeneshop id`, 400);
    }
    await call(creds, "DELETE", `/domains/${zoneId}/dns/${rid}`);
    logger.info(TAG, `delete zoneId=${zoneId} recordId=${rid}`);
  },
};
