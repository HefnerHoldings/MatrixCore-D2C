// Task #2978 (DB T-C) — Indeks-pakka.
//
// Oppretter de FK-, composite- og GIN-indeksene som ble identifisert i
// audit (mai 2026) som manglende. ALLE indeksene er også deklarert i
// `shared/schema/*.ts` (sannhetskilde for `db:push`), men vi kjører
// dem her med `CREATE INDEX CONCURRENTLY IF NOT EXISTS` slik at
// oppstart i prod ikke tar tabell-lås på hot-tabeller (orders,
// customers, audit_logs, subscriptions).
//
// `CONCURRENTLY` kan ikke kjøres i en transaksjon — denne funksjonen
// må kalles utenfor `db.transaction(...)`.
//
// Idempotent: kjøres hver oppstart, ingen DROP, kun `IF NOT EXISTS`.

import { sql } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";

interface HotIndex {
  name: string;
  // Selve CREATE-statementen uten CONCURRENTLY-flagget — vi injecter det
  // sentralt slik at vi kan slå det av i test-DB hvor enkelte
  // utvidelser/transaksjons-konfig kan klage.
  sql: string;
}

const HOT_INDEXES: HotIndex[] = [
  // Composite tenant-leading.
  {
    name: "customers_tenant_email_idx",
    sql: `CREATE INDEX CONCURRENTLY IF NOT EXISTS customers_tenant_email_idx ON customers (tenant_id, email)`,
  },
  {
    name: "orders_tenant_created_idx",
    sql: `CREATE INDEX CONCURRENTLY IF NOT EXISTS orders_tenant_created_idx ON orders (tenant_id, created_at DESC)`,
  },
  {
    name: "audit_logs_tenant_created_idx",
    sql: `CREATE INDEX CONCURRENTLY IF NOT EXISTS audit_logs_tenant_created_idx ON audit_logs (tenant_id, created_at DESC)`,
  },
  // GIN på JSONB.
  {
    name: "subscriptions_metadata_gin_idx",
    sql: `CREATE INDEX CONCURRENTLY IF NOT EXISTS subscriptions_metadata_gin_idx ON subscriptions USING GIN (metadata)`,
  },
  {
    name: "surveys_config_gin_idx",
    sql: `CREATE INDEX CONCURRENTLY IF NOT EXISTS surveys_config_gin_idx ON surveys USING GIN (config)`,
  },
];

export async function ensureHotIndexes(): Promise<{
  created: string[];
  skipped: string[];
  failed: { name: string; error: string }[];
}> {
  const created: string[] = [];
  const skipped: string[] = [];
  const failed: { name: string; error: string }[] = [];

  for (const idx of HOT_INDEXES) {
    try {
      // Sjekk eksistens først så vi kan rapportere created vs. skipped
      // uten å parse pg-respons. `IF NOT EXISTS` håndterer race-en.
      const existsResult = await db.execute(
        sql`SELECT 1 FROM pg_indexes WHERE indexname = ${idx.name} LIMIT 1`,
      );
      const rows = (existsResult as unknown as { rows?: unknown[] }).rows
        ?? (existsResult as unknown as unknown[]);
      const exists = Array.isArray(rows) && rows.length > 0;

      await db.execute(sql.raw(idx.sql));

      if (exists) {
        skipped.push(idx.name);
      } else {
        created.push(idx.name);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      failed.push({ name: idx.name, error: message });
      logger.warn("EnsureHotIndexes", "index create failed", {
        index: idx.name,
        error: message,
      });
    }
  }

  logger.info("EnsureHotIndexes", "completed", {
    created: created.length,
    skipped: skipped.length,
    failed: failed.length,
  });

  return { created, skipped, failed };
}

export const HOT_INDEX_NAMES = HOT_INDEXES.map((i) => i.name);
