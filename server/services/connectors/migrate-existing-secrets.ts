// Task #488 — Migrer eksisterende API-nøkler inn i den krypterte hvelven.
//
// Eksisterende `accounting_connectors.config` og `payment_providers`
// (kolonnene `secret_key`/`webhook_secret` + utvalgte `config`-felter)
// holder hemmeligheter i klartekst i sine egne tabeller. Denne jobben
// flytter dem inn i SecretStore (`connector_secrets`) slik at all
// hemmelighets-håndtering går gjennom én vei og kan roteres fra
// admin-UI-en (Task #481).
//
// Designvalg:
//  - `connector_secrets.connectorId` har ingen DB-FK — vi gjenbruker
//    `accounting_connectors.id` / `payment_providers.id` som nøkkel,
//    så lookup er direkte fra eksisterende kolonner uten å først
//    opprette `connectors_installed`-rader. Bro-tjenestene leser
//    fortsatt via `ctx.connectorId` (= `connectors_installed.id`); den
//    delen av flyten dekkes av at admin-UI-en under Task #481 bygger
//    nye installasjoner direkte i den nye tabellen.
//  - "Maskering" = sett kolonner til null / fjern feltet fra `config`-
//    JSON-en. Vi setter aldri sentinelverdier som "***" i klartekst —
//    da risikerer vi at en konsument fortsatt prøver å bruke verdien
//    som API-nøkkel og forvirrer feilsøking.
//  - Idempotens: hver legacy-rad sjekkes feltvis; hvis SecretStore
//    allerede har en verdi for (id, key) OG legacy-feltet er tomt, er
//    feltet ferdig migrert og hoppes over.
//  - Audit: per migrert nøkkel skrives én rad i `connector_audit_log`
//    med action='secret_set' og details.migration=true så vi kan
//    revidere migrasjonshistorien etterpå.

import { db } from "../../db";
import { eq, sql } from "drizzle-orm";
import { accountingConnectors } from "@shared/schema/accounting";
import { paymentProviders } from "@shared/schema/payments";
import { connectorSecrets } from "@shared/schema/connectors";
import { logger } from "../../logger";
import { setSecret, ensureSecretStoreSchemaForBoot } from "./secret-store";
import { recordAudit } from "./audit";
import { getConnector as getAccountingConnector } from "../accounting/connectors/registry";

const TAG = "MigrateExistingSecrets";

// Vipps-spesifikke config-nøkler vi vet er hemmelige (subscription-key
// gir tilgang til Vipps' API-portal, ikke bare betalingsflyten).
// Stripe og Klarna har ingen tilleggs-config-secrets; deres nøkler er i
// `secretKey`/`webhookSecret`-kolonnene.
const PAYMENT_CONFIG_SECRET_KEYS_BY_PROVIDER: Record<string, string[]> = {
  vipps: ["subscriptionKey"],
  // Generisk fallback nedenfor fanger opp ukjente leverandører som har
  // `clientSecret`, `password` o.l. i config.
};

// Heuristikk for ukjente providere: alt som matcher dette regex-et og
// har en non-empty string-verdi behandles som secret. Vi ekskluderer
// kjent-trygge prefikser som `client_id`/`merchant_serial_number`.
const GENERIC_SECRET_KEY_RE = /password|secret|token|api[_-]?key|subscription[_-]?key/i;
const ALWAYS_SAFE_KEYS = new Set([
  "clientId", "client_id",
  "merchantSerialNumber", "merchant_serial_number",
  "publishableKey", "publishable_key",
  "region", "mode", "markets",
  "enabledProducts", "enabled_products",
]);

export interface MigrationFieldResult {
  table: "accounting_connectors" | "payment_providers";
  rowId: string;
  /** Display-id (provider) for menneskelig lesbar logg/audit. */
  provider: string;
  /** Nøkkel slik den lagres i SecretStore. */
  storeKey: string;
  /** 'migrated' = flyttet i denne kjøringen, 'already' = ferdig før, 'empty' = legacy-felt tomt, 'failed' = unntak */
  status: "migrated" | "already" | "empty" | "failed";
  errorMessage?: string;
}

export interface MigrationReport {
  startedAt: Date;
  finishedAt: Date;
  scannedRows: number;
  migratedFields: number;
  alreadyMigratedFields: number;
  emptyFields: number;
  failedFields: number;
  details: MigrationFieldResult[];
}

function isNonEmptyString(v: unknown): v is string {
  return typeof v === "string" && v.length > 0;
}

/** Skriv én verdi til SecretStore, masker legacy-feltet og audit-logg.
 *  Returnerer status-koden for rapporten. Idempotent: hvis SecretStore
 *  allerede har en verdi for (rowId, storeKey) og legacy-verdien er
 *  tom, behandles det som 'already'. */
async function migrateOneField(args: {
  table: MigrationFieldResult["table"];
  rowId: string;
  provider: string;
  storeKey: string;
  legacyValue: string | null | undefined;
  /** Kalles når vi har skrevet til SecretStore; skal nulle ut /
   *  fjerne legacy-feltet i samme transaksjon. */
  onMigrated: () => Promise<void>;
}): Promise<MigrationFieldResult> {
  // Sjekk om det allerede finnes en kryptert verdi for (rowId, storeKey).
  const existingRows = await db
    .select({ id: connectorSecrets.id })
    .from(connectorSecrets)
    .where(sql`${connectorSecrets.connectorId} = ${args.rowId} AND ${connectorSecrets.key} = ${args.storeKey}`)
    .limit(1);
  const alreadyInStore = existingRows.length > 0;

  if (!isNonEmptyString(args.legacyValue)) {
    return {
      table: args.table, rowId: args.rowId, provider: args.provider, storeKey: args.storeKey,
      status: alreadyInStore ? "already" : "empty",
    };
  }

  if (alreadyInStore) {
    // Legacy-feltet er fortsatt satt selv om SecretStore har en verdi —
    // det betyr at en tidligere migrering ble avbrutt mellom write og
    // mask. Vi gjør idempotent maskering uten å skrive på nytt.
    try {
      await args.onMigrated();
      return { table: args.table, rowId: args.rowId, provider: args.provider, storeKey: args.storeKey, status: "already" };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.warn(TAG, "mask-failed (already in store)", { rowId: args.rowId, storeKey: args.storeKey, error: msg });
      return { table: args.table, rowId: args.rowId, provider: args.provider, storeKey: args.storeKey, status: "failed", errorMessage: msg };
    }
  }

  try {
    await setSecret(args.rowId, args.storeKey, args.legacyValue);
    await args.onMigrated();
    await recordAudit({
      connectorId: args.rowId,
      action: "secret_set",
      actorUserId: null,
      details: { migration: true, table: args.table, provider: args.provider, key: args.storeKey },
    });
    return { table: args.table, rowId: args.rowId, provider: args.provider, storeKey: args.storeKey, status: "migrated" };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.error(TAG, "migrate-failed", { rowId: args.rowId, storeKey: args.storeKey, error: msg });
    return { table: args.table, rowId: args.rowId, provider: args.provider, storeKey: args.storeKey, status: "failed", errorMessage: msg };
  }
}

async function migrateAccountingRow(row: {
  id: string;
  connectorId: string;
  config: unknown;
}): Promise<MigrationFieldResult[]> {
  const impl = getAccountingConnector(row.connectorId);
  // Hvis vi ikke kjenner implementasjonen kan vi ikke vite hvilke felter
  // som er secrets — vi hopper med en advarsel.
  if (!impl) {
    logger.warn(TAG, "ukjent accounting-connector, hopper", { rowId: row.id, connectorId: row.connectorId });
    return [];
  }
  const cfgIn = (row.config && typeof row.config === "object" ? { ...(row.config as Record<string, unknown>) } : {});
  const passwordKeys = impl.requiredConfigFields.filter((f) => f.type === "password").map((f) => f.key);

  const results: MigrationFieldResult[] = [];
  for (const key of passwordKeys) {
    const legacyValue = cfgIn[key];
    const r = await migrateOneField({
      table: "accounting_connectors",
      rowId: row.id,
      provider: row.connectorId,
      storeKey: key,
      legacyValue: typeof legacyValue === "string" ? legacyValue : null,
      onMigrated: async () => {
        // Fjern feltet fra config-objektet og skriv tilbake. Vi gjør én
        // skriving per nøkkel for at en feil halvveis ikke etterlater
        // en delvis migrert config.
        delete cfgIn[key];
        await db.update(accountingConnectors)
          .set({ config: cfgIn, updatedAt: new Date() })
          .where(eq(accountingConnectors.id, row.id));
      },
    });
    results.push(r);
  }
  return results;
}

async function migratePaymentRow(row: {
  id: string;
  provider: string;
  secretKey: string | null;
  webhookSecret: string | null;
  config: unknown;
}): Promise<MigrationFieldResult[]> {
  const cfgIn = (row.config && typeof row.config === "object" ? { ...(row.config as Record<string, unknown>) } : {});
  const results: MigrationFieldResult[] = [];

  // 1) Top-level kolonner
  results.push(await migrateOneField({
    table: "payment_providers", rowId: row.id, provider: row.provider, storeKey: "secret_key",
    legacyValue: row.secretKey,
    onMigrated: async () => {
      await db.update(paymentProviders)
        .set({ secretKey: null, updatedAt: new Date() })
        .where(eq(paymentProviders.id, row.id));
    },
  }));
  results.push(await migrateOneField({
    table: "payment_providers", rowId: row.id, provider: row.provider, storeKey: "webhook_secret",
    legacyValue: row.webhookSecret,
    onMigrated: async () => {
      await db.update(paymentProviders)
        .set({ webhookSecret: null, updatedAt: new Date() })
        .where(eq(paymentProviders.id, row.id));
    },
  }));

  // 2) Provider-spesifikke + generiske config-secrets
  const explicitConfigKeys = PAYMENT_CONFIG_SECRET_KEYS_BY_PROVIDER[row.provider] ?? [];
  const genericConfigKeys = Object.keys(cfgIn).filter((k) =>
    !ALWAYS_SAFE_KEYS.has(k) && GENERIC_SECRET_KEY_RE.test(k) && isNonEmptyString(cfgIn[k]),
  );
  const allConfigKeys = Array.from(new Set([...explicitConfigKeys, ...genericConfigKeys]));

  for (const key of allConfigKeys) {
    const legacyValue = cfgIn[key];
    results.push(await migrateOneField({
      table: "payment_providers", rowId: row.id, provider: row.provider, storeKey: key,
      legacyValue: typeof legacyValue === "string" ? legacyValue : null,
      onMigrated: async () => {
        delete cfgIn[key];
        await db.update(paymentProviders)
          .set({ config: cfgIn, updatedAt: new Date() })
          .where(eq(paymentProviders.id, row.id));
      },
    }));
  }

  return results;
}

/** Hovedinngang. Idempotent — kan kjøres mange ganger uten skade.
 *  Returnerer en rapport som boot-kallet kan logge.
 *
 *  `opts.rowId` (Task #506) begrenser kjøringen til én legacy-rad. Vi
 *  slår opp i begge legacy-tabellene (accounting_connectors og
 *  payment_providers) på samme id — id-rommet er separat så maks én
 *  match. Brukes av per-rad "Migrer nå"-knappen i Integrasjoner-UI-en. */
export async function migrateExistingSecrets(opts: { rowId?: string } = {}): Promise<MigrationReport> {
  const startedAt = new Date();
  if (opts.rowId) {
    logger.info(TAG, "starter migrering for én rad", { rowId: opts.rowId });
  } else {
    logger.info(TAG, "starter migrering av eksisterende API-nøkler");
  }

  // Task #597 — sikre at unique-indexen som SecretStore.setSecret-en
  // lener seg på finnes før vi kjører ut alle radene. Dette forhindrer
  // at samtlige felter feiler med "no unique or exclusion constraint
  // matching the ON CONFLICT specification" i miljøer der drizzle-kit
  // push aldri opprettet indeksen.
  await ensureSecretStoreSchemaForBoot();

  const allResults: MigrationFieldResult[] = [];
  let scannedRows = 0;

  // Accounting-rader
  try {
    const baseQuery = db.select({
      id: accountingConnectors.id,
      connectorId: accountingConnectors.connectorId,
      config: accountingConnectors.config,
    }).from(accountingConnectors);
    const rows = opts.rowId
      ? await baseQuery.where(eq(accountingConnectors.id, opts.rowId))
      : await baseQuery;
    scannedRows += rows.length;
    for (const row of rows) {
      try {
        const r = await migrateAccountingRow(row);
        allResults.push(...r);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        logger.error(TAG, "accounting-row feilet", { rowId: row.id, error: msg });
        allResults.push({
          table: "accounting_connectors", rowId: row.id, provider: row.connectorId,
          storeKey: "*", status: "failed", errorMessage: msg,
        });
      }
    }
  } catch (err: unknown) {
    logger.error(TAG, "kunne ikke lese accounting_connectors", { error: String(err) });
  }

  // Payment-rader
  try {
    const baseQuery = db.select({
      id: paymentProviders.id,
      provider: paymentProviders.provider,
      secretKey: paymentProviders.secretKey,
      webhookSecret: paymentProviders.webhookSecret,
      config: paymentProviders.config,
    }).from(paymentProviders);
    const rows = opts.rowId
      ? await baseQuery.where(eq(paymentProviders.id, opts.rowId))
      : await baseQuery;
    scannedRows += rows.length;
    for (const row of rows) {
      try {
        const r = await migratePaymentRow(row);
        allResults.push(...r);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        logger.error(TAG, "payment-row feilet", { rowId: row.id, error: msg });
        allResults.push({
          table: "payment_providers", rowId: row.id, provider: row.provider,
          storeKey: "*", status: "failed", errorMessage: msg,
        });
      }
    }
  } catch (err: unknown) {
    logger.error(TAG, "kunne ikke lese payment_providers", { error: String(err) });
  }

  const finishedAt = new Date();
  const report: MigrationReport = {
    startedAt,
    finishedAt,
    scannedRows,
    migratedFields: allResults.filter((r) => r.status === "migrated").length,
    alreadyMigratedFields: allResults.filter((r) => r.status === "already").length,
    emptyFields: allResults.filter((r) => r.status === "empty").length,
    failedFields: allResults.filter((r) => r.status === "failed").length,
    details: allResults,
  };

  logger.info(TAG, "migrering ferdig", {
    durationMs: finishedAt.getTime() - startedAt.getTime(),
    scannedRows: report.scannedRows,
    migrated: report.migratedFields,
    already: report.alreadyMigratedFields,
    empty: report.emptyFields,
    failed: report.failedFields,
  });

  return report;
}
