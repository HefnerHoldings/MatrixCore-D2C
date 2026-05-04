// Task #601 — Felles self-heal for kritiske connector-indekser.
//
// Bakgrunn:
//   Tasks #580 og #597 fant samme klasse av bug to ganger på rad: en
//   `uniqueIndex(...)` deklarert i `shared/schema/connectors.ts` ble aldri
//   opprettet i databasen fordi `drizzle-kit push` blokkerte på en
//   interaktiv rename-prompt. Resultatet var at runtime-upserter (`onConflict
//   DoUpdate` / `onConflictDoNothing`) feilet med "there is no unique or
//   exclusion constraint matching the ON CONFLICT specification" — eller, i
//   tilfellet `connectors_installed`, at duplikatrader for samme
//   (front, kind, provider) kunne snike seg inn uten at noen oppdaget det.
//
// Løsningen er en idempotent `CREATE UNIQUE INDEX IF NOT EXISTS` som vi kan
// kjøre uten risiko hver gang prosessen starter, og som de individuelle
// runtime-stiene kan kalle proaktivt. Dette gjør at en glemt push aldri kan
// ta ned booten eller skjule data-feil.
//
// Mønster for fremtidige connector-tabeller:
//   1) Legg til kolonnens `uniqueIndex(...)` i `shared/schema/connectors.ts`.
//   2) Registrer den HER, i `CRITICAL_CONNECTOR_INDEXES`, slik at den er
//      garantert tilstede selv om `drizzle-kit push` ikke ble kjørt.
//   3) Kall `ensureCriticalConnectorIndexes()` fra runtime-stien som lener
//      seg på indeksen før den første kritiske operasjonen (f.eks. `insert
//      ... onConflict ...`). Funksjonen er memoisert, så gjentatte kall er
//      gratis etter første gang.
//
// Vi koordinerer med to allerede etablerte selv-helbredende sjekker:
//   - `ensureSecretStoreSchema` i `secret-store.ts` (Task #597) for
//     `connector_secrets_connector_key_uq`.
//   - `ensureMappingAlertsSchema` i `mapping-health-monitor.ts` (Task #580)
//     for `connector_mapping_alerts_mapping_uq`.
// Disse beholdes der de er for at de skal kjøres lazy ved første relevante
// kall. Den nye helperen her dekker de gjenstående indeksene som boot-/
// webhook-stiene lener seg på, og fungerer som det dokumenterte mønsteret
// for nye tabeller.

import { sql } from "drizzle-orm";
import { db } from "../../db";
import { logger } from "../../logger";

const TAG = "ConnectorSchemaSelfHeal";

interface IndexSpec {
  /** Navn på indeksen — må matche `shared/schema/connectors.ts` så Drizzle
   *  push aldri prøver å lage et duplikat. */
  name: string;
  /** Tabell-navnet i Postgres. */
  table: string;
  /** Kolonner i indeks-rekkefølge (snake_case, slik de heter i DB). */
  columns: string[];
  /** `true` for unike indekser (kreves for ON CONFLICT-mål). */
  unique: boolean;
}

// Tabellen registrerer KUN de indeksene som ikke allerede har sin egen
// per-feature ensure-funksjon (se moduldoc-en over). Andre kritiske indekser
// er fortsatt dekket av eksisterende `ensureSecretStoreSchema` /
// `ensureMappingAlertsSchema`, og dupliseres ikke her for å holde
// `pg_indexes`-støyen nede ved boot.
export const CRITICAL_CONNECTOR_INDEXES: readonly IndexSpec[] = [
  // `webhook-runner.ts` gjør `insert(webhookInbox).onConflictDoNothing({
  // target: [connectorId, externalEventId] })` for å dedup-e webhooks. Uten
  // denne unique-en blir samme leverandør-event lagret flere ganger og
  // `runDispatchAttempt` kjører dubletter — eller, verre, ON CONFLICT-en
  // kaster og hele webhook-mottaket havner i status='rejected'.
  {
    name: "webhook_inbox_dedupe_uq",
    table: "webhook_inbox",
    columns: ["connector_id", "external_event_id"],
    unique: true,
  },
  // `connectors_installed` har per i dag plain `INSERT`-er fra admin-API-et,
  // men schemaet lover at (front_id, kind, provider) er unik. Mister vi
  // indeksen kan to admin-er installere samme provider for samme front
  // samtidig og produsere en duplikat-rad som registry-bro-en så ikke vet
  // hvilken hun skal velge. Vi sikrer indeksen ved boot slik at constraint-
  // brudd blir fanget i basen i stedet for å lekke til runtime-feil senere.
  {
    name: "connectors_installed_front_kind_provider_uq",
    table: "connectors_installed",
    columns: ["front_id", "kind", "provider"],
    unique: true,
  },
];

let schemaEnsured = false;
let schemaEnsurePromise: Promise<void> | null = null;

/** Idempotent self-heal av kritiske connector-indekser. Memoisert pr.
 *  prosess: andre kall er en no-op. Trygt å kalle fra både boot og hot
 *  paths (f.eks. webhook-ingest), siden `CREATE INDEX IF NOT EXISTS`
 *  uansett er trivielt billig etter første gang. */
export async function ensureCriticalConnectorIndexes(): Promise<void> {
  if (schemaEnsured) return;
  if (schemaEnsurePromise) return schemaEnsurePromise;
  schemaEnsurePromise = (async () => {
    try {
      for (const spec of CRITICAL_CONNECTOR_INDEXES) {
        await createIndexIfMissing(spec);
      }
      schemaEnsured = true;
    } catch (err) {
      // Ikke fatal — DB kan f.eks. mangle tabellen helt i et nyoppsatt
      // miljø, og da vil senere insert-er uansett feile på en mer talende
      // måte. Vi logger og lar callsite-en gå videre slik at feilen havner i
      // samme telemetri som før. Vi nullstiller IKKE `schemaEnsured` her —
      // vi vil ikke spinne i loop hvis en bestemt indeks aldri kan
      // opprettes (f.eks. preeksisterende duplikater); en restart av
      // prosessen vil prøve igjen.
      logger.warn(TAG, "ensureCriticalConnectorIndexes feilet", {
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      schemaEnsurePromise = null;
    }
  })();
  return schemaEnsurePromise;
}

async function createIndexIfMissing(spec: IndexSpec): Promise<void> {
  // Vi bygger SQL-en som en `sql.raw`-streng fordi alle felt-navnene er
  // hardkodet konstanter fra denne fila — ikke bruker-input — og Drizzle
  // sin parameter-binding støtter uansett ikke identifiers (tabell/kolonne).
  const uniqueWord = spec.unique ? "UNIQUE " : "";
  const cols = spec.columns.map(quoteIdent).join(", ");
  const stmt = `CREATE ${uniqueWord}INDEX IF NOT EXISTS ${quoteIdent(spec.name)} `
    + `ON ${quoteIdent(spec.table)} (${cols})`;
  await db.execute(sql.raw(stmt));
}

function quoteIdent(name: string): string {
  // Postgres-identifier-quoting: doble doble-quotes inni navnet. Alle
  // navn vi bruker her er ASCII snake_case, men vi quoter likevel for å
  // være eksplisitte.
  return `"${name.replace(/"/g, '""')}"`;
}

/** Eksponert for tester: tving fram at neste
 *  `ensureCriticalConnectorIndexes` kjører fullt igjen. */
export function _resetSchemaEnsuredForTests(): void {
  schemaEnsured = false;
  schemaEnsurePromise = null;
}
