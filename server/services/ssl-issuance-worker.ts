// Task #515 — Ekte SSL-utstedelse fra `ssl_issuance_queue`.
//
// Hva denne modulen gjør:
//   1. Leser jobber fra `system_settings.ssl_issuance_queue` (lagt der av
//      `enqueueSslIssuance` i `front-provisioning.ts`).
//   2. Bruker `acme-client` (Let's Encrypt) til å utstede sertifikat for
//      hvert domene via HTTP-01-challenge. Challenge-svaret eksponeres
//      via `getAcmeChallengeResponse(token)` — public-route i
//      `routes/well-known.ts` returnerer det.
//   3. Lagrer sertifikat + privatnøkkel i
//      `system_settings.ssl_certificates` (jsonb-map: domain → entry).
//   4. Setter `fronts.sslStatus = "active"` + `sslCertExpiresAt` ved
//      suksess, fjerner jobben fra køen.
//   5. Ved feil: øker `attempts`, lagrer `lastError`. Etter `MAX_ATTEMPTS`
//      fjernes jobben og `sslStatus` settes til `"failed"`.
//
// Worker er idempotent og krasj-trygg: når en entry plukkes, settes
// `status="processing"` i køen FØR utstedelsen starter, slik at en
// uventet restart ikke trigger paralellutsending. Neste run vil oppdage
// den og prøve igjen (telles som ett feilet forsøk).
//
// ACME-konto: opprettes lazy ved første utstedelse og persisteres i
// `system_settings.ssl_acme_account_key` + `ssl_acme_account_url`. Dette
// gir oss én gjenbrukbar konto på tvers av domener. Mangler
// `ACME_CONTACT_EMAIL` eller env tillater ikke kontakt mot CA, kjøres
// ingen utstedelse — entries blir værende i kø som "queued" og logges.
//
// Konfig (env):
//   - `ACME_CONTACT_EMAIL`        : kontakt-e-post til CA (påkrevd)
//   - `ACME_DIRECTORY_URL`        : ACME directory URL — default Let's Encrypt
//                                   produksjon. Sett til staging i CI/test.
//   - `ACME_USE_STAGING=1`        : snarvei for Let's Encrypt staging
//   - `SSL_QUEUE_MAX_ATTEMPTS`    : maks forsøk per entry (default 3)
//   - `SSL_QUEUE_BATCH_SIZE`      : hvor mange entries per pass (default 1)

import acme from "acme-client";
import { logger } from "../logger";
import {
  getSslIssuanceQueue,
  setSslIssuanceQueue,
  SSL_QUEUE_KEY,
  type SslIssuanceQueueEntry,
} from "./front-provisioning";
import { getSystemSetting, setSystemSetting, setFrontSslStatus } from "../storage/fronts";

// =====================================================================
// Konstanter / system_settings-nøkler
// =====================================================================
const ACME_ACCOUNT_KEY_PEM = "ssl_acme_account_key";
const ACME_ACCOUNT_URL_KEY = "ssl_acme_account_url";
const SSL_CERTS_KEY = "ssl_certificates";

const DEFAULT_MAX_ATTEMPTS = 3;
const DEFAULT_BATCH_SIZE = 1;

// =====================================================================
// In-memory challenge-store. Forutsetter at samme prosess som tar imot
// HTTP-01-challenge også driver workeren. Replit kjører oss som én
// node-prosess, så det holder. Map: token → keyAuthorization.
// =====================================================================
const challengeResponses = new Map<string, string>();

export function getAcmeChallengeResponse(token: string): string | undefined {
  return challengeResponses.get(token);
}

// =====================================================================
// Issuer-interface — gjør worker testbar uten ekte ACME-kall.
// =====================================================================
export interface IssuedCertificate {
  certificate: string; // PEM (full chain)
  privateKey: string;  // PEM
  expiresAt: Date;
}

export interface CertificateIssuer {
  issueCertificate(domain: string): Promise<IssuedCertificate>;
}

let issuerOverride: CertificateIssuer | null = null;

/** Brukes av tester til å bytte ut ekte ACME-kall mot en stub. */
export function __setIssuerForTesting(issuer: CertificateIssuer | null): void {
  issuerOverride = issuer;
}

// =====================================================================
// Storage-helpers for sertifikater
// =====================================================================
export interface SslCertificateRecord {
  certificate: string;
  privateKey: string;
  issuedAt: string;
  expiresAt: string;
  frontId: string;
  kind: "front" | "admin";
}

export type SslCertificateMap = Record<string, SslCertificateRecord>;

export async function getSavedCertificates(): Promise<SslCertificateMap> {
  const existing = await getSystemSetting<SslCertificateMap>(SSL_CERTS_KEY);
  return existing && typeof existing === "object" ? existing : {};
}

async function saveCertificate(domain: string, record: SslCertificateRecord): Promise<void> {
  const all = await getSavedCertificates();
  all[domain.toLowerCase()] = record;
  await setSystemSetting(SSL_CERTS_KEY, all);
}

// =====================================================================
// ACME-konto: lat-opprett + cache
// =====================================================================
let cachedAccountKey: Buffer | null = null;

async function loadOrCreateAccountKey(): Promise<Buffer> {
  if (cachedAccountKey) return cachedAccountKey;
  const stored = await getSystemSetting<string>(ACME_ACCOUNT_KEY_PEM);
  if (typeof stored === "string" && stored.includes("BEGIN")) {
    cachedAccountKey = Buffer.from(stored, "utf8");
    return cachedAccountKey;
  }
  const fresh = await acme.crypto.createPrivateKey();
  await setSystemSetting(ACME_ACCOUNT_KEY_PEM, fresh.toString("utf8"));
  cachedAccountKey = fresh;
  return fresh;
}

function resolveDirectoryUrl(): string {
  const explicit = (process.env.ACME_DIRECTORY_URL ?? "").trim();
  if (explicit) return explicit;
  const useStaging = (process.env.ACME_USE_STAGING ?? "").trim() === "1";
  return useStaging ? acme.directory.letsencrypt.staging : acme.directory.letsencrypt.production;
}

// =====================================================================
// Real ACME-issuer (default når ingen override er satt)
// =====================================================================
class AcmeIssuer implements CertificateIssuer {
  async issueCertificate(domain: string): Promise<IssuedCertificate> {
    const contactEmail = (process.env.ACME_CONTACT_EMAIL ?? "").trim();
    if (!contactEmail) {
      throw new Error("ACME_CONTACT_EMAIL ikke satt — kan ikke utstede SSL via Let's Encrypt");
    }

    const accountKey = await loadOrCreateAccountKey();
    const accountUrl = await getSystemSetting<string>(ACME_ACCOUNT_URL_KEY);

    const client = new acme.Client({
      directoryUrl: resolveDirectoryUrl(),
      accountKey,
      accountUrl: typeof accountUrl === "string" && accountUrl.length > 0 ? accountUrl : undefined,
    });

    // Lag CSR + privatnøkkel.
    const [privateKey, csr] = await acme.crypto.createCsr({
      commonName: domain,
      altNames: [domain],
    });

    const certificate = await client.auto({
      csr,
      email: contactEmail,
      termsOfServiceAgreed: true,
      challengePriority: ["http-01"],
      challengeCreateFn: async (_authz, challenge, keyAuthorization) => {
        if (challenge.type !== "http-01") {
          throw new Error(`Uventet challenge-type: ${challenge.type}`);
        }
        challengeResponses.set(challenge.token, keyAuthorization);
      },
      challengeRemoveFn: async (_authz, challenge) => {
        challengeResponses.delete(challenge.token);
      },
    });

    // Persistér accountUrl ved første vellykkede konto-opprettelse.
    if (typeof accountUrl !== "string" || accountUrl.length === 0) {
      try {
        const url = client.getAccountUrl();
        if (url) await setSystemSetting(ACME_ACCOUNT_URL_KEY, url);
      } catch {
        // ikke kritisk — neste forsøk kan registrere kontoen igjen.
      }
    }

    const info = acme.crypto.readCertificateInfo(certificate);
    return {
      certificate: certificate.toString(),
      privateKey: privateKey.toString("utf8"),
      expiresAt: info.notAfter,
    };
  }
}

const defaultIssuer = new AcmeIssuer();

function getIssuer(): CertificateIssuer {
  return issuerOverride ?? defaultIssuer;
}

// =====================================================================
// Worker — prosesserer kø
// =====================================================================
export interface ProcessQueueResult {
  scanned: number;
  succeeded: number;
  failed: number;
  retried: number;
  abandoned: number;
  details: Array<{
    domain: string;
    frontId: string;
    outcome: "succeeded" | "retry" | "abandoned" | "skipped";
    attempts: number;
    error?: string;
    expiresAt?: string;
  }>;
}

export interface ProcessQueueOptions {
  /** Hvor mange entries vi skal forsøke per kjøring. Default fra env / 1. */
  batchSize?: number;
  /** Maks forsøk per entry før vi gir opp. Default fra env / 3. */
  maxAttempts?: number;
}

function readBatchSize(opts: ProcessQueueOptions): number {
  if (typeof opts.batchSize === "number" && opts.batchSize > 0) return opts.batchSize;
  const envVal = Number.parseInt(process.env.SSL_QUEUE_BATCH_SIZE ?? "", 10);
  return Number.isFinite(envVal) && envVal > 0 ? envVal : DEFAULT_BATCH_SIZE;
}

function readMaxAttempts(opts: ProcessQueueOptions): number {
  if (typeof opts.maxAttempts === "number" && opts.maxAttempts > 0) return opts.maxAttempts;
  const envVal = Number.parseInt(process.env.SSL_QUEUE_MAX_ATTEMPTS ?? "", 10);
  return Number.isFinite(envVal) && envVal > 0 ? envVal : DEFAULT_MAX_ATTEMPTS;
}

/**
 * Prosesserer opp til `batchSize` jobber fra køen. For hver jobb:
 *  - markerer entry som "processing"
 *  - kaller issuer
 *  - ved suksess → fjern fra kø, sett sslStatus=active, lagre cert
 *  - ved feil → øk attempts, sett lastError. Hvis attempts >= maxAttempts:
 *    fjern fra kø og sett sslStatus=failed.
 */
export async function processSslIssuanceQueue(
  options: ProcessQueueOptions = {},
): Promise<ProcessQueueResult> {
  const batchSize = readBatchSize(options);
  const maxAttempts = readMaxAttempts(options);

  const result: ProcessQueueResult = {
    scanned: 0,
    succeeded: 0,
    failed: 0,
    retried: 0,
    abandoned: 0,
    details: [],
  };

  for (let i = 0; i < batchSize; i += 1) {
    const queue = await getSslIssuanceQueue();
    const idx = queue.findIndex((entry) => (entry.status ?? "queued") !== "processing");
    if (idx === -1) break;
    const entry = queue[idx];
    const attemptsBefore = entry.attempts ?? 0;
    result.scanned += 1;

    // Marker entry som "processing" i køen — krasj-trygt før vi gjør nettverkskall.
    queue[idx] = { ...entry, status: "processing", lastAttemptAt: new Date().toISOString() };
    await setSslIssuanceQueue(queue);

    let outcomeError: string | null = null;
    let cert: IssuedCertificate | null = null;

    try {
      cert = await getIssuer().issueCertificate(entry.domain);
    } catch (err: unknown) {
      outcomeError = err instanceof Error ? err.message : String(err);
      logger.warn("SslIssuance", `Utstedelse feilet for ${entry.domain}`, {
        frontId: entry.frontId,
        attempts: attemptsBefore + 1,
        error: outcomeError,
      });
    }

    const after = await getSslIssuanceQueue();
    const ix = after.findIndex(
      (q) => q.frontId === entry.frontId && q.domain === entry.domain && q.kind === entry.kind,
    );

    if (cert && !outcomeError) {
      // ----- Suksess -----
      try {
        await saveCertificate(entry.domain, {
          certificate: cert.certificate,
          privateKey: cert.privateKey,
          issuedAt: new Date().toISOString(),
          expiresAt: cert.expiresAt.toISOString(),
          frontId: entry.frontId,
          kind: entry.kind,
        });
        await setFrontSslStatus(entry.frontId, "active", cert.expiresAt);
      } catch (persistErr: unknown) {
        // Hvis lagring feiler, behandle som retry — la entry ligge.
        outcomeError = persistErr instanceof Error ? persistErr.message : String(persistErr);
        logger.error("SslIssuance", `Klarte ikke å lagre cert for ${entry.domain}`, { error: outcomeError });
      }

      if (!outcomeError) {
        if (ix !== -1) {
          after.splice(ix, 1);
          await setSslIssuanceQueue(after);
        }
        logger.info("SslIssuance", `Sertifikat utstedt for ${entry.domain} (utløp ${cert.expiresAt.toISOString()})`, {
          frontId: entry.frontId,
        });
        result.succeeded += 1;
        result.details.push({
          domain: entry.domain,
          frontId: entry.frontId,
          outcome: "succeeded",
          attempts: attemptsBefore + 1,
          expiresAt: cert.expiresAt.toISOString(),
        });
        continue;
      }
    }

    // ----- Feil -----
    const newAttempts = attemptsBefore + 1;
    result.failed += 1;
    if (newAttempts >= maxAttempts) {
      // Gi opp — fjern fra kø, marker fronten som failed.
      if (ix !== -1) {
        after.splice(ix, 1);
        await setSslIssuanceQueue(after);
      }
      try {
        await setFrontSslStatus(entry.frontId, "failed");
      } catch (statusErr: unknown) {
        logger.warn("SslIssuance", "Klarte ikke å sette sslStatus=failed", {
          error: statusErr instanceof Error ? statusErr.message : String(statusErr),
        });
      }
      logger.error("SslIssuance", `Gir opp ${entry.domain} etter ${newAttempts} forsøk`, {
        frontId: entry.frontId,
        lastError: outcomeError ?? "ukjent",
      });
      result.abandoned += 1;
      result.details.push({
        domain: entry.domain,
        frontId: entry.frontId,
        outcome: "abandoned",
        attempts: newAttempts,
        error: outcomeError ?? "ukjent",
      });
    } else {
      // La entry ligge — fortsett i køen, oppdater bookkeeping.
      if (ix !== -1) {
        after[ix] = {
          ...after[ix],
          status: "failed",
          attempts: newAttempts,
          lastAttemptAt: new Date().toISOString(),
          lastError: outcomeError ?? "ukjent",
        };
        await setSslIssuanceQueue(after);
      }
      result.retried += 1;
      result.details.push({
        domain: entry.domain,
        frontId: entry.frontId,
        outcome: "retry",
        attempts: newAttempts,
        error: outcomeError ?? "ukjent",
      });
    }
  }

  return result;
}

/** Test-only: nullstiller cached account-key og evt. challenges. */
export function __resetWorkerStateForTesting(): void {
  cachedAccountKey = null;
  challengeResponses.clear();
}

/** Test-only: les nåværende challenges (for assertions). */
export function __getChallengesForTesting(): Map<string, string> {
  return challengeResponses;
}

// Re-eksport — gjør samtaler enklere fra routes / scheduler.
export { SSL_QUEUE_KEY };
export type { SslIssuanceQueueEntry };
