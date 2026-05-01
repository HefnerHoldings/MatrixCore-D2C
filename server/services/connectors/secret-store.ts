// Task #481 — SecretStore. Felt-kryptert lagring av connector-hemmeligheter
// (API-nøkler, webhook-secrets, OAuth-refresh-tokens) i `connector_secrets`.
//
// Krypterings-modell:
//  - AES-256-GCM med 12-byte IV og 16-byte authTag.
//  - Master-key leses fra `CONNECTOR_MASTER_KEY` env (64 hex-tegn = 32 bytes).
//  - I dev (NODE_ENV !== 'production') faller vi tilbake til en deterministisk
//    nøkkel avledet av `dev-default-master-key-do-not-use-in-prod` så lokal
//    setup ikke blokkeres. Vi logger en advarsel slik at noen oppdager det.
//
// Kontrakt:
//  - `getSecret`/`setSecret`/`rotateSecret`/`deleteSecret` jobber alltid pr.
//    (connectorId, key).
//  - `listSecretsForConnector` returnerer KUN metadata (key, lastRotatedAt,
//    keyVersion) — ALDRI klartekst.

import { createCipheriv, createDecipheriv, createHash, randomBytes } from "crypto";
import { db } from "../../db";
import { eq, and, sql } from "drizzle-orm";
import { connectorSecrets } from "@shared/schema/connectors";
import { logger } from "../../logger";

const TAG = "SecretStore";
const ALGO = "aes-256-gcm";
const IV_BYTES = 12;
const KEY_VERSION = 1;

let cachedKey: Buffer | null = null;

// Task #597 — selv-helbredende schema-sjekk for `connector_secrets`.
// `setSecret` bruker `onConflictDoUpdate({ target: [connectorId, key] })`
// som krever et unikt index/constraint på (connector_id, key). Schemaet i
// `shared/schema/connectors.ts` deklarerer
// `uniqueIndex("connector_secrets_connector_key_uq").on(connectorId, key)`,
// men i miljøer der `drizzle-kit push` aldri kom fram til å opprette indeksen
// (typisk fordi en interaktiv prompt blokkerte) feiler ON CONFLICT med
// "there is no unique or exclusion constraint matching the ON CONFLICT
// specification" — og hele `migrateExistingSecrets`-jobben rapporterer kun
// `failed` uten å skrive en eneste secret til hvelven. Vi sikrer derfor selv
// at indeksen finnes før vi gjør den første oppskriften i prosessen. `IF NOT
// EXISTS` gjør operasjonen idempotent og trygg å repetere. Mønsteret er
// identisk med `ensureMappingAlertsSchema` i mapping-health-monitor (Task
// #580).
let schemaEnsured = false;
let schemaEnsurePromise: Promise<void> | null = null;
async function ensureSecretStoreSchema(): Promise<void> {
  if (schemaEnsured) return;
  if (schemaEnsurePromise) return schemaEnsurePromise;
  schemaEnsurePromise = (async () => {
    try {
      await db.execute(sql`
        CREATE UNIQUE INDEX IF NOT EXISTS connector_secrets_connector_key_uq
        ON connector_secrets (connector_id, key)
      `);
      await db.execute(sql`
        CREATE INDEX IF NOT EXISTS connector_secrets_connector_idx
        ON connector_secrets (connector_id)
      `);
      schemaEnsured = true;
    } catch (err) {
      // Ikke fatal — DB kan f.eks. mangle tabellen helt i et nyoppsatt miljø,
      // og da vil `setSecret` uansett feile på en mer talende måte når den
      // forsøker insert. Vi logger og lar kallet gå videre slik at feilen
      // havner i samme telemetri som før.
      logger.warn(TAG, "ensureSecretStoreSchema feilet", {
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      schemaEnsurePromise = null;
    }
  })();
  return schemaEnsurePromise;
}

function loadMasterKey(): Buffer {
  if (cachedKey) return cachedKey;
  const env = process.env.CONNECTOR_MASTER_KEY;
  if (env && /^[0-9a-fA-F]{64}$/.test(env.trim())) {
    cachedKey = Buffer.from(env.trim(), "hex");
    return cachedKey;
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "CONNECTOR_MASTER_KEY mangler eller er ikke 64 hex-tegn. " +
      "Sett en 32-byte nøkkel (f.eks. `openssl rand -hex 32`).",
    );
  }
  // Dev-fallback: deterministisk SHA-256 av en kjent streng. Aldri prod.
  logger.warn(
    TAG,
    "CONNECTOR_MASTER_KEY ikke satt — bruker dev-fallback. IKKE bruk i produksjon.",
  );
  cachedKey = createHash("sha256")
    .update("dev-default-master-key-do-not-use-in-prod")
    .digest();
  return cachedKey;
}

export interface EncryptedRecord {
  ciphertext: string;
  iv: string;
  authTag: string;
  keyVersion: number;
}

export function encryptValue(plaintext: string): EncryptedRecord {
  const key = loadMasterKey();
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGO, key, iv);
  const enc = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    ciphertext: enc.toString("base64"),
    iv: iv.toString("base64"),
    authTag: authTag.toString("base64"),
    keyVersion: KEY_VERSION,
  };
}

export function decryptValue(record: { ciphertext: string; iv: string; authTag: string; keyVersion?: number | null }): string {
  const key = loadMasterKey();
  const iv = Buffer.from(record.iv, "base64");
  const authTag = Buffer.from(record.authTag, "base64");
  const ciphertext = Buffer.from(record.ciphertext, "base64");
  const decipher = createDecipheriv(ALGO, key, iv);
  decipher.setAuthTag(authTag);
  const dec = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return dec.toString("utf8");
}

/** Hent klartekst for én secret. Returnerer `null` hvis raden ikke finnes. */
export async function getSecret(connectorId: string, key: string): Promise<string | null> {
  const rows = await db
    .select()
    .from(connectorSecrets)
    .where(and(eq(connectorSecrets.connectorId, connectorId), eq(connectorSecrets.key, key)))
    .limit(1);
  if (!rows[0]) return null;
  try {
    return decryptValue(rows[0]);
  } catch (err: unknown) {
    logger.error(TAG, "decrypt failed", { connectorId, key, error: String(err) });
    return null;
  }
}

/** Hent klartekst for flere keys i ett kall. Manglende keys utelates fra map. */
export async function getSecrets(connectorId: string, keys: string[]): Promise<Record<string, string>> {
  if (keys.length === 0) return {};
  const rows = await db
    .select()
    .from(connectorSecrets)
    .where(eq(connectorSecrets.connectorId, connectorId));
  const wanted = new Set(keys);
  const out: Record<string, string> = {};
  for (const row of rows) {
    if (!wanted.has(row.key)) continue;
    try { out[row.key] = decryptValue(row); }
    catch (err: unknown) { logger.error(TAG, "decrypt failed", { connectorId, key: row.key, error: String(err) }); }
  }
  return out;
}

/** Skriv eller oppdater en secret. Idempotent på (connectorId, key). */
export async function setSecret(connectorId: string, key: string, plaintext: string): Promise<void> {
  if (!plaintext || plaintext.length === 0) {
    throw new Error("plaintext må være ikke-tom");
  }
  // Task #597 — sikre at unique-indexen som ON CONFLICT lener seg på faktisk
  // finnes i DB før vi forsøker upserten. Self-healing er idempotent og
  // billig (CREATE INDEX IF NOT EXISTS er no-op fra andre kall etter første).
  await ensureSecretStoreSchema();
  const enc = encryptValue(plaintext);
  await db
    .insert(connectorSecrets)
    .values({
      connectorId,
      key,
      ciphertext: enc.ciphertext,
      iv: enc.iv,
      authTag: enc.authTag,
      keyVersion: enc.keyVersion,
    })
    .onConflictDoUpdate({
      target: [connectorSecrets.connectorId, connectorSecrets.key],
      set: {
        ciphertext: enc.ciphertext,
        iv: enc.iv,
        authTag: enc.authTag,
        keyVersion: enc.keyVersion,
        lastRotatedAt: new Date(),
      },
    });
}

/** Rotér: skriv ny verdi og oppdater lastRotatedAt. Identisk med `setSecret`
 *  men returnerer flagget som indikerer at raden faktisk fantes fra før. */
export async function rotateSecret(connectorId: string, key: string, newPlaintext: string): Promise<{ existed: boolean }> {
  const existing = await db
    .select({ id: connectorSecrets.id })
    .from(connectorSecrets)
    .where(and(eq(connectorSecrets.connectorId, connectorId), eq(connectorSecrets.key, key)))
    .limit(1);
  await setSecret(connectorId, key, newPlaintext);
  return { existed: existing.length > 0 };
}

export async function deleteSecret(connectorId: string, key: string): Promise<void> {
  await db
    .delete(connectorSecrets)
    .where(and(eq(connectorSecrets.connectorId, connectorId), eq(connectorSecrets.key, key)));
}

export async function deleteAllSecretsFor(connectorId: string): Promise<void> {
  await db.delete(connectorSecrets).where(eq(connectorSecrets.connectorId, connectorId));
}

export interface SecretSummary {
  key: string;
  lastRotatedAt: Date;
  keyVersion: number;
  preview: string;
}

/** List secrets for en connector. Returnerer ALDRI klartekst — bare metadata
 *  og en maskert preview (`••••••`-lengde). */
export async function listSecretsForConnector(connectorId: string): Promise<SecretSummary[]> {
  const rows = await db
    .select()
    .from(connectorSecrets)
    .where(eq(connectorSecrets.connectorId, connectorId));
  return rows.map((r) => ({
    key: r.key,
    lastRotatedAt: r.lastRotatedAt,
    keyVersion: r.keyVersion,
    // Vi kjenner ikke klartekst-lengden uten å dekryptere; ciphertext-
    // lengden gir ingen info siden GCM ikke padder, så vi bruker en
    // konstant maske. Frontend rendrer dette som "••••••".
    preview: "••••••",
  }));
}

/** Brukes kun internt av tests for å forsikre oss om at samme nøkkel gir
 *  samme rundtrip uten å lekke. */
export function _resetCachedKeyForTests(): void {
  cachedKey = null;
}

/** Eksponert for tester: tving fram at neste `setSecret` kjører schema-
 *  ensure-en på nytt (Task #597). */
export function _resetSchemaEnsuredForTests(): void {
  schemaEnsured = false;
  schemaEnsurePromise = null;
}

/** Eksponert for boot/tester (Task #597): proaktivt sørge for at indeksene
 *  finnes uten å gjøre en write først. */
export async function ensureSecretStoreSchemaForBoot(): Promise<void> {
  await ensureSecretStoreSchema();
}
