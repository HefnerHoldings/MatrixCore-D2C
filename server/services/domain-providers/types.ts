// Task #2558 — Domain Provider-adapter-interface.
//
// Hver adapter implementerer denne kontrakten for å la admin styre DNS
// hos sin foretrukne registrar/DNS-provider direkte fra MatrixCORE.

import type { z } from "zod";

export type DomainProviderKind = "domeneshop" | "cloudflare" | "godaddy";

export type DnsRecordType = "A" | "AAAA" | "CNAME" | "MX" | "TXT" | "SRV" | "NS" | "CAA";

export interface DnsRecordInput {
  /** Host relativt til sonen ("@" for sonen selv, "www", "butikk"). */
  host: string;
  type: DnsRecordType;
  data: string;
  ttl?: number;
  /** For MX/SRV. */
  priority?: number;
}

export interface DomainSummary {
  /** Domenenavnet, f.eks. "dittfirma.no". */
  domain: string;
  /** Hvorvidt providerens nameservers er aktive for sonen. */
  dnsActive: boolean;
  /** Utløpsdato hvis tilgjengelig (ISO-string). */
  expiryDate?: string | null;
  /** Provider-spesifikk intern id (kan brukes ved POST/PUT senere). */
  externalId?: string | number;
}

export interface ResolvedZone {
  /** Sone-navnet, f.eks. "dittfirma.no". */
  zone: string;
  /** Host-delen relativt til sonen, f.eks. "butikk" for "butikk.dittfirma.no". */
  host: string;
  /** Provider-spesifikk sone-id (Cloudflare zone-id, Domeneshop domain-id). */
  zoneId: string;
  dnsActive: boolean;
}

export type ApplyAction = "created" | "updated" | "unchanged";

export interface ApplyDnsResult {
  ok: true;
  zone: string;
  records: Array<{
    host: string;
    type: DnsRecordType;
    data: string;
    action: ApplyAction;
  }>;
}

export interface VerifyResult {
  ok: boolean;
  /** Menneskelig melding (suksess: "Koblet til konto X med Y domener"). */
  message: string;
}

/** Task #2581 — Full DNS-record som returneres fra `listDnsRecords`.
 *  `host` er host-suffix relativt til sonen ("@" = sonen selv).
 *  `id` er provider-spesifikk record-id (string for kompatibilitet på tvers). */
export interface DnsRecord {
  id: string;
  host: string;
  type: DnsRecordType;
  data: string;
  ttl: number;
  priority?: number;
}

export interface DomainProviderAdapter {
  readonly id: DomainProviderKind;
  /** Menneskelig navn vist i UI. */
  readonly label: string;
  /** Kort hjelp-tekst i admin-form. */
  readonly description: string;
  /** Zod-schema som validerer credentials-blob ved opprettelse. */
  readonly credentialsSchema: z.ZodTypeAny;
  /** Felter UI skal rendre — keys må matche credentialsSchema. */
  readonly credentialFields: ReadonlyArray<{
    key: string;
    label: string;
    type: "text" | "password";
    placeholder?: string;
    help?: string;
  }>;

  verify(creds: unknown): Promise<VerifyResult>;
  listDomains(creds: unknown): Promise<DomainSummary[]>;
  resolveZone(fqdn: string, creds: unknown): Promise<ResolvedZone | null>;
  applyDnsRecords(fqdn: string, records: DnsRecordInput[], creds: unknown): Promise<ApplyDnsResult>;

  // Task #2581 — Per-record CRUD for full DNS-administrasjon.
  // `zoneRef` er provider-spesifikk sone-referanse (Domeneshop domain-id,
  // Cloudflare zone-id, GoDaddy domain-navn).
  listDnsRecords(zoneRef: string, creds: unknown): Promise<DnsRecord[]>;
  createDnsRecord(zoneRef: string, input: DnsRecordInput, creds: unknown): Promise<DnsRecord>;
  updateDnsRecord(zoneRef: string, recordId: string, input: DnsRecordInput, creds: unknown): Promise<DnsRecord>;
  deleteDnsRecord(zoneRef: string, recordId: string, creds: unknown): Promise<void>;
}

/** Standardisert feil fra adaptere — wrappet til HTTP-status av route-laget. */
export class DomainProviderError extends Error {
  constructor(message: string, public status: number = 502, public body?: unknown) {
    super(message);
    this.name = "DomainProviderError";
  }
}

/** Resolves "butikk.dittfirma.no" + ["dittfirma.no", "annet.no"] → host="butikk" zone="dittfirma.no".
 *  Greedy lengste-suffix-match. Brukes av flere adaptere. */
export function suffixMatch(fqdn: string, zones: string[]): { zone: string; host: string } | null {
  const target = fqdn.toLowerCase().replace(/\.$/, "").trim();
  if (!target) return null;
  let best: { zone: string; host: string } | null = null;
  for (const z of zones) {
    const zone = z.toLowerCase();
    if (target === zone) {
      if (!best || zone.length > best.zone.length) best = { zone, host: "@" };
      continue;
    }
    if (target.endsWith(`.${zone}`)) {
      const host = target.slice(0, -1 - zone.length);
      if (!best || zone.length > best.zone.length) best = { zone, host };
    }
  }
  return best;
}
