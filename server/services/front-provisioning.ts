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
import { sql } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";
import { getSystemSetting, setSystemSetting } from "../storage/fronts";
import { setFrontSslStatus } from "../storage/fronts";
import { systemSettings } from "@shared/schema";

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
  // Hele les-modifiser-skriv på køen kjører under advisory-lock så vi
  // ikke clobber-er en parallell worker som markerer 'processing' / fjerner
  // entries. Se kommentar over `withSslQueueLock`.
  await withSslQueueLock(async (tx) => {
    const queue = await readQueueInTx(tx);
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
    await writeQueueInTx(tx, filtered);
  });
  await setFrontSslStatus(input.frontId, "verifying");
  logger.info("FrontProvisioning", `SSL-utstedelse satt i kø for ${input.domain}`, { frontId: input.frontId });
}

export async function getSslIssuanceQueue(): Promise<SslIssuanceQueueEntry[]> {
  const existing = await getSystemSetting<SslIssuanceQueueEntry[]>(SSL_QUEUE_KEY);
  return Array.isArray(existing) ? existing : [];
}

/**
 * Erstatter hele køen atomisk under samme lock som workeren bruker.
 * Beholdt for bakoverkompatibilitet (test-fixturer og noen drift-stier),
 * men nye kallsteder bør bruke `claimSslIssuanceJobs`/`finalizeSslIssuanceJob`.
 */
export async function setSslIssuanceQueue(queue: SslIssuanceQueueEntry[]): Promise<void> {
  await withSslQueueLock(async (tx) => {
    await writeQueueInTx(tx, queue);
  });
}

// =====================================================================
// Atomisk køtilgang — task #1122.
//
// Tidligere leste workeren køen, valgte én entry, skrev tilbake, og
// gjentok i en løkke. Det fungerte for én worker i én prosess, men ga
// flaky tester og kunne i prinsippet la to parallelle workers plukke
// samme jobb fordi vi ikke holdt en lås mellom les og skriv.
//
// Vi bruker nå en eksplisitt advisory-lock på SSL-kø-nøkkelen inne i en
// transaksjon, slik at "claim N jobber" og "finalisér én jobb" hver er
// serialiserte mot hverandre. Selve sertifikat-utstedelsen skjer
// utenfor låsen — den er en treg nettverksoperasjon — men jobbene er
// markert "processing" så ingen annen worker plukker dem opp.
// =====================================================================

// Stabil 64-bit nøkkel for pg_advisory_xact_lock. Hardkodet — vi vil at
// alle prosesser bruker samme nøkkel. Tallet er vilkårlig (hash av
// "ssl_issuance_queue"), men må holdes konstant.
const SSL_QUEUE_LOCK_KEY = 0x55_4c_51_4b_31_31_32_32n; // "ULQK1122"

async function withSslQueueLock<T>(
  fn: (tx: Parameters<Parameters<typeof db.transaction>[0]>[0]) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${SSL_QUEUE_LOCK_KEY}::bigint)`);
    return fn(tx);
  });
}

async function readQueueInTx(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
): Promise<SslIssuanceQueueEntry[]> {
  const [row] = await tx.select().from(systemSettings).where(sql`${systemSettings.key} = ${SSL_QUEUE_KEY}`);
  const value = (row?.value ?? null) as SslIssuanceQueueEntry[] | null;
  return Array.isArray(value) ? value : [];
}

async function writeQueueInTx(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  queue: SslIssuanceQueueEntry[],
): Promise<void> {
  await tx
    .insert(systemSettings)
    .values({ key: SSL_QUEUE_KEY, value: queue as unknown as object })
    .onConflictDoUpdate({
      target: systemSettings.key,
      set: { value: queue as unknown as object, updatedAt: new Date() },
    });
}

/**
 * Plukker opp til `batchSize` jobber atomisk: leser køen under advisory-
 * lock, markerer de første `batchSize` ikke-processing-entriene som
 * "processing" og returnerer dem. To parallelle kall vil aldri returnere
 * overlappende entries.
 */
export async function claimSslIssuanceJobs(
  batchSize: number,
): Promise<SslIssuanceQueueEntry[]> {
  if (batchSize <= 0) return [];
  return withSslQueueLock(async (tx) => {
    const queue = await readQueueInTx(tx);
    const claimed: SslIssuanceQueueEntry[] = [];
    const now = new Date().toISOString();
    for (let i = 0; i < queue.length && claimed.length < batchSize; i += 1) {
      const entry = queue[i];
      if ((entry.status ?? "queued") === "processing") continue;
      const updated: SslIssuanceQueueEntry = { ...entry, status: "processing", lastAttemptAt: now };
      queue[i] = updated;
      claimed.push(updated);
    }
    if (claimed.length > 0) {
      await writeQueueInTx(tx, queue);
    }
    return claimed;
  });
}

export type SslIssuanceFinalizeAction =
  | { type: "remove" }
  | { type: "fail"; attempts: number; lastError: string };

/**
 * Atomisk oppdatering av én jobb i køen. Brukes etter at issueren har
 * returnert (suksess eller feil). Kjører under samme advisory-lock som
 * `claimSslIssuanceJobs`.
 */
export async function finalizeSslIssuanceJob(
  match: Pick<SslIssuanceQueueEntry, "frontId" | "domain" | "kind">,
  action: SslIssuanceFinalizeAction,
): Promise<void> {
  await withSslQueueLock(async (tx) => {
    const queue = await readQueueInTx(tx);
    const idx = queue.findIndex(
      (q) => q.frontId === match.frontId && q.domain === match.domain && q.kind === match.kind,
    );
    if (idx === -1) return;
    if (action.type === "remove") {
      queue.splice(idx, 1);
    } else {
      queue[idx] = {
        ...queue[idx],
        status: "failed",
        attempts: action.attempts,
        lastAttemptAt: new Date().toISOString(),
        lastError: action.lastError,
      };
    }
    await writeQueueInTx(tx, queue);
  });
}
