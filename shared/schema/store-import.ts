// Task #741 — Import fra eksisterende WooCommerce/Shopify-butikk.
//
// `store_import_jobs` representerer ÉN import-jobb opprettet av en front-
// owner i provisjonerings-wizarden. Jobben kjører i bakgrunnen via drift-
// konsoll-jobben `store-import.process-pending`, som plukker `pending`/
// `retrying`-rader, kjører importen, og oppdaterer progress + summary.
//
// Credentials lagres IKKE i denne tabellen — de skyves inn i
// `connector_secrets` med en jobb-spesifikk `connectorId` ("store-
// import:<jobId>") og slettes når jobben er ferdig (succeeded/failed/
// cancelled). Dette holder hemmeligheter ute av admin-eksport og hindrer
// at de blir liggende lenger enn nødvendig.

import { sql } from "drizzle-orm";
import { pgTable, text, varchar, timestamp, boolean, integer, index, jsonb, uniqueIndex } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

export const STORE_IMPORT_PLATFORMS = ["woocommerce", "shopify"] as const;
export type StoreImportPlatform = typeof STORE_IMPORT_PLATFORMS[number];

export const STORE_IMPORT_STATUSES = [
  "pending",
  "running",
  "succeeded",
  "failed",
  "cancelled",
] as const;
export type StoreImportStatus = typeof STORE_IMPORT_STATUSES[number];

export interface StoreImportScope {
  products: boolean;
  customers: boolean;
  orders: boolean;
  categories: boolean;
}

export interface StoreImportPreview {
  products: number;
  customers: number;
  orders: number;
  categories: number;
}

export interface StoreImportProgress {
  productsImported: number;
  productsFailed: number;
  customersImported: number;
  customersFailed: number;
  ordersImported: number;
  ordersFailed: number;
  categoriesImported: number;
  categoriesFailed: number;
  // Per-row retry-bokføring. Når en rad feiler på første forsøk legges den
  // i en retry-kø; etter at alle sider er strømmet, dreneres køen med
  // backoff (opp til to ekstra forsøk per rad). `retriesAttempted` teller
  // hvor mange retry-forsøk vi har gjort totalt; `retriesRecovered` teller
  // rader som faktisk lyktes etter en retry. Begge er valgfrie så eldre
  // rader uten feltene fortsatt parser.
  retriesAttempted?: number;
  retriesRecovered?: number;
  currentStage?: "products" | "customers" | "orders" | "categories" | "done";
  currentMessage?: string;
}

export interface StoreImportFailedRow {
  entity: "product" | "customer" | "order" | "category";
  externalId: string;
  error: string;
}

export const storeImportJobs = pgTable("store_import_jobs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  // Hvilken front importen tilhører (per-front scope).
  frontId: varchar("front_id").notNull(),
  platform: text("platform").notNull(), // StoreImportPlatform
  status: text("status").notNull().default("pending"), // StoreImportStatus
  // Hvilke entiteter brukeren har valgt å importere.
  scope: jsonb("scope").$type<StoreImportScope>().notNull().default(
    sql`'{"products":true,"customers":true,"orders":true,"categories":true}'::jsonb`,
  ),
  // URL/shop-domene for kilde-butikken — credentials ligger separat i
  // connector_secrets med id `store-import:<jobId>`.
  sourceUrl: text("source_url").notNull(),
  // Snapshot av preview-tellerne brukeren godkjente. Brukes som "expected"
  // i sluttsummeringen.
  previewSnapshot: jsonb("preview_snapshot").$type<StoreImportPreview | null>(),
  progress: jsonb("progress").$type<StoreImportProgress>().notNull().default(
    sql`'{"productsImported":0,"productsFailed":0,"customersImported":0,"customersFailed":0,"ordersImported":0,"ordersFailed":0,"categoriesImported":0,"categoriesFailed":0}'::jsonb`,
  ),
  // Inntil 50 rader med eksempel-feil for diagnostikk i UI.
  failedRowSamples: jsonb("failed_row_samples").$type<StoreImportFailedRow[]>().notNull().default(
    sql`'[]'::jsonb`,
  ),
  // Antall ganger jobben er retried (worker auto-retries opp til 3 ganger
  // ved transient-feil; brukeren kan retry manuelt etter terminal failure).
  attempts: integer("attempts").notNull().default(0),
  errorMessage: text("error_message"),
  // Kort menneskelig oppsummering når jobben er ferdig
  // ("Importerte 142 produkter, 31 kunder, 88 ordre. 4 rader feilet.").
  summary: text("summary"),
  startedAt: timestamp("started_at"),
  finishedAt: timestamp("finished_at"),
  createdBy: varchar("created_by"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  index("store_import_jobs_front_idx").on(t.frontId),
  index("store_import_jobs_status_idx").on(t.status),
  index("store_import_jobs_created_idx").on(t.createdAt),
]);

export const insertStoreImportJobSchema = createInsertSchema(storeImportJobs).omit({
  id: true,
  status: true,
  progress: true,
  failedRowSamples: true,
  attempts: true,
  errorMessage: true,
  summary: true,
  startedAt: true,
  finishedAt: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertStoreImportJob = z.infer<typeof insertStoreImportJobSchema>;
export type StoreImportJob = typeof storeImportJobs.$inferSelect;

// Preview-cache: lagrer siste preview pr. (frontId, platform, sourceUrl) i
// 30 minutter slik at "Start import"-knappen ikke trenger en ny round-trip
// til kilde-butikken etter at brukeren har klikket "Test og forhåndsvis".
// Implementeres som rå tabell istedenfor minne-cache så det overlever
// restart og er trygt på flere instanser.
export const storeImportPreviewCache = pgTable("store_import_preview_cache", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  frontId: varchar("front_id").notNull(),
  platform: text("platform").notNull(),
  sourceUrl: text("source_url").notNull(),
  preview: jsonb("preview").$type<StoreImportPreview>().notNull(),
  // Vi binder credentialsRef her også for at "Start"-endepunktet kan bruke
  // SAMME midlertidige creds som "Preview"-endepunktet skrev ned, uten å
  // tvinge brukeren til å skrive inn passordet to ganger. Slettes på
  // start/cancel/expiry.
  credentialsRef: text("credentials_ref").notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("store_import_preview_uq").on(t.frontId, t.platform, t.sourceUrl),
  index("store_import_preview_expires_idx").on(t.expiresAt),
]);

export type StoreImportPreviewCache = typeof storeImportPreviewCache.$inferSelect;
