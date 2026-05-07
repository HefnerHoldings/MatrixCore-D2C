// Task #601 — Tester for self-heal av kritiske connector-indekser.
//
// Verifiserer at:
//   1) `ensureCriticalConnectorIndexes()` (re-)oppretter indeksene selv om
//      de er borte fra DB-en (drizzle-kit push aldri kjørt / blokkert).
//   2) Kallet er idempotent — andre kall etter første gjør ingen skade.
//   3) Etter ensure er ON CONFLICT på `webhook_inbox_dedupe_uq` faktisk
//      fungerende, slik at upserten i `webhook-runner.ts` ikke kaster
//      "no unique or exclusion constraint matching the ON CONFLICT
//      specification".
//
// Krever DATABASE_URL — hopper over hvis ikke satt (samme mønster som de
// andre connector-testene).

import { describe, it, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { eq, sql } from "drizzle-orm";

import { db } from "../../db";
import { connectorsInstalled, webhookInbox } from "@shared/schema/connectors";
import {
  CRITICAL_CONNECTOR_INDEXES,
  ensureCriticalConnectorIndexes,
  _resetSchemaEnsuredForTests,
} from "./schema-self-heal";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

async function indexExists(name: string): Promise<boolean> {
  const result: unknown = await db.execute(sql`
    SELECT 1 FROM pg_indexes WHERE indexname = ${name}
  `);
  // `db.execute` returnerer en pg-resultatobjekt. Avhengig av driver
  // (node-postgres vs neon-serverless) kan resultatet enten være en
  // ren array av rader, eller et objekt med `rows`-felt. Vi normaliserer
  // begge tilfellene uten å bruke `any` — typesnevring via `unknown`
  // og `in`-operator gir en presis kontrakt.
  if (Array.isArray(result)) return result.length > 0;
  if (typeof result === "object" && result !== null && "rows" in result) {
    const rows = (result as { rows: unknown }).rows;
    if (Array.isArray(rows)) return rows.length > 0;
  }
  return false;
}

async function dropIndex(name: string): Promise<void> {
  await db.execute(sql.raw(`DROP INDEX IF EXISTS "${name}"`));
}

describe("schema-self-heal: kritiske connector-indekser", { skip: SKIP }, () => {
  before(() => {
    _resetSchemaEnsuredForTests();
  });

  beforeEach(async () => {
    // Hver test starter fra en tilstand der memoiseringen er nullstilt og
    // indeksene er borte — ellers ville `IF NOT EXISTS` skjult bug-et vi
    // forsøker å reprodusere.
    _resetSchemaEnsuredForTests();
    for (const spec of CRITICAL_CONNECTOR_INDEXES) {
      await dropIndex(spec.name);
    }
  });

  after(async () => {
    // Sørg for at indeksene er på plass igjen før vi forlater test-runnen,
    // ellers vil andre tester (webhook-runner, admin-connectors) feile.
    _resetSchemaEnsuredForTests();
    await ensureCriticalConnectorIndexes();
  });

  it("oppretter alle registrerte indekser når de mangler", async () => {
    for (const spec of CRITICAL_CONNECTOR_INDEXES) {
      assert.equal(await indexExists(spec.name), false,
        `forutsetning: ${spec.name} skal være droppet før ensure-kallet`);
    }

    await ensureCriticalConnectorIndexes();

    for (const spec of CRITICAL_CONNECTOR_INDEXES) {
      assert.equal(await indexExists(spec.name), true,
        `${spec.name} skal være opprettet etter ensure`);
    }
  });

  it("er idempotent: andre kall kaster ikke selv om indeksene allerede finnes", async () => {
    await ensureCriticalConnectorIndexes();
    // Andre kall skal være no-op (memoisert) og ikke kaste.
    await ensureCriticalConnectorIndexes();
    // Reset memoiseringen for å tvinge fram et reelt nytt `CREATE INDEX
    // IF NOT EXISTS`-kall — det skal også være trygt fordi indeksene
    // allerede finnes.
    _resetSchemaEnsuredForTests();
    await ensureCriticalConnectorIndexes();
    for (const spec of CRITICAL_CONNECTOR_INDEXES) {
      assert.equal(await indexExists(spec.name), true);
    }
  });

  it("isolerer feil pr. indeks: én feilende indeks blokkerer ikke de andre (Task #877)", async () => {
    // Reproduser et state der én indeks ikke kan opprettes (preeksisterende
    // duplikat-rader som bryter UNIQUE-kravet) og verifiser at de øvrige
    // indeksene fortsatt opprettes. Vi velger
    // `webhook_inbox_dedupe_uq` som "saboterende" indeks fordi vi har
    // kontroll på radene i `webhook_inbox` for testen.
    await ensureCriticalConnectorIndexes();
    _resetSchemaEnsuredForTests();
    await dropIndex("webhook_inbox_dedupe_uq");

    // Lag en connector og to webhook_inbox-rader som har samme
    // (connectorId, externalEventId) — dette gjør UNIQUE-opprettelsen
    // umulig.
    const [installed] = await db.insert(connectorsInstalled).values({
      kind: "data",
      provider: "self-heal-isolation-test",
      displayName: "Isolation-test",
      status: "inactive",
      config: {},
    }).returning();

    const dupEventId = `dup-evt-${Date.now()}`;
    try {
      const baseRow = {
        connectorId: installed.id,
        kind: "data",
        provider: "self-heal-isolation-test",
        externalEventId: dupEventId,
        eventType: "test.dup",
        status: "pending" as const,
        rawPayload: { id: dupEventId } as unknown as Record<string, unknown>,
      };
      await db.insert(webhookInbox).values(baseRow);
      await db.insert(webhookInbox).values(baseRow);

      // Drop alle de andre indeksene for å verifisere at ensure fortsatt
      // oppretter dem selv om saboterende-indeksen feiler.
      const others = CRITICAL_CONNECTOR_INDEXES.filter((s) => s.name !== "webhook_inbox_dedupe_uq");
      for (const spec of others) {
        await dropIndex(spec.name);
      }

      // Skal IKKE kaste — feilen pr. spec blir logget og loopen
      // fortsetter til de gjenstående.
      await ensureCriticalConnectorIndexes();

      // Saboterende-indeksen kunne ikke opprettes — det er forventet.
      assert.equal(await indexExists("webhook_inbox_dedupe_uq"), false);
      // Alle de andre indeksene skal være på plass — særlig
      // `connector_secrets_connector_key_uq` og
      // `connector_mapping_alerts_mapping_uq` som setSecret/monitor
      // lener seg på.
      for (const spec of others) {
        assert.equal(await indexExists(spec.name), true,
          `${spec.name} skal være opprettet selv om en annen indeks feilet`);
      }
    } finally {
      await db.delete(webhookInbox).where(eq(webhookInbox.connectorId, installed.id));
      await db.delete(connectorsInstalled).where(eq(connectorsInstalled.id, installed.id));
    }
  });

  it("etter ensure fungerer ON CONFLICT på webhook_inbox_dedupe_uq", async () => {
    await ensureCriticalConnectorIndexes();

    // Lag en midlertidig connector å hekte webhook_inbox-radene på.
    const [installed] = await db.insert(connectorsInstalled).values({
      kind: "data",
      provider: "self-heal-test-stub",
      displayName: "Self-heal-test",
      status: "inactive",
      config: {},
    }).returning();

    try {
      const externalEventId = `self-heal-evt-${Date.now()}`;
      const baseRow = {
        connectorId: installed.id,
        kind: "data",
        provider: "self-heal-test-stub",
        externalEventId,
        eventType: "test.created",
        status: "pending" as const,
        rawPayload: { id: externalEventId } as unknown as Record<string, unknown>,
      };

      const first = await db
        .insert(webhookInbox)
        .values(baseRow)
        .onConflictDoNothing({ target: [webhookInbox.connectorId, webhookInbox.externalEventId] })
        .returning({ id: webhookInbox.id });
      assert.equal(first.length, 1, "første insert skal returnere én rad");

      const second = await db
        .insert(webhookInbox)
        .values(baseRow)
        .onConflictDoNothing({ target: [webhookInbox.connectorId, webhookInbox.externalEventId] })
        .returning({ id: webhookInbox.id });
      assert.equal(second.length, 0,
        "andre insert med samme externalEventId skal dedupes via unique-indeksen");
    } finally {
      await db.delete(webhookInbox).where(eq(webhookInbox.connectorId, installed.id));
      await db.delete(connectorsInstalled).where(eq(connectorsInstalled.id, installed.id));
    }
  });
});
