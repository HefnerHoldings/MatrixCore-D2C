// Task #590 — Recent /api/storefront/v1 write failures.
//
// Hver gang en av de DB-skrivende v1-handlerne (`/checkout/submit`,
// `/consent`, `/reviews`) feiler, logger vi en strukturert
// `storefront_v1.write_failed`-rad i tillegg til den eksisterende
// `logger.error`-en, slik at admin-flaten kan vise siste N feil uten å
// måtte grep'e prod-loggen. Tabellen er bevisst smal — formålet er
// on-call-flate, ikke et fullt audit-spor.
import { sql } from "drizzle-orm";
import { pgTable, text, timestamp, uuid, index } from "drizzle-orm/pg-core";

export const storefrontV1WriteFailures = pgTable(
  "storefront_v1_write_failures",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    occurredAt: timestamp("occurred_at").defaultNow().notNull(),
    route: text("route").notNull(),
    frontSlug: text("front_slug"),
    sqlState: text("sql_state"),
    httpStatus: text("http_status"),
    reason: text("reason").notNull(),
  },
  (t) => [
    index("storefront_v1_write_failures_occurred_at_idx").on(t.occurredAt),
  ],
);

export type StorefrontV1WriteFailure = typeof storefrontV1WriteFailures.$inferSelect;
export type InsertStorefrontV1WriteFailure = typeof storefrontV1WriteFailures.$inferInsert;

export const STOREFRONT_V1_WRITE_FAILURES_DDL = sql`
  CREATE TABLE IF NOT EXISTS storefront_v1_write_failures (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    occurred_at timestamp NOT NULL DEFAULT NOW(),
    route text NOT NULL,
    front_slug text,
    sql_state text,
    http_status text,
    reason text NOT NULL
  );
  CREATE INDEX IF NOT EXISTS storefront_v1_write_failures_occurred_at_idx
    ON storefront_v1_write_failures (occurred_at DESC);
`;
