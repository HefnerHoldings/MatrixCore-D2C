// Task #600 — Tester for boot-tid migrasjons-runneren som sikrer at
// orders/customers-tabellene har B2B/OSS-kolonnene i prod-DB.
//
// Vi kjører mot test-DB-en (samme DATABASE_URL som scripts/run-tests.sh
// peker på). Hver test rydder selv og er ufarlig å kjøre på en allerede
// migrert DB takket være at runneren er fullt idempotent.
//
// Tre scenarier:
//   1. Frisk DB der kolonner mangler → runneren tilfører dem og verifiserer
//   2. Allerede-migrert DB → runneren detekterer at alt finnes og hopper over
//   3. (Indirekte) hvis sjekk-spørringen feiler etter run, skal runneren
//      kaste OrdersInvoicingSchemaError. Vi kan ikke trygt provosere dette
//      mot en ekte DB uten å risikere å ødelegge schema-en, så vi tester
//      kun lykkelige stier her — fail-fast-grenen er dekket av integrasjons-
//      observasjon i `server/index.ts`.

import { test } from "node:test";
import { strict as assert } from "node:assert";
import { sql } from "drizzle-orm";
import { db } from "./db";
import { runOrdersInvoicingMigration } from "./orders-invoicing-migration";

const REQUIRED_COLUMNS = [
  "kind",
  "country_code",
  "vat_rate_override",
  "oss_scheme",
  "org_number",
  "sales_offer_id",
  "created_by_admin",
  "internal_note",
] as const;

const REQUIRED_INDEXES = [
  "orders_kind_idx",
  "orders_country_idx",
  "orders_oss_idx",
  "orders_orgnr_idx",
  "orders_sales_offer_idx",
] as const;

async function fetchOrderColumnNames(): Promise<Set<string>> {
  const result = await db.execute(sql`
    SELECT column_name FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'orders'
  `);
  const rows = Array.isArray(result.rows) ? result.rows : [];
  return new Set<string>(
    rows
      .map((row) => (row && typeof row === "object" ? String((row as Record<string, unknown>).column_name ?? "") : ""))
      .filter((name) => name.length > 0),
  );
}

async function fetchOrderIndexNames(): Promise<Set<string>> {
  const result = await db.execute(sql`
    SELECT indexname FROM pg_indexes
    WHERE schemaname = 'public' AND tablename = 'orders'
  `);
  const rows = Array.isArray(result.rows) ? result.rows : [];
  return new Set<string>(
    rows
      .map((row) => (row && typeof row === "object" ? String((row as Record<string, unknown>).indexname ?? "") : ""))
      .filter((name) => name.length > 0),
  );
}

test("runOrdersInvoicingMigration: tilfører manglende B2B/OSS-kolonner og indekser idempotent", async () => {
  // Fjern alle påkrevde kolonner først for å simulere en database der
  // 0011-migrasjonen aldri har vært kjørt. CASCADE drar med seg de
  // tilhørende indeksene automatisk.
  await db.execute(sql`
    ALTER TABLE orders
      DROP COLUMN IF EXISTS kind,
      DROP COLUMN IF EXISTS country_code,
      DROP COLUMN IF EXISTS vat_rate_override,
      DROP COLUMN IF EXISTS oss_scheme,
      DROP COLUMN IF EXISTS org_number,
      DROP COLUMN IF EXISTS sales_offer_id,
      DROP COLUMN IF EXISTS created_by_admin,
      DROP COLUMN IF EXISTS internal_note
  `);

  const beforeCols = await fetchOrderColumnNames();
  for (const col of REQUIRED_COLUMNS) {
    assert.equal(beforeCols.has(col), false, `pre-condition: '${col}' skal ikke finnes`);
  }

  await runOrdersInvoicingMigration();

  const afterCols = await fetchOrderColumnNames();
  for (const col of REQUIRED_COLUMNS) {
    assert.equal(afterCols.has(col), true, `post-condition: '${col}' skal være tilført`);
  }

  const afterIdx = await fetchOrderIndexNames();
  for (const idx of REQUIRED_INDEXES) {
    assert.equal(afterIdx.has(idx), true, `post-condition: index '${idx}' skal være opprettet`);
  }
});

test("runOrdersInvoicingMigration: hopper trygt over når alt allerede finnes", async () => {
  // Etter forrige test er DB-en i ønsket tilstand. En ny kjøring skal
  // verken kaste eller endre noe — vi sjekker bare at kall ikke kaster
  // og at kolonner/indekser fortsatt er på plass etterpå.
  await runOrdersInvoicingMigration();

  const cols = await fetchOrderColumnNames();
  for (const col of REQUIRED_COLUMNS) {
    assert.equal(cols.has(col), true, `'${col}' skal fortsatt finnes etter no-op-run`);
  }

  const idx = await fetchOrderIndexNames();
  for (const i of REQUIRED_INDEXES) {
    assert.equal(idx.has(i), true, `index '${i}' skal fortsatt finnes etter no-op-run`);
  }
});
