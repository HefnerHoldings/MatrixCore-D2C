// Task #2558 — GoDaddy DNS-adapter.
//
// Autentisering: `Authorization: sso-key <KEY>:<SECRET>`.
// Hent nøkler i GoDaddy → Account → API Keys (Production).
//
// VIKTIG: GoDaddy begrenset API-tilgang i april 2024. Kun kontoer med
// minst 10 domener ELLER ≥1000 USD/år har lov til å bruke endepunktene
// for å lese/skrive DNS. Mindre kontoer får 403 "Authenticated user is
// not allowed access". Vi videreformidler denne meldingen ufiltrert til
// admin slik at de skjønner at det handler om GoDaddy-kontoens nivå.
//
// API: https://developer.godaddy.com/doc/endpoint/domains

import { z } from "zod";
import { logger } from "../../logger";
import {
  DomainProviderError,
  suffixMatch,
  type ApplyDnsResult,
  type DnsRecord,
  type DnsRecordType,
  type DomainProviderAdapter,
  type DomainSummary,
  type ResolvedZone,
  type VerifyResult,
} from "./types";

const TAG = "GoDaddyAdapter";
const BASE_URL = "https://api.godaddy.com";

const credentialsSchema = z.object({
  apiKey: z.string().min(8),
  apiSecret: z.string().min(8),
});
type Creds = z.infer<typeof credentialsSchema>;

interface GdDomain { domain: string; status: string; expires?: string; }
interface GdDnsRecord { type: string; name: string; data: string; ttl: number; priority?: number; }

function parseCreds(creds: unknown): Creds {
  const p = credentialsSchema.safeParse(creds);
  if (!p.success) throw new DomainProviderError("Ugyldige GoDaddy-credentials", 400, p.error.format());
  return p.data;
}

async function call<T>(creds: Creds, method: "GET" | "POST" | "PUT" | "DELETE", path: string, body?: unknown): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await fetch(`${BASE_URL}${path}`, {
      method,
      headers: {
        Authorization: `sso-key ${creds.apiKey}:${creds.apiSecret}`,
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
      const msg = typeof parsed === "object" && parsed && parsed !== null && "message" in parsed
        ? String((parsed as { message: unknown }).message)
        : `GoDaddy returnerte ${res.status}`;
      throw new DomainProviderError(msg, res.status, parsed);
    }
    return parsed as T;
  } catch (err: unknown) {
    if (err instanceof DomainProviderError) throw err;
    if ((err as { name?: string }).name === "AbortError") {
      throw new DomainProviderError("GoDaddy timed out etter 15s", 504);
    }
    throw new DomainProviderError(`Nettverksfeil mot GoDaddy: ${String(err)}`, 502);
  } finally {
    clearTimeout(timer);
  }
}

async function listRawDomains(creds: Creds): Promise<GdDomain[]> {
  return call<GdDomain[]>(creds, "GET", "/v1/domains?statuses=ACTIVE&limit=1000");
}

export const godaddyAdapter: DomainProviderAdapter = {
  id: "godaddy",
  label: "GoDaddy",
  description:
    "GoDaddy DNS. Krever API-key + secret fra developer.godaddy.com (Production). " +
    "Merk: GoDaddy åpner kun API-et for kontoer med ≥10 domener eller ≥1000 USD/år.",
  credentialsSchema,
  credentialFields: [
    { key: "apiKey", label: "API key", type: "text" },
    { key: "apiSecret", label: "API secret", type: "password" },
  ],

  async verify(rawCreds): Promise<VerifyResult> {
    const creds = parseCreds(rawCreds);
    try {
      const domains = await listRawDomains(creds);
      return { ok: true, message: `Koblet til GoDaddy med ${domains.length} aktive domene${domains.length === 1 ? "" : "r"}.` };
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
      dnsActive: d.status === "ACTIVE",
      expiryDate: d.expires ?? null,
    }));
  },

  async resolveZone(fqdn, rawCreds): Promise<ResolvedZone | null> {
    const creds = parseCreds(rawCreds);
    const domains = await listRawDomains(creds);
    const match = suffixMatch(fqdn, domains.map((d) => d.domain));
    if (!match) return null;
    const d = domains.find((x) => x.domain.toLowerCase() === match.zone)!;
    return { zone: d.domain, host: match.host, zoneId: d.domain, dnsActive: d.status === "ACTIVE" };
  },

  async applyDnsRecords(fqdn, records, rawCreds): Promise<ApplyDnsResult> {
    const creds = parseCreds(rawCreds);
    const zone = await this.resolveZone(fqdn, creds);
    if (!zone) throw new DomainProviderError(`Fant ingen GoDaddy-sone som matcher «${fqdn}».`, 404);

    // GoDaddy bruker host-suffix (samme konvensjon som Domeneshop): "@" for sonen, "butikk" for "butikk.dittfirma.no".
    const out: ApplyDnsResult["records"] = [];
    const existing = await call<GdDnsRecord[]>(creds, "GET", `/v1/domains/${encodeURIComponent(zone.zone)}/records`);

    for (const r of records) {
      const host = (r.host && r.host.length > 0) ? r.host : zone.host;
      const match = existing.find((e) => e.name === host && e.type === r.type);
      if (match && match.data === r.data) {
        out.push({ host, type: r.type, data: r.data, action: "unchanged" });
        continue;
      }
      // GoDaddy: PUT erstatter ALLE records for (type, name) — vi sender én record.
      const body = [{
        data: r.data,
        ttl: typeof r.ttl === "number" && r.ttl >= 600 ? r.ttl : 3600,
        ...(r.priority !== undefined ? { priority: r.priority } : {}),
      }];
      await call(creds, "PUT",
        `/v1/domains/${encodeURIComponent(zone.zone)}/records/${r.type}/${encodeURIComponent(host)}`,
        body,
      );
      out.push({ host, type: r.type, data: r.data, action: match ? "updated" : "created" });
    }
    logger.info(TAG, `apply zone=${zone.zone} count=${out.length}`);
    return { ok: true, zone: zone.zone, records: out };
  },

  // -------------------------------------------------------------------
  // Task #2581 — Per-record CRUD. `zoneRef` = GoDaddy domain-navn.
  //
  // GoDaddy har INGEN stabile record-id-er — alle ruter er per (type, name).
  // Vi syntetiserer id som `${type}:${host}:${data}` så UI kan referere til
  // én rad. update/delete håndteres ved å hente alle records av (type, name),
  // bytte ut / fjerne den med matching data, og PUT/DELETE tilbake.
  // -------------------------------------------------------------------
  async listDnsRecords(zoneRef, rawCreds): Promise<DnsRecord[]> {
    const creds = parseCreds(rawCreds);
    const raw = await call<GdDnsRecord[]>(creds, "GET", `/v1/domains/${encodeURIComponent(zoneRef)}/records`);
    return raw.map((r) => ({
      id: `${r.type}:${r.name}:${r.data}`,
      host: r.name,
      type: r.type as DnsRecordType,
      data: r.data,
      ttl: r.ttl,
      priority: r.priority,
    }));
  },

  async createDnsRecord(zoneRef, input, rawCreds): Promise<DnsRecord> {
    const creds = parseCreds(rawCreds);
    const host = input.host || "@";
    const body = [{
      type: input.type,
      name: host,
      data: input.data,
      ttl: typeof input.ttl === "number" && input.ttl >= 600 ? input.ttl : 3600,
      ...(input.priority !== undefined ? { priority: input.priority } : {}),
    }];
    // PATCH legger til uten å overskrive eksisterende records på samme (type,name).
    await call(creds, "PATCH" as "POST", `/v1/domains/${encodeURIComponent(zoneRef)}/records`, body);
    return {
      id: `${input.type}:${host}:${input.data}`,
      host,
      type: input.type,
      data: input.data,
      ttl: body[0].ttl,
      priority: input.priority,
    };
  },

  async updateDnsRecord(zoneRef, recordId, input, rawCreds): Promise<DnsRecord> {
    const creds = parseCreds(rawCreds);
    // recordId-format: `${type}:${host}:${data}`. Vi bytter ut den ene raden.
    const parts = recordId.split(":");
    const [oldType, oldHost, ...rest] = parts;
    const oldData = rest.join(":");
    if (!oldType || !oldHost) throw new DomainProviderError(`Ugyldig GoDaddy record-id: ${recordId}`, 400);

    const all = await call<GdDnsRecord[]>(creds, "GET", `/v1/domains/${encodeURIComponent(zoneRef)}/records`);
    const sameTypeName = all.filter((r) => r.type === oldType && r.name === oldHost);
    const newHost = input.host || "@";
    const ttl = typeof input.ttl === "number" && input.ttl >= 600 ? input.ttl : 3600;

    if (oldType === input.type && oldHost === newHost) {
      // Bytter kun data — PUT erstatter alle records på (type, name) med ny liste.
      const replaced = sameTypeName.map((r) =>
        r.data === oldData
          ? { type: r.type, name: r.name, data: input.data, ttl, ...(input.priority !== undefined ? { priority: input.priority } : {}) }
          : { type: r.type, name: r.name, data: r.data, ttl: r.ttl, ...(r.priority !== undefined ? { priority: r.priority } : {}) },
      );
      await call(creds, "PUT",
        `/v1/domains/${encodeURIComponent(zoneRef)}/records/${input.type}/${encodeURIComponent(newHost)}`,
        replaced.map(({ name: _n, type: _t, ...rest2 }) => rest2),
      );
    } else {
      // Type/host endret — slett gammel data fra gammel (type,name) og legg til ny.
      const remaining = sameTypeName.filter((r) => r.data !== oldData);
      if (remaining.length > 0) {
        await call(creds, "PUT",
          `/v1/domains/${encodeURIComponent(zoneRef)}/records/${oldType}/${encodeURIComponent(oldHost)}`,
          remaining.map((r) => ({ data: r.data, ttl: r.ttl, ...(r.priority !== undefined ? { priority: r.priority } : {}) })),
        );
      } else {
        await call(creds, "DELETE", `/v1/domains/${encodeURIComponent(zoneRef)}/records/${oldType}/${encodeURIComponent(oldHost)}`);
      }
      const addBody = [{
        type: input.type, name: newHost, data: input.data, ttl,
        ...(input.priority !== undefined ? { priority: input.priority } : {}),
      }];
      await call(creds, "PATCH" as "POST", `/v1/domains/${encodeURIComponent(zoneRef)}/records`, addBody);
    }
    return { id: `${input.type}:${newHost}:${input.data}`, host: newHost, type: input.type, data: input.data, ttl, priority: input.priority };
  },

  async deleteDnsRecord(zoneRef, recordId, rawCreds): Promise<void> {
    const creds = parseCreds(rawCreds);
    const parts = recordId.split(":");
    const [type, host, ...rest] = parts;
    const data = rest.join(":");
    if (!type || !host) throw new DomainProviderError(`Ugyldig GoDaddy record-id: ${recordId}`, 400);

    const all = await call<GdDnsRecord[]>(creds, "GET", `/v1/domains/${encodeURIComponent(zoneRef)}/records`);
    const sameTypeName = all.filter((r) => r.type === type && r.name === host);
    const remaining = sameTypeName.filter((r) => r.data !== data);
    if (remaining.length === sameTypeName.length) {
      throw new DomainProviderError(`Fant ingen GoDaddy-record for ${type} ${host} med samme data`, 404);
    }
    if (remaining.length === 0) {
      await call(creds, "DELETE", `/v1/domains/${encodeURIComponent(zoneRef)}/records/${type}/${encodeURIComponent(host)}`);
    } else {
      await call(creds, "PUT",
        `/v1/domains/${encodeURIComponent(zoneRef)}/records/${type}/${encodeURIComponent(host)}`,
        remaining.map((r) => ({ data: r.data, ttl: r.ttl, ...(r.priority !== undefined ? { priority: r.priority } : {}) })),
      );
    }
    logger.info(TAG, `delete zone=${zoneRef} ${type}/${host}`);
  },
};

// Eksport for testing / framtidig bruk.
export type { Creds as GoDaddyCredentials };
// Skin to avoid unused-import warnings for DnsRecordType in some toolchains.
export type _GoDaddyRecord = { _t: DnsRecordType };
