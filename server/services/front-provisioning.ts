// Task #483 — Front-provisjonering: DNS-verifisering for custom domener +
// SSL-utstedelse (stub som registrerer i kø).
//
// DNS-verifisering bruker Node innebygd resolver. Vi gjør et "did the customer
// point this hostname at our infra?"-sjekk: enten via CNAME mot vår host, eller
// A-record mot vår IP. Hva som er "vår" finnes i env vars FRONT_TARGET_CNAME /
// FRONT_TARGET_IPS (kommaseparert). Mangler de, returnerer vi "pending" og lar
// admin se hvilke records vi forventer.
//
// SSL: vi har ikke en fullverdig ACME-klient på plass enda. I stedet
// registrerer denne stuben en jobb i `system_settings.ssl_issuance_queue`
// (jsonb-array) som en bakgrunns-cron eller manuell drifter kan plukke opp.
// Status på selve fronten er "verifying" mens den ligger i kø.

import dns from "node:dns/promises";
import { logger } from "../logger";
import { getSystemSetting, setSystemSetting } from "../storage/fronts";
import { setFrontSslStatus } from "../storage/fronts";

const TARGET_CNAME = (process.env.FRONT_TARGET_CNAME ?? "fronts.matrixcore.no").trim().toLowerCase();
const TARGET_IPS = (process.env.FRONT_TARGET_IPS ?? "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

export interface ExpectedDnsRecord {
  type: "CNAME" | "A";
  host: string;
  value: string;
}

export interface DomainVerificationResult {
  status: "verified" | "failed" | "pending";
  domain: string;
  expected: ExpectedDnsRecord[];
  found: { cname?: string[]; a?: string[] };
  reason?: string;
}

const VALID_HOSTNAME = /^(?=.{1,253}$)(?!-)[a-z0-9-]{1,63}(?<!-)(\.(?!-)[a-z0-9-]{1,63}(?<!-))+$/;

export function isValidHostname(value: string): boolean {
  return VALID_HOSTNAME.test(value.trim().toLowerCase());
}

export function expectedRecordsFor(domain: string): ExpectedDnsRecord[] {
  const host = domain.trim().toLowerCase();
  const records: ExpectedDnsRecord[] = [];
  if (TARGET_CNAME) {
    records.push({ type: "CNAME", host, value: TARGET_CNAME });
  }
  for (const ip of TARGET_IPS) {
    records.push({ type: "A", host, value: ip });
  }
  return records;
}

// Hovedfunksjonen — sjekk DNS for én custom-domene-konfigurasjon.
// Brukes både for `domain` (kunde-front) og `customAdminDomain` (hvit-merket admin).
export async function verifyDomainDns(domain: string): Promise<DomainVerificationResult> {
  const host = domain.trim().toLowerCase();
  if (!isValidHostname(host)) {
    return {
      status: "failed",
      domain: host,
      expected: expectedRecordsFor(host),
      found: {},
      reason: "Ugyldig domenenavn",
    };
  }

  const expected = expectedRecordsFor(host);

  let cname: string[] | undefined;
  let a: string[] | undefined;
  try {
    cname = await dns.resolveCname(host);
  } catch (err: unknown) {
    // ENOTFOUND/ENODATA er forventet hvis kunde ikke har CNAME — fall tilbake til A.
    cname = undefined;
  }
  try {
    a = await dns.resolve4(host);
  } catch (err: unknown) {
    a = undefined;
  }

  const found = { cname, a };

  // Match: CNAME peker mot TARGET_CNAME, eller A-record matcher én av TARGET_IPS.
  const cnameOk = TARGET_CNAME && cname?.some((c) => c.toLowerCase().replace(/\.$/, "") === TARGET_CNAME);
  const aOk = TARGET_IPS.length > 0 && a?.some((ip) => TARGET_IPS.includes(ip));

  if (cnameOk || aOk) {
    return { status: "verified", domain: host, expected, found };
  }

  // Hvis vi ikke har targets konfigurert, kan vi ikke bekrefte automatisk —
  // returner pending så admin ser hva som forventes.
  if (!TARGET_CNAME && TARGET_IPS.length === 0) {
    return {
      status: "pending",
      domain: host,
      expected,
      found,
      reason: "Mangler FRONT_TARGET_CNAME / FRONT_TARGET_IPS i konfig — kan ikke auto-verifisere",
    };
  }

  if (!cname && !a) {
    return {
      status: "failed",
      domain: host,
      expected,
      found,
      reason: "Fant ingen DNS-poster (CNAME/A) for domenet",
    };
  }

  return {
    status: "failed",
    domain: host,
    expected,
    found,
    reason: "DNS-postene peker ikke mot riktig vert",
  };
}

// SSL-utstedelse for et domene. Vi:
//  1. Setter sslStatus = "verifying" på fronten
//  2. Pusher en jobb-entry i system_settings.ssl_issuance_queue (jsonb-array)
// `ssl-issuance-worker.ts` plukker køen opp via scheduleren / drift-konsoll
// og snakker mot Let's Encrypt (ACME) for selve utstedelsen.
export const SSL_QUEUE_KEY = "ssl_issuance_queue";

// Status på en queue-entry mens den lever i system_settings.ssl_issuance_queue.
//  - queued     : ligger og venter på neste plukk
//  - processing : worker har den nå (krasj-trygg flag)
//  - failed     : siste forsøk feilet, men entry beholdes til den når MAX_ATTEMPTS
export type SslQueueEntryStatus = "queued" | "processing" | "failed";

export interface SslIssuanceQueueEntry {
  frontId: string;
  domain: string;
  kind: "front" | "admin";
  enqueuedAt: string;
  // Bookkeeping fra worker. Nye felt — gamle entries (uten dem) tolkes
  // som status="queued", attempts=0.
  attempts?: number;
  status?: SslQueueEntryStatus;
  lastAttemptAt?: string;
  lastError?: string;
}

export async function enqueueSslIssuance(
  input: Omit<SslIssuanceQueueEntry, "attempts" | "status" | "lastAttemptAt" | "lastError">,
): Promise<void> {
  const existing = await getSystemSetting<SslIssuanceQueueEntry[]>(SSL_QUEUE_KEY);
  const queue: SslIssuanceQueueEntry[] = Array.isArray(existing) ? existing : [];
  // De-dupe på (frontId, domain, kind) — re-enqueue nullstiller bookkeeping.
  const filtered = queue.filter(
    (q) => !(q.frontId === input.frontId && q.domain === input.domain && q.kind === input.kind),
  );
  const fresh: SslIssuanceQueueEntry = {
    ...input,
    attempts: 0,
    status: "queued",
  };
  filtered.push(fresh);
  await setSystemSetting(SSL_QUEUE_KEY, filtered);
  await setFrontSslStatus(input.frontId, "verifying");
  logger.info("FrontProvisioning", `SSL-utstedelse satt i kø for ${input.domain}`, { frontId: input.frontId });
}

export async function getSslIssuanceQueue(): Promise<SslIssuanceQueueEntry[]> {
  const existing = await getSystemSetting<SslIssuanceQueueEntry[]>(SSL_QUEUE_KEY);
  return Array.isArray(existing) ? existing : [];
}

export async function setSslIssuanceQueue(queue: SslIssuanceQueueEntry[]): Promise<void> {
  await setSystemSetting(SSL_QUEUE_KEY, queue);
}
