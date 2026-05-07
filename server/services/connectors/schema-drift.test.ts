// Task #878 — Meta-test som fanger nye index-glipper i CI.
//
// Bakgrunnen er familien av bug-er bak Tasks #580/#597/#601: en
// `uniqueIndex(...)` deklarert i `shared/schema/connectors.ts` ble stille
// hoppet over av `drizzle-kit push`, og fraværet av indeksen ble først
// oppdaget i runtime når `ON CONFLICT`-spørringer feilet med "no unique or
// exclusion constraint matching the ON CONFLICT specification".
//
// I stedet for å vente til runtime leser denne testen Drizzle-schemaet
// direkte (via `getTableConfig`), plukker ut alle `uniqueIndex`-er, og
// asserter at hver enkelt finnes i `pg_indexes` i test-DB-en. Hvis noen
// legger til en ny `uniqueIndex(...)` i schema og glemmer å sørge for at
// den faktisk havner i DB-en, vil denne testen feile umiddelbart i CI med
// et tydelig "indeks X mangler i DB"-budskap.
//
// VIKTIG: Testen kaller bevisst IKKE `ensureCriticalConnectorIndexes()` i
// noen `before`-hook. Hele poenget er å verifisere ren post-push-tilstand
// — altså om `drizzle-kit push` faktisk materialiserte indeksen. Hvis vi
// kalte self-heal først ville testen blitt grønn for alle indekser dekket
// av self-heal selv om push hadde glippet — som er nettopp falsk-
// negativen Task #878 vil unngå. (Self-heal-en testes separat i
// `schema-self-heal.test.ts`.)
//
// Mønsteret er bevisst generisk: `collectUniqueIndexesFromModule()` tar et
// hvilket som helst schema-modul-objekt og returnerer alle unique-indekser
// fra alle eksporterte `pgTable`-er. Andre schema-moduler kan adopteres
// ved å legge til en ny `describe(...)`-blokk med samme mønster.
//
// Krever DATABASE_URL — hopper over hvis ikke satt (samme mønster som de
// andre connector-testene).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { sql } from "drizzle-orm";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";

import { db } from "../../db";
import * as connectorsSchema from "@shared/schema/connectors";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

interface UniqueIndexSpec {
  tableName: string;
  indexName: string;
}

/**
 * Plukker ut alle `uniqueIndex(...)`-deklarasjoner fra et hvilket som
 * helst schema-modul-objekt (`import * as schema from "..."`). Generisk
 * slik at flere schema-moduler kan adopteres samme test senere.
 */
export function collectUniqueIndexesFromModule(
  module: Record<string, unknown>,
): UniqueIndexSpec[] {
  const specs: UniqueIndexSpec[] = [];
  for (const value of Object.values(module)) {
    if (!(value instanceof PgTable)) continue;
    const config = getTableConfig(value as PgTable);
    for (const idx of config.indexes) {
      if (!idx.config.unique) continue;
      const name = idx.config.name;
      if (!name) {
        // Anonyme indekser kan vi ikke matche mot pg_indexes på navn —
        // hopp over med en notis. I praksis navngir vi alltid våre
        // uniqueIndex-er i shared/schema/.
        continue;
      }
      specs.push({ tableName: config.name, indexName: name });
    }
  }
  return specs;
}

async function indexExists(name: string): Promise<boolean> {
  const result: unknown = await db.execute(sql`
    SELECT 1 FROM pg_indexes WHERE indexname = ${name}
  `);
  if (Array.isArray(result)) return result.length > 0;
  if (typeof result === "object" && result !== null && "rows" in result) {
    const rows = (result as { rows: unknown }).rows;
    if (Array.isArray(rows)) return rows.length > 0;
  }
  return false;
}

describe("schema-drift: alle uniqueIndex i shared/schema/connectors finnes i DB", { skip: SKIP }, () => {
  const specs = collectUniqueIndexesFromModule(
    connectorsSchema as unknown as Record<string, unknown>,
  );

  it("finner minst én uniqueIndex i schema (sanity-sjekk på collectoren)", () => {
    assert.ok(
      specs.length > 0,
      "collectUniqueIndexesFromModule skal finne uniqueIndex-deklarasjoner i connectors-schema",
    );
  });

  for (const spec of specs) {
    it(`uniqueIndex ${spec.indexName} (på ${spec.tableName}) finnes i pg_indexes`, async () => {
      const exists = await indexExists(spec.indexName);
      assert.equal(
        exists,
        true,
        `uniqueIndex "${spec.indexName}" deklarert på "${spec.tableName}" finnes ikke i pg_indexes. ` +
          `Dette betyr at drizzle-kit push stille hoppet over indeksen — legg til en migrasjon ` +
          `eller utvid ensureCriticalConnectorIndexes() i schema-self-heal.ts.`,
      );
    });
  }
});
