// Task #2978 (DB T-C) — Indeks-pakka.
//
// Verifiserer at hver hot-indeks faktisk eksisterer i Postgres etter
// `ensureHotIndexes`-kallet. Speilet i `shared/schema/*.ts` slik at
// fremtidig `db:push` ikke dropper noen av dem.
import { describe, it, before } from "node:test";
import assert from "node:assert/strict";
import { sql } from "drizzle-orm";

import { db } from "../db";
import { ensureHotIndexes, HOT_INDEX_NAMES } from "../services/ensure-hot-indexes";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

describe("ensureHotIndexes", () => {
  before(async () => {
    if (SKIP) return;
    // Pre-krav: audit_logs.tenant_id finnes (lagt til av
    // `ensureTenantRlsPolicies` i prod). Vi ALTER med IF NOT EXISTS her
    // slik at testen kan kjøres standalone mot fresh DB.
    await db.execute(sql`ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS tenant_id varchar`);
    await ensureHotIndexes();
  });

  for (const name of HOT_INDEX_NAMES) {
    it(`opprettet ${name}`, { skip: SKIP }, async () => {
      const result = await db.execute(
        sql`SELECT 1 FROM pg_indexes WHERE indexname = ${name} LIMIT 1`,
      );
      const rows = (result as unknown as { rows?: unknown[] }).rows
        ?? (result as unknown as unknown[]);
      assert.ok(
        Array.isArray(rows) && rows.length > 0,
        `Indeks ${name} mangler i pg_indexes`,
      );
    });
  }

  it("er idempotent", { skip: SKIP }, async () => {
    const a = await ensureHotIndexes();
    const b = await ensureHotIndexes();
    // Etter første kjøring skal alle skipped, ingen feil.
    assert.equal(a.failed.length, 0);
    assert.equal(b.failed.length, 0);
    assert.equal(b.created.length, 0);
    assert.equal(b.skipped.length, HOT_INDEX_NAMES.length);
  });
});
