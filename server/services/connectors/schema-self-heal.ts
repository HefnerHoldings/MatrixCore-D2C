// Task #601 — Felles self-heal for kritiske connector-indekser.
// Task #877 — Konsolidert hub for ALLE kritiske connector-indekser.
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
// Løsningen er en idempotent `CREATE [UNIQUE] INDEX IF NOT EXISTS` som vi
// kan kjøre uten risiko hver gang prosessen starter, og som de individuelle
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
// Task #877 — historisk hadde `secret-store.ts` og `mapping-health-monitor.ts`
// hver sin lokale `ensure*Schema`-funksjon for sine egne unique-indekser.
// Det fungerte, men betydde at en utvikler måtte lete tre steder for å vite
// hvilke indekser som var beskyttet, og to av dem var per-feature i stedet
// for å bruke den delte registreringen. Vi har nå konsolidert alle
// connector-relaterte indekser hit, og de to call-sitene delegerer
// utelukkende til `ensureCriticalConnectorIndexes()`. Lazy-first-call-
// oppførselen bevares fordi denne funksjonen er memoisert pr. prosess.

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

// Task #877 — Sentralt register for ALLE kritiske connector-indekser.
// Tidligere hadde `secret-store.ts` (Task #597) og `mapping-health-monitor.ts`
// (Task #580) sine egne lokale ensure-funksjoner; disse er nå flyttet hit
// slik at boot-loggen er forutsigbar og ingen indeks blir glemt fordi
// vakten lever på et annet sted enn de andre.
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
  // Task #597 (konsolidert i #877) — `setSecret` bruker
  // `onConflictDoUpdate({ target: [connectorId, key] })` for å rotere
  // hemmeligheter idempotent. Uten denne unique-en kaster ON CONFLICT med
  // "there is no unique or exclusion constraint…" og hele
  // `migrateExistingSecrets`-jobben rapporterer kun `failed` uten å skrive
  // en eneste secret til hvelven.
  {
    name: "connector_secrets_connector_key_uq",
    table: "connector_secrets",
    columns: ["connector_id", "key"],
    unique: true,
  },
  // Task #597 (konsolidert i #877) — sekundær lookup-indeks. Ikke kritisk
  // for ON CONFLICT, men `getSecrets`/`listSecretsForConnector` skanner pr.
  // connector og uten denne får vi seq scan på en tabell som vokser pr.
  // installert connector × pr. lagret nøkkel.
  {
    name: "connector_secrets_connector_idx",
    table: "connector_secrets",
    columns: ["connector_id"],
    unique: false,
  },
  // Task #580 (konsolidert i #877) — `runMappingHealthMonitor` bruker
  // `insert(connectorMappingAlerts).onConflictDoNothing({ target: mappingId })`
  // for å dedup-e alarm-rader. Uten denne unique-en feiler ON CONFLICT
  // og INGEN alarmer blir skrevet — drift mister tidlig varsling om
  // mapping-regler som har sluttet å treffe.
  {
    name: "connector_mapping_alerts_mapping_uq",
    table: "connector_mapping_alerts",
    columns: ["mapping_id"],
    unique: true,
  },
  // Task #580 (konsolidert i #877) — sekundær connector-indeks for
  // monitor-kjøringer som henter alle aktive alarmer pr. connector.
  {
    name: "connector_mapping_alerts_connector_idx",
    table: "connector_mapping_alerts",
    columns: ["connector_id"],
    unique: false,
  },
];

let schemaEnsured = false;
let schemaEnsurePromise: Promise<void> | null = null;

/** Idempotent self-heal av kritiske connector-indekser. Memoisert pr.
 *  prosess: andre kall er en no-op. Trygt å kalle fra både boot og hot
 *  paths (f.eks. webhook-ingest, secret-rotering, mapping-monitor),
 *  siden `CREATE INDEX IF NOT EXISTS` uansett er trivielt billig etter
 *  første gang.
 *
 *  Task #877 — feil-isolasjon pr. indeks: hver `IndexSpec` får sitt eget
 *  try/catch slik at en feilende index (f.eks. `connectors_installed_*_uq`
 *  som ikke kan opprettes pga. preeksisterende duplikater) IKKE blokkerer
 *  de andre indeksene. Dette er kritisk fordi `setSecret` og
 *  `runMappingHealthMonitor` nå begge lener seg på denne ensure-en — uten
 *  per-spec-isolasjon ville én ubeslektet feil kunne ta ned både secret-
 *  rotering og mapping-alarmer. Vi memoiserer kun hvis ALLE indeksene gikk
 *  gjennom; ved delvis suksess prøver neste call de gjenstående igjen
 *  (CREATE INDEX IF NOT EXISTS gjør re-forsøkene gratis for de som
 *  allerede er på plass). */
export async function ensureCriticalConnectorIndexes(): Promise<void> {
  if (schemaEnsured) return;
  if (schemaEnsurePromise) return schemaEnsurePromise;
  schemaEnsurePromise = (async () => {
    let allOk = true;
    try {
      for (const spec of CRITICAL_CONNECTOR_INDEXES) {
        try {
          await createIndexIfMissing(spec);
        } catch (err) {
          // Per-indeks isolasjon: én feilende indeks (f.eks. duplikat-
          // rader som hindrer UNIQUE-konstruksjon) skal IKKE hindre at
          // de andre indeksene opprettes. Logg pr. spec så drift ser
          // nøyaktig hvilken som feilet.
          allOk = false;
          logger.warn(TAG, "createIndexIfMissing feilet", {
            index: spec.name,
            table: spec.table,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }
      // Memoiser KUN hvis alt gikk gjennom — ellers vil neste kall
      // re-forsøke (billig: IF NOT EXISTS er no-op for de som allerede
      // finnes), slik at en transient feil på én indeks kan komme i
      // synk uten en prosess-restart.
      if (allOk) schemaEnsured = true;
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
