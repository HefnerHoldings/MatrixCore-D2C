// Task #2267 — Persisterte timesbøtter for legacy-forward-tellere.
//
// Tabellen erstatter den tidligere kun-in-memory rullerende 24t-serien
// i `legacy-forwarding-telemetry.ts` slik at drift sin 24t-/7d-historikk
// ikke nullstilles hver gang admin-prosessen restartes (typisk hver
// gang noen bruker Storefront-deploy-panelet). Tjenesten holder fortsatt
// in-memory pending-buffer for sub-second-latens og flusher som UPSERT
// hvert 60. sekund.
import { sql } from "drizzle-orm";
import { pgTable, text, timestamp, integer, jsonb, uuid, uniqueIndex, index } from "drizzle-orm/pg-core";

export const storefrontLegacyForwardBuckets = pgTable(
  "storefront_legacy_forward_buckets",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    kind: text("kind").notNull(),
    bucketStart: timestamp("bucket_start").notNull(),
    count: integer("count").notNull().default(0),
    sampleMeta: jsonb("sample_meta"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("storefront_legacy_forward_buckets_kind_start_uq").on(t.kind, t.bucketStart),
    index("storefront_legacy_forward_buckets_start_idx").on(t.bucketStart),
  ],
);

export type StorefrontLegacyForwardBucket = typeof storefrontLegacyForwardBuckets.$inferSelect;
export type InsertStorefrontLegacyForwardBucket = typeof storefrontLegacyForwardBuckets.$inferInsert;

export const STOREFRONT_LEGACY_FORWARD_BUCKETS_DDL = sql`
  CREATE TABLE IF NOT EXISTS storefront_legacy_forward_buckets (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    kind text NOT NULL,
    bucket_start timestamp NOT NULL,
    count integer NOT NULL DEFAULT 0,
    sample_meta jsonb,
    created_at timestamp NOT NULL DEFAULT NOW()
  );
  CREATE UNIQUE INDEX IF NOT EXISTS storefront_legacy_forward_buckets_kind_start_uq
    ON storefront_legacy_forward_buckets (kind, bucket_start);
  CREATE INDEX IF NOT EXISTS storefront_legacy_forward_buckets_start_idx
    ON storefront_legacy_forward_buckets (bucket_start);
`;
