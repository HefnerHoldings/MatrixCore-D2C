// Task #2558 — Cloudflare DNS-adapter.
//
// Autentisering: Bearer API-token (https://dash.cloudflare.com/profile/api-tokens).
// Anbefalt rolle: «Edit zone DNS» for de aktuelle sonene.
//
// API: https://developers.cloudflare.com/api/operations/dns-records-for-a-zone-list-dns-records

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

const TAG = "CloudflareAdapter";
const BASE_URL = "https://api.cloudflare.com/client/v4";

const credentialsSchema = z.object({
  apiToken: z.string().min(20),
});
type Creds = z.infer<typeof credentialsSchema>;

interface CfZone { id: string; name: string; status: string; }
interface CfDnsRecord { id: string; type: string; name: string; content: string; ttl: number; priority?: number; }
interface CfResponse<T> {
  success: boolean;
  errors?: Array<{ code: number; message: string }>;
  result: T;
  result_info?: { page: number; per_page: number; total_count: number; total_pages: number };
}

function parseCreds(creds: unknown): Creds {
  const p = credentialsSchema.safeParse(creds);
  if (!p.success) throw new DomainProviderError("Ugyldige Cloudflare-credentials", 400, p.error.format());
  return p.data;
}

async function call<T>(creds: Creds, method: "GET" | "POST" | "PUT" | "DELETE", path: string, body?: unknown): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await fetch(`${BASE_URL}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${creds.apiToken}`,
        Accept: "application/json",
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    const text = await res.text();
    let parsed: CfResponse<T> | null = null;
    try { parsed = text ? JSON.parse(text) as CfResponse<T> : null; } catch { /* noop */ }
    if (!res.ok || !parsed || !parsed.success) {
      const msg = parsed?.errors?.[0]?.message ?? `Cloudflare returnerte ${res.status}`;
      throw new DomainProviderError(msg, res.status || 502, parsed ?? text);
    }
    return parsed.result;
  } catch (err: unknown) {
    if (err instanceof DomainProviderError) throw err;
    if ((err as { name?: string }).name === "AbortError") {
      throw new DomainProviderError("Cloudflare timed out etter 15s", 504);
    }
    throw new DomainProviderError(`Nettverksfeil mot Cloudflare: ${String(err)}`, 502);
  } finally {
    clearTimeout(timer);
  }
}

async function listAllZones(creds: Creds): Promise<CfZone[]> {
  // Cloudflare paginerer — vi henter inntil 1000 soner (50 sider á 50).
  // Større kontoer kan utvides senere.
  const out: CfZone[] = [];
  let page = 1;
  for (;;) {
    const res = await fetch(`${BASE_URL}/zones?per_page=50&page=${page}`, {
      headers: { Authorization: `Bearer ${creds.apiToken}`, Accept: "application/json" },
    });
    const json = await res.json() as CfResponse<CfZone[]>;
    if (!res.ok || !json.success) {
      throw new DomainProviderError(json.errors?.[0]?.message ?? `Cloudflare returnerte ${res.status}`, res.status || 502);
    }
    out.push(...json.result);
    const info = json.result_info;
    if (!info || page >= info.total_pages || out.length >= 1000) break;
    page += 1;
  }
  return out;
}

export const cloudflareAdapter: DomainProviderAdapter = {
  id: "cloudflare",
  label: "Cloudflare",
  description: "Cloudflare DNS. Krever en API-token med «Edit zone DNS»-rolle for sonene du vil styre.",
  credentialsSchema,
  credentialFields: [
    {
      key: "apiToken",
      label: "API-token",
      type: "password",
      placeholder: "cf_…",
      help: "Generer i Cloudflare → My Profile → API Tokens. Velg malen «Edit zone DNS».",
    },
  ],

  async verify(rawCreds): Promise<VerifyResult> {
    const creds = parseCreds(rawCreds);
    try {
      // /user/tokens/verify er lett-vekts og krever ingen sone-rettighet.
      await call<{ status: string }>(creds, "GET", "/user/tokens/verify");
      const zones = await listAllZones(creds);
      return { ok: true, message: `Token gyldig. Ser ${zones.length} sone${zones.length === 1 ? "" : "r"}.` };
    } catch (err: unknown) {
      const msg = err instanceof DomainProviderError ? err.message : String(err);
      return { ok: false, message: msg };
    }
  },

  async listDomains(rawCreds): Promise<DomainSummary[]> {
    const creds = parseCreds(rawCreds);
    const zones = await listAllZones(creds);
    return zones.map((z) => ({
      domain: z.name,
      dnsActive: z.status === "active",
      externalId: z.id,
    }));
  },

  async resolveZone(fqdn, rawCreds): Promise<ResolvedZone | null> {
    const creds = parseCreds(rawCreds);
    const zones = await listAllZones(creds);
    const match = suffixMatch(fqdn, zones.map((z) => z.name));
    if (!match) return null;
    const z = zones.find((x) => x.name.toLowerCase() === match.zone)!;
    return { zone: z.name, host: match.host, zoneId: z.id, dnsActive: z.status === "active" };
  },

  async applyDnsRecords(fqdn, records, rawCreds): Promise<ApplyDnsResult> {
    const creds = parseCreds(rawCreds);
    const zone = await this.resolveZone(fqdn, creds);
    if (!zone) throw new DomainProviderError(`Fant ingen Cloudflare-sone som matcher «${fqdn}».`, 404);

    // Cloudflare bruker fullt navn ("butikk.dittfirma.no") for records,
    // ikke host-suffix. Vi konverterer.
    const fullName = (host: string) => host === "@" ? zone.zone : `${host}.${zone.zone}`;

    const existing = await call<CfDnsRecord[]>(creds, "GET", `/zones/${zone.zoneId}/dns_records?per_page=200`);
    const out: ApplyDnsResult["records"] = [];

    for (const r of records) {
      const host = (r.host && r.host.length > 0) ? r.host : zone.host;
      const name = fullName(host);
      const match = existing.find((e) => e.name.toLowerCase() === name.toLowerCase() && e.type === r.type);

      if (match && match.content === r.data) {
        out.push({ host, type: r.type, data: r.data, action: "unchanged" });
        continue;
      }
      const body = {
        type: r.type,
        name,
        content: r.data,
        ttl: typeof r.ttl === "number" && r.ttl > 0 ? r.ttl : 3600,
        ...(r.priority !== undefined ? { priority: r.priority } : {}),
      };
      if (match) {
        await call(creds, "PUT", `/zones/${zone.zoneId}/dns_records/${match.id}`, body);
        out.push({ host, type: r.type, data: r.data, action: "updated" });
      } else {
        await call(creds, "POST", `/zones/${zone.zoneId}/dns_records`, body);
        out.push({ host, type: r.type, data: r.data, action: "created" });
      }
    }
    logger.info(TAG, `apply zone=${zone.zone} count=${out.length}`);
    return { ok: true, zone: zone.zone, records: out };
  },

  // -------------------------------------------------------------------
  // Task #2581 — Per-record CRUD. `zoneRef` = Cloudflare zone-id.
  // Cloudflare bruker fullt navn ("butikk.dittfirma.no") som `name` —
  // vi konverterer mellom det og host-suffix-konvensjonen vår.
  // -------------------------------------------------------------------
  async listDnsRecords(zoneRef, rawCreds): Promise<DnsRecord[]> {
    const creds = parseCreds(rawCreds);
    const zones = await listAllZones(creds);
    const zone = zones.find((z) => z.id === zoneRef);
    if (!zone) throw new DomainProviderError(`Fant ikke Cloudflare-sone ${zoneRef}`, 404);
    const zoneName = zone.name.toLowerCase();
    const all: CfDnsRecord[] = [];
    let page = 1;
    for (;;) {
      const batch = await call<CfDnsRecord[]>(creds, "GET", `/zones/${zoneRef}/dns_records?per_page=100&page=${page}`);
      all.push(...batch);
      if (batch.length < 100 || page >= 50) break;
      page += 1;
    }
    return all.map((r) => {
      const name = r.name.toLowerCase();
      const host = name === zoneName ? "@" : name.endsWith(`.${zoneName}`) ? name.slice(0, -1 - zoneName.length) : name;
      return { id: r.id, host, type: r.type as DnsRecordType, data: r.content, ttl: r.ttl, priority: r.priority };
    });
  },

  async createDnsRecord(zoneRef, input, rawCreds): Promise<DnsRecord> {
    const creds = parseCreds(rawCreds);
    const zones = await listAllZones(creds);
    const zone = zones.find((z) => z.id === zoneRef);
    if (!zone) throw new DomainProviderError(`Fant ikke Cloudflare-sone ${zoneRef}`, 404);
    const host = input.host || "@";
    const name = host === "@" ? zone.name : `${host}.${zone.name}`;
    const body = {
      type: input.type,
      name,
      content: input.data,
      ttl: typeof input.ttl === "number" && input.ttl > 0 ? input.ttl : 3600,
      ...(input.priority !== undefined ? { priority: input.priority } : {}),
    };
    const created = await call<CfDnsRecord>(creds, "POST", `/zones/${zoneRef}/dns_records`, body);
    return { id: created.id, host, type: input.type, data: input.data, ttl: body.ttl, priority: input.priority };
  },

  async updateDnsRecord(zoneRef, recordId, input, rawCreds): Promise<DnsRecord> {
    const creds = parseCreds(rawCreds);
    const zones = await listAllZones(creds);
    const zone = zones.find((z) => z.id === zoneRef);
    if (!zone) throw new DomainProviderError(`Fant ikke Cloudflare-sone ${zoneRef}`, 404);
    const host = input.host || "@";
    const name = host === "@" ? zone.name : `${host}.${zone.name}`;
    const body = {
      type: input.type,
      name,
      content: input.data,
      ttl: typeof input.ttl === "number" && input.ttl > 0 ? input.ttl : 3600,
      ...(input.priority !== undefined ? { priority: input.priority } : {}),
    };
    const updated = await call<CfDnsRecord>(creds, "PUT", `/zones/${zoneRef}/dns_records/${recordId}`, body);
    return { id: updated.id, host, type: input.type, data: input.data, ttl: body.ttl, priority: input.priority };
  },

  async deleteDnsRecord(zoneRef, recordId, rawCreds): Promise<void> {
    const creds = parseCreds(rawCreds);
    await call(creds, "DELETE", `/zones/${zoneRef}/dns_records/${recordId}`);
    logger.info(TAG, `delete zone=${zoneRef} recordId=${recordId}`);
  },
};
