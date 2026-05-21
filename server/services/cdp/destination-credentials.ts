// Task #2324 — Sikker nøkkellager for CDP-destinasjoner.
//
// Adapter-credentials (access tokens, API keys, webhook secrets) lagres
// kryptert i `connector_secrets` via SecretStore. `cdp_destinations.id`
// brukes som `connectorId` mot SecretStore (samme mønster som
// `payment_providers.id` i Task #488). Når secrets er flyttet til
// hvelven settes `cdp_destinations.credentials_ref` =
// `secret-store:<destinationId>` og JSON-kolonnen `credentials` nulles
// til `{}` slik at en DB-dump aldri eksponerer klartekst.
//
// Adapterne mottar fortsatt en `CdpDestination` med `credentials`
// satt — orchestratoren (reverse-etl) erstatter feltet med klartekst
// fra SecretStore før `validate`/`sync` kalles. Dermed er adapterne
// uvitende om hvor secrets fysisk ligger.
import { sql } from "drizzle-orm";
import { db } from "../../db";
import { logger } from "../../logger";
import {
  cdpDestinations,
  type CdpDestination,
  type CdpDestinationType,
} from "@shared/schema";
import {
  setSecret,
  getSecrets,
  deleteAllSecretsFor,
  ensureSecretStoreSchemaForBoot,
} from "../connectors/secret-store";

const TAG = "CDP/DestinationCredentials";

/** Marker som lagres i `cdp_destinations.credentials_ref` for å
 *  signalisere at klartekst ligger i SecretStore under destinasjonens
 *  egen id. Selve verdien brukes ikke som lookup — den finnes for
 *  audit/debug og for at admin-UI-et kan vise "lagret i nøkkellager". */
export const SECRET_STORE_REF_PREFIX = "secret-store:";

/** Per destinasjons-type: hvilke nøkkel-felter er secrets. Listene
 *  speiler interface-ene i `destinations/<type>.ts`. */
export const CDP_DESTINATION_CREDENTIAL_KEYS: Record<CdpDestinationType, readonly string[]> = {
  meta_audiences: ["accessToken"],
  google_customer_match: ["accessToken", "developerToken", "refreshToken", "loginCustomerId"],
  tiktok_audiences: ["accessToken"],
  klaviyo: ["apiKey"],
  mailchimp: ["apiKey"],
  brevo: ["apiKey"],
  webhook: ["secret"],
  // Task #3014 — event-destinasjoner. Speiler interface-feltene i
  // destinations/{meta-capi,tiktok-events,google-enhanced,klaviyo-events}.ts.
  meta_capi: ["accessToken"],
  tiktok_events: ["accessToken"],
  google_enhanced_conversions: ["accessToken", "developerToken", "refreshToken", "loginCustomerId"],
  klaviyo_events: ["apiKey"],
  // Task #3033 — GA4 Measurement Protocol. `apiSecret` lagres i SecretStore;
  // `measurementId` (G-XXXX) bor i `settings`-jsonb fordi det er ikke-sensitivt.
  ga4_measurement_protocol: ["apiSecret"],
};

export function buildCredentialsRef(destinationId: string): string {
  return `${SECRET_STORE_REF_PREFIX}${destinationId}`;
}

export function isSecretStoreRef(ref: string | null | undefined): boolean {
  return typeof ref === "string" && ref.startsWith(SECRET_STORE_REF_PREFIX);
}

function knownKeysForType(type: string): readonly string[] {
  return CDP_DESTINATION_CREDENTIAL_KEYS[type as CdpDestinationType] ?? [];
}

/** Henter klartekst-credentials for en destinasjon. Hvis
 *  `credentialsRef` peker inn i SecretStore leses verdiene derfra;
 *  ellers fall-backes på legacy-JSON `credentials`-kolonnen. */
export async function resolveDestinationCredentials(
  destination: Pick<CdpDestination, "id" | "type" | "credentials" | "credentialsRef">,
): Promise<Record<string, unknown>> {
  if (isSecretStoreRef(destination.credentialsRef)) {
    const keys = knownKeysForType(destination.type);
    if (keys.length === 0) return {};
    const secrets = await getSecrets(destination.id, [...keys]);
    return secrets;
  }
  const fallback = (destination.credentials ?? {}) as Record<string, unknown>;
  return { ...fallback };
}

/** Skriver alle ikke-tomme string-felter i `credentials` til
 *  SecretStore for denne destinasjonen og returnerer ref-strengen som
 *  skal lagres i `cdp_destinations.credentials_ref`. Kallere skal selv
 *  sette `credentials = {}` i samme oppdatering for å nulle JSON-en. */
export async function persistDestinationCredentials(
  destinationId: string,
  type: string,
  credentials: Record<string, unknown> | null | undefined,
): Promise<{ ref: string; storedKeys: string[] }> {
  const ref = buildCredentialsRef(destinationId);
  if (!credentials || Object.keys(credentials).length === 0) {
    return { ref, storedKeys: [] };
  }
  await ensureSecretStoreSchemaForBoot();
  const known = new Set(knownKeysForType(type));
  const storedKeys: string[] = [];
  for (const [key, value] of Object.entries(credentials)) {
    if (typeof value !== "string" || value.length === 0) continue;
    // Ikke-kjente keys aksepteres også slik at fremtidige felt og
    // generic-webhook-secrets kan skrives uten kode-endring her.
    if (known.size > 0 && !known.has(key)) {
      logger.warn(TAG, "ukjent credential-key for type — lagrer likevel", { type, key });
    }
    await setSecret(destinationId, key, value);
    storedKeys.push(key);
  }
  return { ref, storedKeys };
}

/** Sletter alle SecretStore-rader for en destinasjon. Kalles ved
 *  DELETE av destinasjonen. */
export async function deleteDestinationCredentials(destinationId: string): Promise<void> {
  try {
    await deleteAllSecretsFor(destinationId);
  } catch (err: unknown) {
    logger.warn(TAG, "deleteAllSecretsFor feilet", { destinationId, error: String(err) });
  }
}

export interface CdpCredentialsMigrationReport {
  scanned: number;
  migrated: number;
  alreadyMigrated: number;
  empty: number;
  failed: number;
  details: Array<{ destinationId: string; type: string; status: "migrated" | "already" | "empty" | "failed"; error?: string }>;
}

/** Idempotent boot-jobb: flytter eksisterende JSON-credentials i
 *  `cdp_destinations.credentials` inn i SecretStore og setter
 *  `credentials_ref`. Trygt å kalle flere ganger. */
export async function migrateCdpDestinationCredentials(): Promise<CdpCredentialsMigrationReport> {
  const report: CdpCredentialsMigrationReport = {
    scanned: 0,
    migrated: 0,
    alreadyMigrated: 0,
    empty: 0,
    failed: 0,
    details: [],
  };
  let rows: Array<Pick<CdpDestination, "id" | "type" | "credentials" | "credentialsRef">>;
  try {
    rows = await db.select({
      id: cdpDestinations.id,
      type: cdpDestinations.type,
      credentials: cdpDestinations.credentials,
      credentialsRef: cdpDestinations.credentialsRef,
    }).from(cdpDestinations);
  } catch (err: unknown) {
    logger.error(TAG, "kunne ikke lese cdp_destinations", { error: String(err) });
    return report;
  }

  for (const row of rows) {
    report.scanned++;
    const creds = (row.credentials ?? {}) as Record<string, unknown>;
    const hasJsonSecrets = Object.entries(creds).some(([, v]) => typeof v === "string" && v.length > 0);

    if (isSecretStoreRef(row.credentialsRef) && !hasJsonSecrets) {
      report.alreadyMigrated++;
      report.details.push({ destinationId: row.id, type: row.type, status: "already" });
      continue;
    }

    if (!hasJsonSecrets) {
      // Sett ref hvis ikke satt så admin-UI rapporterer konsistent.
      if (!isSecretStoreRef(row.credentialsRef)) {
        try {
          await db.execute(sql`
            UPDATE cdp_destinations
            SET credentials_ref = ${buildCredentialsRef(row.id)},
                credentials = '{}'::jsonb,
                updated_at = now()
            WHERE id = ${row.id}
          `);
        } catch (err: unknown) {
          logger.warn(TAG, "kunne ikke sette tom ref", { id: row.id, error: String(err) });
        }
      }
      report.empty++;
      report.details.push({ destinationId: row.id, type: row.type, status: "empty" });
      continue;
    }

    try {
      await persistDestinationCredentials(row.id, row.type, creds);
      await db.execute(sql`
        UPDATE cdp_destinations
        SET credentials_ref = ${buildCredentialsRef(row.id)},
            credentials = '{}'::jsonb,
            updated_at = now()
        WHERE id = ${row.id}
      `);
      report.migrated++;
      report.details.push({ destinationId: row.id, type: row.type, status: "migrated" });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error(TAG, "migrering feilet for destinasjon", { id: row.id, error: msg });
      report.failed++;
      report.details.push({ destinationId: row.id, type: row.type, status: "failed", error: msg });
    }
  }

  if (report.scanned > 0) {
    logger.info(TAG, "migrering ferdig", {
      scanned: report.scanned,
      migrated: report.migrated,
      already: report.alreadyMigrated,
      empty: report.empty,
      failed: report.failed,
    });
  }
  return report;
}
