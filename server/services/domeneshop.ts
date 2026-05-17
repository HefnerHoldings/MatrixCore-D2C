// Task #2557 — Domeneshop REST API-klient.
//
// Phase 1: globale credentials fra `DOMENESHOP_TOKEN` + `DOMENESHOP_SECRET`
// (Hefner Holdings sin egen Domeneshop-konto). Per-tenant credentials i
// `connector_secrets` kommer i Phase 2 (følger Tripletex-mønsteret).
//
// API-dokumentasjon: https://api.domeneshop.no/docs/
// Autentisering: HTTP Basic Auth (username=token, password=secret).
//
// SSRF: URL er hardkodet til `api.domeneshop.no` — ingen brukerstyrt host,
// så ingen SSRF-vern nødvendig.

import { logger } from "../logger";

const TAG = "Domeneshop";
const BASE_URL = "https://api.domeneshop.no/v0";

export interface DomeneshopDomain {
  id: number;
  domain: string;
  expiry_date: string;
  registered_date?: string;
  renew?: boolean;
  registrant?: string;
  status: string;
  nameservers?: string[];
  services?: {
    registrar?: boolean;
    dns?: boolean;
    email?: boolean;
    webhotel?: string;
  };
}

export interface DomeneshopDnsRecord {
  id: number;
  host: string; // f.eks. "@", "www", "butikk"
  ttl: number;
  type: "A" | "AAAA" | "CNAME" | "MX" | "TXT" | "SRV" | "ALIAS" | "NS" | "CAA";
  data: string;
  priority?: string; // for MX/SRV
}

export interface DomeneshopDnsRecordInput {
  host: string;
  type: DomeneshopDnsRecord["type"];
  data: string;
  ttl?: number;
  priority?: string;
}

export class DomeneshopError extends Error {
  constructor(
    message: string,
    public status: number,
    public body?: unknown,
  ) {
    super(message);
    this.name = "DomeneshopError";
  }
}

/** True hvis globale credentials er satt. */
export function isDomeneshopConfigured(): boolean {
  return Boolean(process.env.DOMENESHOP_TOKEN && process.env.DOMENESHOP_SECRET);
}

function authHeader(): string {
  const token = process.env.DOMENESHOP_TOKEN;
  const secret = process.env.DOMENESHOP_SECRET;
  if (!token || !secret) {
    throw new DomeneshopError(
      "Domeneshop er ikke konfigurert. Sett DOMENESHOP_TOKEN og DOMENESHOP_SECRET.",
      503,
    );
  }
  const creds = Buffer.from(`${token}:${secret}`).toString("base64");
  return `Basic ${creds}`;
}

async function call<T>(
  method: "GET" | "POST" | "PUT" | "DELETE",
  path: string,
  body?: unknown,
): Promise<T> {
  const url = `${BASE_URL}${path}`;
  const init: RequestInit = {
    method,
    headers: {
      Authorization: authHeader(),
      Accept: "application/json",
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
  };
  if (body !== undefined) init.body = JSON.stringify(body);

  // 15s timeout for å unngå at admin-UI henger ved nettverksproblemer.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  init.signal = controller.signal;

  let res: Response;
  try {
    res = await fetch(url, init);
  } catch (err: unknown) {
    if ((err as { name?: string }).name === "AbortError") {
      throw new DomeneshopError("Domeneshop API timed out etter 15s", 504);
    }
    throw new DomeneshopError(`Nettverksfeil mot Domeneshop: ${String(err)}`, 502);
  } finally {
    clearTimeout(timer);
  }

  // Domeneshop returnerer 204 ved DELETE.
  if (res.status === 204) return undefined as T;

  let parsed: unknown = null;
  const text = await res.text();
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = text;
    }
  }

  if (!res.ok) {
    logger.warn(TAG, `${method} ${path} → ${res.status}`, { body: parsed });
    const msg = typeof parsed === "object" && parsed && "help" in parsed
      ? String((parsed as { help: unknown }).help)
      : `Domeneshop returnerte ${res.status}`;
    throw new DomeneshopError(msg, res.status, parsed);
  }

  return parsed as T;
}

/** Hent alle domener på kontoen. */
export function listDomains(): Promise<DomeneshopDomain[]> {
  return call<DomeneshopDomain[]>("GET", "/domains");
}

/** Hent DNS-poster for et domene. */
export function listDnsRecords(domainId: number): Promise<DomeneshopDnsRecord[]> {
  return call<DomeneshopDnsRecord[]>("GET", `/domains/${domainId}/dns`);
}

/** Opprett ny DNS-post. Returnerer Location-header / record-id ved suksess. */
export function createDnsRecord(
  domainId: number,
  record: DomeneshopDnsRecordInput,
): Promise<{ id?: number } | void> {
  return call<{ id?: number } | void>("POST", `/domains/${domainId}/dns`, normalizeRecord(record));
}

/** Oppdater eksisterende DNS-post. */
export function updateDnsRecord(
  domainId: number,
  recordId: number,
  record: DomeneshopDnsRecordInput,
): Promise<void> {
  return call<void>("PUT", `/domains/${domainId}/dns/${recordId}`, normalizeRecord(record));
}

/** Slett DNS-post. */
export function deleteDnsRecord(domainId: number, recordId: number): Promise<void> {
  return call<void>("DELETE", `/domains/${domainId}/dns/${recordId}`);
}

function normalizeRecord(r: DomeneshopDnsRecordInput): DomeneshopDnsRecordInput {
  return {
    host: r.host || "@",
    type: r.type,
    data: r.data,
    ttl: typeof r.ttl === "number" && r.ttl > 0 ? r.ttl : 3600,
    ...(r.priority ? { priority: r.priority } : {}),
  };
}

// ---------------------------------------------------------------------------
// Hjelpefunksjoner for å mappe et fullt domene (f.eks. "butikk.dittfirma.no")
// til (zone, host) ved å matche mot listen over kontoens domener.
// ---------------------------------------------------------------------------

/**
 * Finn domenet på kontoen som er suffix av `fqdn`, og returner host-delen.
 * `butikk.dittfirma.no` matchet mot zone `dittfirma.no` → host `butikk`.
 * `dittfirma.no` matchet mot samme zone → host `@`.
 *
 * Velger lengste matching zone (greedy) hvis flere passer.
 */
export function resolveZone(
  fqdn: string,
  domains: DomeneshopDomain[],
): { domain: DomeneshopDomain; host: string } | null {
  const target = fqdn.toLowerCase().replace(/\.$/, "").trim();
  if (!target) return null;

  let best: { domain: DomeneshopDomain; host: string } | null = null;
  for (const d of domains) {
    const zone = d.domain.toLowerCase();
    if (target === zone) {
      const candidate = { domain: d, host: "@" };
      if (!best || zone.length > best.domain.domain.length) best = candidate;
      continue;
    }
    if (target.endsWith(`.${zone}`)) {
      const host = target.slice(0, -1 - zone.length);
      const candidate = { domain: d, host };
      if (!best || zone.length > best.domain.domain.length) best = candidate;
    }
  }
  return best;
}

export interface ApplyDnsResult {
  ok: boolean;
  zone: string;
  records: Array<{
    host: string;
    type: DomeneshopDnsRecord["type"];
    data: string;
    action: "created" | "updated" | "unchanged";
    recordId?: number;
  }>;
}

/**
 * Idempotent upsert: for hver (host, type) — hvis record med samme data
 * finnes → "unchanged", hvis samme (host,type) men annen data → PUT,
 * ellers POST.
 */
export async function applyDnsRecords(
  domainId: number,
  zone: string,
  records: DomeneshopDnsRecordInput[],
): Promise<ApplyDnsResult> {
  const existing = await listDnsRecords(domainId);
  const out: ApplyDnsResult["records"] = [];

  for (const r of records) {
    const host = r.host || "@";
    const match = existing.find((e) => e.host === host && e.type === r.type);
    if (match && match.data === r.data) {
      out.push({ host, type: r.type, data: r.data, action: "unchanged", recordId: match.id });
      continue;
    }
    if (match) {
      await updateDnsRecord(domainId, match.id, r);
      out.push({ host, type: r.type, data: r.data, action: "updated", recordId: match.id });
    } else {
      const created = await createDnsRecord(domainId, r);
      const newId = created && typeof created === "object" && "id" in created
        ? (created as { id?: number }).id
        : undefined;
      out.push({ host, type: r.type, data: r.data, action: "created", recordId: newId });
    }
  }

  logger.info(TAG, `applyDnsRecords zone=${zone} count=${out.length}`);
  return { ok: true, zone, records: out };
}
