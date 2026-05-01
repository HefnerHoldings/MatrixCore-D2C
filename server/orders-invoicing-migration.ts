// Task #600 — Sikre at orders-tabellen i prod-DB samsvarer med schema.
//
// `migrations/0011_orders_invoicing_columns.sql` ble lagt til i Task #598
// for å løse `column "kind" does not exist`-krasjet i `[WooRetry]` og
// Klarna/Vipps-webhooks. Selve SQL-filen kjøres ikke automatisk i prod
// fordi vi ikke har en migration-runner som driter på prod-DB-en (drizzle-
// kit push har vært blokkert av en urelatert NOT NULL-feil i
// `tenant_registry.api_key_hash`).
//
// Denne boot-stegen kjører eksakt samme idempotente SQL ved server-
// oppstart slik at neste deploy garantert tilfører kolonnene + indeksene
// i prod. Identisk pattern som `runOreMigration` og `seedTenantRegistry`
// som allerede kalles fra `server/index.ts`-listenern.
//
// Fail-fast i prod: hvis migreringen ikke klarer å sikre alle påkrevde
// kolonner og indekser etter run, kaster vi en eksplisitt feil. Dette
// blokkerer connector/webhook-oppstart og er trygere enn å la WooRetry
// fortsette og krasje på `column "kind" does not exist` i loop.

import { db } from "./db";
import { sql } from "drizzle-orm";
import { logger } from "./logger";

const TAG = "OrdersInvoicingMigration";

// Sjekk-spørring vi bruker både før og etter for å logge faktisk effekt.
// Dekker akseptansekriteriene i Task #600 (alle 8 kolonnene + 5 indekser).
const REQUIRED_ORDER_COLUMNS = [
  "kind",
  "country_code",
  "vat_rate_override",
  "oss_scheme",
  "org_number",
  "sales_offer_id",
  "created_by_admin",
  "internal_note",
] as const;

const REQUIRED_ORDER_INDEXES = [
  "orders_kind_idx",
  "orders_country_idx",
  "orders_oss_idx",
  "orders_orgnr_idx",
  "orders_sales_offer_idx",
] as const;

type ColumnRow = { column_name: string };
type IndexRow = { indexname: string };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function asColumnRows(rows: unknown): ColumnRow[] {
  if (!Array.isArray(rows)) return [];
  return rows
    .filter(isObject)
    .map((row) => ({ column_name: String(row.column_name ?? "") }))
    .filter((row) => row.column_name.length > 0);
}

function asIndexRows(rows: unknown): IndexRow[] {
  if (!Array.isArray(rows)) return [];
  return rows
    .filter(isObject)
    .map((row) => ({ indexname: String(row.indexname ?? "") }))
    .filter((row) => row.indexname.length > 0);
}

async function listExistingOrderColumns(): Promise<Set<string>> {
  // Henter ALLE kolonner på orders og filtrerer i kode for å holde
  // sql-template-strengen helt parameter-fri (Drizzle's pg-adapter
  // tolker array-binds som record-typer hvis de slippes inn direkte).
  // Skjema-kvalifiseres til 'public' for å unngå falske positiver i
  // multi-skjema-DB-er. Migrasjonen tilfører kolonner i 'public.orders';
  // det er den eneste tabellen WooRetry/webhooks treffer.
  const result = await db.execute(sql`
    SELECT column_name
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'orders'
  `);
  const required = new Set<string>(REQUIRED_ORDER_COLUMNS);
  return new Set<string>(
    asColumnRows(result.rows)
      .map((row) => row.column_name)
      .filter((name) => required.has(name)),
  );
}

async function listExistingOrderIndexes(): Promise<Set<string>> {
  const result = await db.execute(sql`
    SELECT indexname
    FROM pg_indexes
    WHERE schemaname = 'public' AND tablename = 'orders'
  `);
  const required = new Set<string>(REQUIRED_ORDER_INDEXES);
  return new Set<string>(
    asIndexRows(result.rows)
      .map((row) => row.indexname)
      .filter((name) => required.has(name)),
  );
}

export class OrdersInvoicingSchemaError extends Error {
  constructor(
    message: string,
    readonly missingColumns: readonly string[],
    readonly missingIndexes: readonly string[],
  ) {
    super(message);
    this.name = "OrdersInvoicingSchemaError";
  }
}

export async function runOrdersInvoicingMigration(): Promise<void> {
  // Hvis alt allerede finnes — hopp helt over (sparer locking i prod).
  const existingCols = await listExistingOrderColumns();
  const existingIdx = await listExistingOrderIndexes();
  const allColsPresent = REQUIRED_ORDER_COLUMNS.every((c) => existingCols.has(c));
  const allIdxPresent = REQUIRED_ORDER_INDEXES.every((i) => existingIdx.has(i));
  if (allColsPresent && allIdxPresent) {
    logger.info(TAG, "orders-tabellen har allerede alle B2B/OSS-kolonner og indekser");
    return;
  }

  logger.info(TAG, "kjører idempotent migrering for orders/customers", {
    missingColumns: REQUIRED_ORDER_COLUMNS.filter((c) => !existingCols.has(c)),
    missingIndexes: REQUIRED_ORDER_INDEXES.filter((i) => !existingIdx.has(i)),
  });

  // Identisk SQL som i `migrations/0011_orders_invoicing_columns.sql`. Alle
  // statements er IF NOT EXISTS / ADD COLUMN IF NOT EXISTS, så det er
  // trygt å kjøre på databaser hvor migreringen allerede er anvendt.
  await db.execute(sql`
    ALTER TABLE orders
      ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'online',
      ADD COLUMN IF NOT EXISTS country_code text DEFAULT 'NO',
      ADD COLUMN IF NOT EXISTS vat_rate_override integer,
      ADD COLUMN IF NOT EXISTS oss_scheme text,
      ADD COLUMN IF NOT EXISTS org_number text,
      ADD COLUMN IF NOT EXISTS sales_offer_id varchar,
      ADD COLUMN IF NOT EXISTS created_by_admin varchar,
      ADD COLUMN IF NOT EXISTS internal_note text
  `);

  await db.execute(sql`CREATE INDEX IF NOT EXISTS orders_kind_idx        ON orders (kind)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS orders_country_idx     ON orders (country_code)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS orders_oss_idx         ON orders (oss_scheme)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS orders_orgnr_idx       ON orders (org_number)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS orders_sales_offer_idx ON orders (sales_offer_id)`);

  await db.execute(sql`
    ALTER TABLE customers
      ADD COLUMN IF NOT EXISTS customer_type text NOT NULL DEFAULT 'b2c',
      ADD COLUMN IF NOT EXISTS company_name text,
      ADD COLUMN IF NOT EXISTS org_number text,
      ADD COLUMN IF NOT EXISTS default_due_days integer,
      ADD COLUMN IF NOT EXISTS price_list_id varchar,
      ADD COLUMN IF NOT EXISTS vat_exempt boolean NOT NULL DEFAULT false,
      ADD COLUMN IF NOT EXISTS country_code text DEFAULT 'NO'
  `);

  await db.execute(sql`CREATE INDEX IF NOT EXISTS customers_type_idx    ON customers (customer_type)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS customers_orgnr_idx   ON customers (org_number)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS customers_country_idx ON customers (country_code)`);

  // Verifiser etter run — gir tydelig logg + kaster i prod hvis noe
  // fortsatt mangler. Kalleren (server/index.ts) bestemmer om fail-fast
  // skal blokkere boot eller bare logge basert på NODE_ENV.
  const afterCols = await listExistingOrderColumns();
  const afterIdx = await listExistingOrderIndexes();
  const stillMissingCols = REQUIRED_ORDER_COLUMNS.filter((c) => !afterCols.has(c));
  const stillMissingIdx = REQUIRED_ORDER_INDEXES.filter((i) => !afterIdx.has(i));
  if (stillMissingCols.length > 0 || stillMissingIdx.length > 0) {
    throw new OrdersInvoicingSchemaError(
      `orders/customers-migrering fullført men mangler fortsatt kolonner/indekser`,
      stillMissingCols,
      stillMissingIdx,
    );
  }
  logger.info(TAG, "orders/customers-migrering bekreftet", {
    columns: REQUIRED_ORDER_COLUMNS.length,
    indexes: REQUIRED_ORDER_INDEXES.length,
  });
}
