// Task #2296 — DAM (Digital Asset Manager).
//
// Sentralt media-bibliotek for hele tenanten. Hver `assets`-rad er én
// opprinnelig fil; `asset_variants` holder de auto-genererte størrelsene
// (thumb / medium / full / square-1080 / og-image) som Sharp-pipelinen
// produserer. `product_assets` og `variant_assets` er mange-til-mange-
// koblinger så samme bilde kan brukes på flere produkter/varianter.
import { sql } from "drizzle-orm";
import {
  pgTable,
  text,
  varchar,
  timestamp,
  integer,
  boolean,
  index,
  jsonb,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

export const ASSET_TYPES = ["image", "video", "document", "audio"] as const;
export type AssetType = (typeof ASSET_TYPES)[number];

export const ASSET_STATUSES = ["uploading", "processing", "ready", "failed", "archived"] as const;
export type AssetStatus = (typeof ASSET_STATUSES)[number];

export const ASSET_ROLES = ["main", "gallery", "packaging", "lifestyle", "swatch", "video"] as const;
export type AssetRole = (typeof ASSET_ROLES)[number];

// =====================================================================
// assets — én rad pr. opprinnelig fil i DAM.
// =====================================================================
export const assets = pgTable("assets", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  brandId: varchar("brand_id"),
  type: text("type").notNull().default("image"),
  status: text("status").notNull().default("ready"),
  // Original-fil i objektlager (/objects/... eller absolutt URL).
  originalUrl: text("original_url").notNull(),
  filename: text("filename"),
  mimeType: text("mime_type"),
  width: integer("width"),
  height: integer("height"),
  byteSize: integer("byte_size"),
  // AI-tagging-output (objekter, farger, scenetype). Lagres som flat
  // string-array for enkelt søk; `aiTaggedAt` indikerer om jobben kjørt.
  aiTags: jsonb("ai_tags").$type<string[]>().default(sql`'[]'::jsonb`),
  aiTaggedAt: timestamp("ai_tagged_at"),
  // Alt-text per locale ({ nb: "...", en: "..." }). AI fyller default-
  // locale; admin kan overstyre.
  altTextTranslations: jsonb("alt_text_translations").$type<Record<string, string>>().default(sql`'{}'::jsonb`),
  // Smart-crop fokuspunkt (relative koords 0..1). Brukes ved nedskalering.
  focalX: integer("focal_x"), // 0..100
  focalY: integer("focal_y"),
  // Approval-state for foto før publisering.
  approvalStatus: text("approval_status").notNull().default("approved"), // draft|review|approved|rejected
  approvedBy: varchar("approved_by"),
  approvedAt: timestamp("approved_at"),
  uploadedBy: varchar("uploaded_by"),
  // Soft-delete så uhellsslett kan rulles tilbake.
  deletedAt: timestamp("deleted_at"),
  // Task #2496 — Rights/lisens-felter. `licenseType` defaulter til 'unknown'
  // for legacy-rader så vi kan filtrere på "trenger lisens-info" i UI.
  // `licenseExpiresAt` driver scheduler-jobben (varsel + auto-hide).
  // `licenseHiddenAt` settes når jobben automatisk skjuler asset-en;
  // egen kolonne (separat fra approvalStatus) så vi kan skille admin-
  // forkastelse fra automatisk lisens-utløp ved restore.
  licenseType: text("license_type").notNull().default("unknown"),
  licenseHolder: text("license_holder"),
  licenseProofUrl: text("license_proof_url"),
  licenseNotes: text("license_notes"),
  licenseExpiresAt: timestamp("license_expires_at"),
  licenseExpiryWarningSentAt: timestamp("license_expiry_warning_sent_at"),
  licenseHiddenAt: timestamp("license_hidden_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  index("assets_tenant_idx").on(t.tenantId),
  index("assets_brand_idx").on(t.brandId),
  index("assets_status_idx").on(t.status),
  index("assets_deleted_idx").on(t.deletedAt),
  index("assets_approval_idx").on(t.approvalStatus),
  index("assets_license_expires_idx").on(t.licenseExpiresAt),
  index("assets_license_type_idx").on(t.licenseType),
]);

export const insertAssetSchema = createInsertSchema(assets).omit({
  id: true, createdAt: true, updatedAt: true,
  aiTaggedAt: true, approvedAt: true, deletedAt: true,
});
export type InsertAsset = z.infer<typeof insertAssetSchema>;
export type Asset = typeof assets.$inferSelect;

// =====================================================================
// asset_variants — Sharp-genererte størrelses-/format-varianter.
// `label` = 'thumb' | 'medium' | 'full' | 'square-1080' | 'og-image'.
// =====================================================================
export const assetVariants = pgTable("asset_variants", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  assetId: varchar("asset_id").notNull(),
  label: text("label").notNull(),
  format: text("format").notNull().default("webp"),
  url: text("url").notNull(),
  width: integer("width").notNull(),
  height: integer("height").notNull(),
  byteSize: integer("byte_size"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("asset_variants_asset_label_format_uq").on(t.assetId, t.label, t.format),
  index("asset_variants_asset_idx").on(t.assetId),
]);

export type AssetVariant = typeof assetVariants.$inferSelect;

// =====================================================================
// product_assets — mange-til-mange mellom produkter og DAM-bilder.
// =====================================================================
export const productAssets = pgTable("product_assets", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  productId: varchar("product_id").notNull(),
  assetId: varchar("asset_id").notNull(),
  role: text("role").notNull().default("gallery"),
  position: integer("position").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("product_assets_product_asset_uq").on(t.productId, t.assetId),
  index("product_assets_product_idx").on(t.productId, t.position),
  index("product_assets_asset_idx").on(t.assetId),
]);

export type ProductAsset = typeof productAssets.$inferSelect;

// =====================================================================
// variant_assets — bilde pr. produkt-variant (f.eks. fargevarianter).
// =====================================================================
export const variantAssets = pgTable("variant_assets", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  variantId: varchar("variant_id").notNull(),
  assetId: varchar("asset_id").notNull(),
  position: integer("position").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("variant_assets_variant_asset_uq").on(t.variantId, t.assetId),
  index("variant_assets_variant_idx").on(t.variantId),
]);

export type VariantAsset = typeof variantAssets.$inferSelect;

// =====================================================================
// asset_collections — mappe-/kolleksjons-struktur i DAM.
// =====================================================================
export const assetCollections = pgTable("asset_collections", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  name: text("name").notNull(),
  description: text("description"),
  parentId: varchar("parent_id"),
  isSystem: boolean("is_system").notNull().default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  index("asset_collections_tenant_idx").on(t.tenantId),
  index("asset_collections_parent_idx").on(t.parentId),
]);

export type AssetCollection = typeof assetCollections.$inferSelect;

export const assetCollectionItems = pgTable("asset_collection_items", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  collectionId: varchar("collection_id").notNull(),
  assetId: varchar("asset_id").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("asset_collection_items_uq").on(t.collectionId, t.assetId),
  index("asset_collection_items_asset_idx").on(t.assetId),
]);

export type AssetCollectionItem = typeof assetCollectionItems.$inferSelect;

// =====================================================================
// asset_embeddings — Task #2439. Vektor-embedding pr. asset (CLIP-tekst-
// modell på AI-tag-listen + alt-text). Brukes til likhets-søk og
// duplikat-deteksjon i DAM-galleriet. Lagres som jsonb-array (ingen
// pgvector-extension i MVP-1; kosinus-likhet kalkuleres i applikasjonen).
// =====================================================================
export const assetEmbeddings = pgTable("asset_embeddings", {
  assetId: varchar("asset_id").primaryKey(),
  tenantId: varchar("tenant_id").notNull(),
  brandId: varchar("brand_id"),
  model: text("model").notNull(),
  embedding: jsonb("embedding").notNull().$type<number[]>(),
  // Antall dimensjoner — enkelt-validerbart uten å laste hele vektoren.
  dim: integer("dim").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  index("asset_embeddings_tenant_idx").on(t.tenantId),
  index("asset_embeddings_brand_idx").on(t.brandId),
]);

export type AssetEmbedding = typeof assetEmbeddings.$inferSelect;

// =====================================================================
// asset_tag_jobs — Task #2439. Job-kø for AI-tagging (GPT-4o vision /
// CLIP-adapter). Async-pipeline: upload-route enqueuer en job, en worker
// polling henter `queued` → `running` → `done|error`. `idempotencyKey`
// hindrer duplikat-jobber pr. (assetId, force-flag).
// =====================================================================
export const ASSET_TAG_JOB_STATUSES = ["queued", "running", "done", "error"] as const;
export type AssetTagJobStatus = (typeof ASSET_TAG_JOB_STATUSES)[number];

export const assetTagJobs = pgTable("asset_tag_jobs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  brandId: varchar("brand_id"),
  assetId: varchar("asset_id").notNull(),
  status: text("status").notNull().default("queued"),
  attempts: integer("attempts").notNull().default(0),
  lastError: text("last_error"),
  idempotencyKey: text("idempotency_key").notNull(),
  // Hvilken adapter som ble valgt ved kjøring (gpt-4o-vision | clip-stub).
  adapter: text("adapter"),
  startedAt: timestamp("started_at"),
  finishedAt: timestamp("finished_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("asset_tag_jobs_idem_uq").on(t.idempotencyKey),
  index("asset_tag_jobs_status_idx").on(t.status, t.createdAt),
  index("asset_tag_jobs_asset_idx").on(t.assetId),
  index("asset_tag_jobs_tenant_idx").on(t.tenantId),
]);

export type AssetTagJob = typeof assetTagJobs.$inferSelect;

// =====================================================================
// Task #2496 — DAM rights-management.
// Hver asset utvides med lisens-felter (`assets.license_*` over). Endringer
// audit-logges i `dam_license_history` med før/etter-snapshot, slik at vi
// kan svare på "hvem endret lisensen til dette bildet, når og hvorfor".
// `processDamLicenseExpiry` (scheduler) bruker `assets.license_expires_at`
// + `assets.license_hidden_at` for to ting:
//   1) Varsel 30 dager før utløp (én gang pr. asset, idempotent).
//   2) Skjul fra publisering ved utløp (`approval_status='rejected'` +
//      `license_hidden_at = now()`).
// =====================================================================
export const ASSET_LICENSE_TYPES = ["owned", "cc", "stockphoto", "licensed", "unknown"] as const;
export type AssetLicenseType = (typeof ASSET_LICENSE_TYPES)[number];

export const damLicenseHistory = pgTable("dam_license_history", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  assetId: varchar("asset_id").notNull(),
  // Hvilken handling: 'set' (lisens-data endret), 'auto_hidden' (utløp),
  // 'auto_expiry_warning' (30d-varsel), 'restored' (admin reverserte hide).
  action: text("action").notNull(),
  // Snapshot av lisens-feltene før og etter endring (null på første set).
  beforeJson: jsonb("before_json").$type<Record<string, unknown> | null>(),
  afterJson: jsonb("after_json").$type<Record<string, unknown>>().notNull(),
  actorId: varchar("actor_id"),
  reason: text("reason"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  index("dam_license_history_asset_idx").on(t.assetId, t.createdAt),
  index("dam_license_history_tenant_idx").on(t.tenantId, t.createdAt),
]);

export type DamLicenseHistory = typeof damLicenseHistory.$inferSelect;
