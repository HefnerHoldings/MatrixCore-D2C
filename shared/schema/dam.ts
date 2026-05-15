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
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  index("assets_tenant_idx").on(t.tenantId),
  index("assets_brand_idx").on(t.brandId),
  index("assets_status_idx").on(t.status),
  index("assets_deleted_idx").on(t.deletedAt),
  index("assets_approval_idx").on(t.approvalStatus),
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
