import { sql } from "drizzle-orm";
import { pgTable, text, varchar, timestamp, integer, index, uniqueIndex, jsonb, real, boolean } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import { productEconomics } from "./marketing";
import { adCreativeVariants } from "./marketing";

// Task #1882 — Pris-grunnmur. `basePriceOre` (omdøpt fra `base_price` via
// direkte ALTER TABLE — Drizzle-rename er blokkert per replit.md) tvinger
// enheten i kolonne-navnet slik at vi unngår 100x-feilfaktur-risiko ved
// multi-valuta. `compareAtPriceOre` er kampanje-/strikethrough-pris.
// `costPriceOre` er kost-prisen vi måler margin mot; `costBasisSource`
// styrer om verdien settes manuelt eller overskrives av den daglige
// PO-vektet-snitt-jobben.
export const products = pgTable("products", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  description: text("description"),
  economicsId: varchar("economics_id").references(() => productEconomics.id),
  status: text("status").notNull().default("active"),
  basePriceOre: integer("base_price_ore"),
  compareAtPriceOre: integer("compare_at_price_ore"),
  costPriceOre: integer("cost_price_ore"),
  costBasisSource: text("cost_basis_source").notNull().default("po_weighted_avg"),
  currency: text("currency").notNull().default("NOK"),
  weightGrams: integer("weight_grams"),
  lengthCm: integer("length_cm"),
  widthCm: integer("width_cm"),
  heightCm: integer("height_cm"),
  shippingServiceCode: text("shipping_service_code"),
  // Task #2011 (SS-1) — Denormalisert tags/synonymer for FTS-vekt C.
  // Vedlikeholdes externt (admin-CRUD eller SS-3-trigger). Den faktiske
  // `search_vector` (tsvector GENERATED ALWAYS AS STORED) er DB-only og
  // settes opp via `server/services/storefront-search-ensure.ts`.
  searchTerms: text("search_terms"),
  // Task #2490 — Booking & events MVP-1. Produkt-typen styrer hvilken
  // katalog-ressurs raden representerer:
  //   - "physical" (default) — fysisk vare med lager.
  //   - "digital"            — digital nedlastning / aktivering.
  //   - "service"            — tids-booking; refererer til `services.id`
  //                            via `attributes.serviceId`.
  //   - "event"              — event-billett-salg; refererer til
  //                            `events.id` via `attributes.eventId`.
  // Bookings/events lever i egne tabeller (shared/schema/booking.ts +
  // events.ts), men en `products`-rad er bindeleddet til den vanlige
  // katalogen, slik at storefront-listen og admin-ordre-listen kan
  // behandle alt som "produkter".
  productType: text("product_type").notNull().default("physical"),
  // Task #2294 — Multi-tenant. Et produkt eies alltid av ett brand (IP-eier).
  // `tenantId` + `organizationId` utledes via brand i write-stien — feltene
  // er denormaliserte for raske scope-queries og settes av bootstrap +
  // multi-tenant-middleware. NULL inntil bootstrap har kjørt.
  brandId: varchar("brand_id"),
  tenantId: varchar("tenant_id"),
  organizationId: varchar("organization_id"),
  // Task #2296 — PIM. masterStatus følger versjons-state-maskinen
  // (draft/review/approved/published/archived). currentVersionId peker på
  // siste publiserte rad i product_versions. attributes er fritt jsonb-felt
  // styrt av product_attribute_schemas pr. category.
  masterStatus: text("master_status").notNull().default("draft"),
  currentVersionId: varchar("current_version_id"),
  attributes: jsonb("attributes").$type<Record<string, unknown>>().default(sql`'{}'::jsonb`),
  category: text("category"),
  // Task #2492 — Marketplace MVP-1: produkt kan eies av en vendor (NULL =
  // plattform-eid). vendorCommissionBps overstyrer regelen i
  // vendor_commission_rules for dette spesifikke produktet (NULL = bruk regel).
  vendorId: varchar("vendor_id"),
  vendorCommissionBps: integer("vendor_commission_bps"),
  // Task #2493 — MVA-kategori (tax_rates.product_category-enum, f.eks
  // 'standard' / 'reduced' / 'ebook' / 'food'). NULL ⇒ tax-engine
  // bruker 'standard'. Settes per produkt fra PIM når avvikende sats.
  taxCategory: text("tax_category"),
  // Task #741 / #2381 — Eksterne import-kilder (Woo/Shopify/...). Per-front
  // dedup-nøkkel sammen med `sourceFrontId`. Skjemaet eier disse så
  // `db:push` ikke dropper dem mellom store-import-jobber.
  sourcePlatform: text("source_platform"),
  sourceId: text("source_id"),
  sourceFrontId: varchar("source_front_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("products_slug_idx").on(table.slug),
  index("products_brand_idx").on(table.brandId),
  index("products_tenant_idx").on(table.tenantId),
  index("products_organization_idx").on(table.organizationId),
  index("products_master_status_idx").on(table.masterStatus),
  uniqueIndex("products_source_per_front_uq")
    .on(table.sourceFrontId, table.sourcePlatform, table.sourceId)
    .where(sql`source_platform IS NOT NULL AND source_id IS NOT NULL AND source_front_id IS NOT NULL`),
]);

// Task #1882 — Pris-historikk. Insertes ved hver pris-mutasjon
// (`updateProductPrice` i `server/services/product-price-service.ts`),
// og brukes til margin-trend-grafen i ProduktDetaljDrawer.
export const productPriceHistory = pgTable("product_price_history", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  productId: varchar("product_id").references(() => products.id, { onDelete: "cascade" }).notNull(),
  basePriceOre: integer("base_price_ore"),
  compareAtPriceOre: integer("compare_at_price_ore"),
  costPriceOre: integer("cost_price_ore"),
  actorId: varchar("actor_id"),
  actorEmail: text("actor_email"),
  reason: text("reason"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("product_price_history_product_idx").on(table.productId, table.createdAt),
]);

export type ProductPriceHistory = typeof productPriceHistory.$inferSelect;

export const insertProductSchema = createInsertSchema(products).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertProduct = z.infer<typeof insertProductSchema>;
export type Product = typeof products.$inferSelect;

// Task #621 — Produktbilder. Et produkt kan ha 0..N bilder. `isPrimary`
// brukes av storefront for å vise hovedbildet i produktlister og
// produktsider; `sortOrder` bestemmer galleri-rekkefølgen. URL kan være
// en absolutt http(s)-URL eller en /objects/-bane fra Replit Object
// Storage (admin laster opp via `/api/admin/ads/upload-image`-rutaen
// som returnerer en /objects/-bane).
// Task #930 — `mediaKind` skiller mellom statiske bilder, video-klipp og
// 360°-spinn. `posterUrl` brukes til thumbnail/poster (video første-bilde
// eller spin360-default-frame). Eldre rader uten `media_kind` regnes som
// `image` via DEFAULT — alle gamle radene er allerede statiske bilder.
// Task #1884 — `variants` lagrer responsive bilde-varianter (thumb/medium/full
// i WebP+AVIF) generert av Sharp-pipelinen. `deleted_at` er soft-delete-
// markøren; lister filtrerer bort `deleted_at IS NOT NULL` slik at en
// uhellsslett kan rulles tilbake innen 30 dagers cleanup-vindu.
export interface ProductImageVariantSet {
  thumb?: { webp?: string; avif?: string; width: number; height: number };
  medium?: { webp?: string; avif?: string; width: number; height: number };
  full?: { webp?: string; avif?: string; width: number; height: number };
  original?: { width: number; height: number; bytes: number };
}

export const productImages = pgTable("product_images", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  productId: varchar("product_id").references(() => products.id, { onDelete: "cascade" }).notNull(),
  url: text("url").notNull(),
  alt: text("alt"),
  isPrimary: boolean("is_primary").default(false).notNull(),
  sortOrder: integer("sort_order").default(0).notNull(),
  mediaKind: text("media_kind").default("image").notNull(),
  posterUrl: text("poster_url"),
  // Task #1651 — `media_frame_count` lar admin overstyre antall frames i
  // en spin360-sprite eksplisitt. NULL/0 = "utled fra bildet" (klientens
  // gamle oppførsel der frames antas kvadratiske). Kun relevant for
  // `media_kind = 'spin360'`; ignoreres for image/video.
  mediaFrameCount: integer("media_frame_count"),
  // Task #1884 — Sharp-pipeline-output. NULL for rader som er importert
  // før pipelinen ble innført (de bruker fortsatt rå-URL).
  variants: jsonb("variants").$type<ProductImageVariantSet | null>(),
  // Task #1884 — soft-delete. Cleanup-jobben fjerner rader > 30 dager.
  deletedAt: timestamp("deleted_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("product_images_product_idx").on(table.productId),
  index("product_images_primary_idx").on(table.productId, table.isPrimary),
  index("product_images_deleted_idx").on(table.deletedAt),
]);

export const insertProductImageSchema = createInsertSchema(productImages).omit({
  id: true,
  createdAt: true,
});
export type InsertProductImage = z.infer<typeof insertProductImageSchema>;
export type ProductImage = typeof productImages.$inferSelect;

export const productProfiles = pgTable("product_profiles", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  productId: varchar("product_id").references(() => products.id).notNull(),
  summary: text("summary"),
  usps: jsonb("usps").$type<string[]>().default(sql`'[]'::jsonb`),
  allowedClaims: jsonb("allowed_claims").$type<string[]>().default(sql`'[]'::jsonb`),
  forbiddenClaims: jsonb("forbidden_claims").$type<string[]>().default(sql`'[]'::jsonb`),
  audiences: jsonb("audiences").$type<string[]>().default(sql`'[]'::jsonb`),
  objections: jsonb("objections").$type<string[]>().default(sql`'[]'::jsonb`),
  purchaseDrivers: jsonb("purchase_drivers").$type<string[]>().default(sql`'[]'::jsonb`),
  visualPriorityRule: text("visual_priority_rule"),
  ingredients: jsonb("ingredients").$type<Array<{ name: string; amount: string }>>(),
  // Task #1882 — `price_info` jsonb fjernet. Pris er nå utelukkende
  // `products.base_price_ore` + `products.currency`. Dropp-kolonnen
  // håndteres i `ensureStoreImportColumns` (DROP IF EXISTS).
  version: integer("version").default(1),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("product_profiles_product_idx").on(table.productId),
]);

export const insertProductProfileSchema = createInsertSchema(productProfiles).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertProductProfile = z.infer<typeof insertProductProfileSchema>;
export type ProductProfile = typeof productProfiles.$inferSelect;

export const brandbooks = pgTable("brandbooks", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  productId: varchar("product_id").references(() => products.id),
  name: text("name").notNull(),
  version: integer("version").default(1),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("brandbooks_product_idx").on(table.productId),
]);

export const insertBrandbookSchema = createInsertSchema(brandbooks).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertBrandbook = z.infer<typeof insertBrandbookSchema>;
export type Brandbook = typeof brandbooks.$inferSelect;

export const brandRules = pgTable("brand_rules", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  brandbookId: varchar("brandbook_id").references(() => brandbooks.id).notNull(),
  category: text("category").notNull(),
  ruleType: text("rule_type").notNull(),
  value: jsonb("value").notNull(),
  priority: integer("priority").default(0),
  platformException: text("platform_exception"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("brand_rules_brandbook_idx").on(table.brandbookId),
  index("brand_rules_category_idx").on(table.category),
]);

export const insertBrandRuleSchema = createInsertSchema(brandRules).omit({
  id: true,
  createdAt: true,
});
export type InsertBrandRule = z.infer<typeof insertBrandRuleSchema>;
export type BrandRule = typeof brandRules.$inferSelect;

export const creativeDna = pgTable("creative_dna", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  variantId: varchar("variant_id").references(() => adCreativeVariants.id),
  hook: text("hook"),
  trigger: text("trigger"),
  tone: text("tone"),
  formatPattern: text("format_pattern"),
  ctaType: text("cta_type"),
  funnelStage: text("funnel_stage"),
  platform: text("platform"),
  visualPriority: text("visual_priority"),
  productProminenceScore: real("product_prominence_score"),
  educationVsDirectScore: real("education_vs_direct_score"),
  trustVsAspirationScore: real("trust_vs_aspiration_score"),
  performanceData: jsonb("performance_data"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("creative_dna_variant_idx").on(table.variantId),
  index("creative_dna_hook_idx").on(table.hook),
  index("creative_dna_platform_idx").on(table.platform),
  index("creative_dna_funnel_idx").on(table.funnelStage),
]);

export const insertCreativeDnaSchema = createInsertSchema(creativeDna).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertCreativeDna = z.infer<typeof insertCreativeDnaSchema>;
export type CreativeDna = typeof creativeDna.$inferSelect;

export const productPlaybooks = pgTable("product_playbooks", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  productId: varchar("product_id").references(() => products.id).notNull(),
  winningPatterns: jsonb("winning_patterns").$type<Array<{ pattern: string; evidence: string; score: number }>>().default(sql`'[]'::jsonb`),
  losingPatterns: jsonb("losing_patterns").$type<Array<{ pattern: string; evidence: string; score: number }>>().default(sql`'[]'::jsonb`),
  hookRankings: jsonb("hook_rankings").$type<Array<{ hook: string; avgCtr: number; avgRoas: number; sampleSize: number }>>().default(sql`'[]'::jsonb`),
  toneRankings: jsonb("tone_rankings").$type<Array<{ tone: string; avgCtr: number; avgRoas: number; sampleSize: number }>>().default(sql`'[]'::jsonb`),
  platformInsights: jsonb("platform_insights").$type<Record<string, { bestHook: string; bestTone: string; avgRoas: number }>>(),
  lastUpdatedFrom: text("last_updated_from"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("product_playbooks_product_idx").on(table.productId),
]);

export const insertProductPlaybookSchema = createInsertSchema(productPlaybooks).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertProductPlaybook = z.infer<typeof insertProductPlaybookSchema>;
export type ProductPlaybook = typeof productPlaybooks.$inferSelect;

export const strategyBriefs = pgTable("strategy_briefs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  productId: varchar("product_id").references(() => products.id),
  goal: text("goal").notNull(),
  funnelStage: text("funnel_stage").notNull(),
  primaryHook: text("primary_hook"),
  secondaryHooks: jsonb("secondary_hooks").$type<string[]>().default(sql`'[]'::jsonb`),
  testVariables: jsonb("test_variables").$type<string[]>().default(sql`'[]'::jsonb`),
  fixedVariables: jsonb("fixed_variables").$type<string[]>().default(sql`'[]'::jsonb`),
  recommendedFormats: jsonb("recommended_formats").$type<string[]>().default(sql`'[]'::jsonb`),
  targetAudience: text("target_audience"),
  toneDirective: text("tone_directive"),
  briefJson: jsonb("brief_json"),
  status: text("status").notNull().default("draft"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("strategy_briefs_product_idx").on(table.productId),
  index("strategy_briefs_status_idx").on(table.status),
]);

export const insertStrategyBriefSchema = createInsertSchema(strategyBriefs).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertStrategyBrief = z.infer<typeof insertStrategyBriefSchema>;
export type StrategyBrief = typeof strategyBriefs.$inferSelect;

export const testHypotheses = pgTable("test_hypotheses", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  strategyBriefId: varchar("strategy_brief_id").references(() => strategyBriefs.id),
  hypothesis: text("hypothesis").notNull(),
  variable: text("variable").notNull(),
  expectedOutcome: text("expected_outcome"),
  actualOutcome: text("actual_outcome"),
  status: text("status").notNull().default("pending"),
  confidenceScore: real("confidence_score"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("test_hypotheses_brief_idx").on(table.strategyBriefId),
  index("test_hypotheses_status_idx").on(table.status),
]);

export const insertTestHypothesisSchema = createInsertSchema(testHypotheses).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertTestHypothesis = z.infer<typeof insertTestHypothesisSchema>;
export type TestHypothesis = typeof testHypotheses.$inferSelect;

export const llmRuns = pgTable("llm_runs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  engine: text("engine").notNull(),
  model: text("model").notNull(),
  inputTokens: integer("input_tokens").default(0),
  outputTokens: integer("output_tokens").default(0),
  durationMs: integer("duration_ms").default(0),
  status: text("status").notNull().default("success"),
  error: text("error"),
  metadata: jsonb("metadata"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("llm_runs_engine_idx").on(table.engine),
  index("llm_runs_created_idx").on(table.createdAt),
]);

export const insertLlmRunSchema = createInsertSchema(llmRuns).omit({
  id: true,
  createdAt: true,
});
export type InsertLlmRun = z.infer<typeof insertLlmRunSchema>;
export type LlmRun = typeof llmRuns.$inferSelect;

export const orchestrationRuns = pgTable("orchestration_runs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  pipelineType: text("pipeline_type").notNull(),
  status: text("status").notNull().default("running"),
  steps: jsonb("steps").$type<Array<{ engine: string; status: string; durationMs?: number; error?: string }>>().default(sql`'[]'::jsonb`),
  inputData: jsonb("input_data"),
  outputData: jsonb("output_data"),
  totalDurationMs: integer("total_duration_ms"),
  error: text("error"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  completedAt: timestamp("completed_at"),
}, (table) => [
  index("orchestration_runs_pipeline_idx").on(table.pipelineType),
  index("orchestration_runs_status_idx").on(table.status),
  index("orchestration_runs_created_idx").on(table.createdAt),
]);

export const insertOrchestrationRunSchema = createInsertSchema(orchestrationRuns).omit({
  id: true,
  createdAt: true,
  completedAt: true,
});
export type InsertOrchestrationRun = z.infer<typeof insertOrchestrationRunSchema>;
export type OrchestrationRun = typeof orchestrationRuns.$inferSelect;

export const GALLERY_CATEGORIES = {
  product: { label: "Produkt", subCategories: ["flaske-front", "lokk", "tablett", "etikett", "innpakning", "annet"] },
  studio: { label: "Studio", subCategories: ["pack-shot", "flatlay", "beauty", "annet"] },
  lifestyle: { label: "Lifestyle", subCategories: ["in-use", "morgen", "sol", "strand", "trening", "annet"] },
  rendered: { label: "Rendered", subCategories: ["ai-generert", "mockup", "annet"] },
  logo: { label: "Logo", subCategories: ["primær", "sekundær", "ikon", "annet"] },
  graphic: { label: "Grafikk", subCategories: ["social", "banner", "print", "annet"] },
  video: { label: "Video", subCategories: ["produkt", "testimonial", "how-to", "stories", "annet"] },
  other: { label: "Annet", subCategories: [] },
} as const;

export type GalleryCategory = keyof typeof GALLERY_CATEGORIES;

export const CANONICAL_ANGLES = ["front", "side", "45deg", "detalj", "tablett", "top", "back"] as const;
export type CanonicalAngle = typeof CANONICAL_ANGLES[number];

export interface AiAnalysisResult {
  suggestedCategory?: string;
  suggestedSubCategory?: string;
  suggestedTags?: string[];
  objectsDetected?: string[];
  dominantColors?: string[];
  qualityScore?: number;
  qualityDetails?: { resolution: string; sharpness: string; composition: string };
  description?: string;
}

export const brandGalleryAssets = pgTable("brand_gallery_assets", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  productId: varchar("product_id").references(() => products.id),
  category: text("category").notNull().default("other"),
  subCategory: text("sub_category"),
  name: text("name").notNull(),
  url: text("url").notNull(),
  objectPath: text("object_path"),
  mimeType: text("mime_type"),
  fileSize: integer("file_size"),
  width: integer("width"),
  height: integer("height"),
  tags: jsonb("tags").$type<string[]>().default(sql`'[]'::jsonb`),
  metadata: jsonb("metadata").$type<Record<string, unknown>>(),
  sortOrder: integer("sort_order").default(0),
  canonicalReference: boolean("canonical_reference").default(false),
  canonicalAngle: text("canonical_angle"),
  // Legacy "reference" fields still written by server/routes/creative-intelligence.ts.
  // Kept on the schema so drizzle-kit push doesn't ask whether they're being renamed
  // to canonicalReference / canonicalAngle.
  isCanonicalReference: text("is_canonical_reference"),
  referenceAngle: text("reference_angle"),
  referenceType: text("reference_type"),
  duration: integer("duration"),
  thumbnailUrl: text("thumbnail_url"),
  format: text("format"),
  qualityScore: real("quality_score"),
  dominantColors: jsonb("dominant_colors").$type<string[]>().default(sql`'[]'::jsonb`),
  aiAnalysis: jsonb("ai_analysis").$type<AiAnalysisResult>(),
  approved: boolean("approved").default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("brand_gallery_product_idx").on(table.productId),
  index("brand_gallery_category_idx").on(table.category),
  index("brand_gallery_subcategory_idx").on(table.subCategory),
  index("brand_gallery_canonical_idx").on(table.canonicalReference),
  index("brand_gallery_approved_idx").on(table.approved),
]);

export const insertBrandGalleryAssetSchema = createInsertSchema(brandGalleryAssets).omit({
  id: true,
  createdAt: true,
});
export type InsertBrandGalleryAsset = z.infer<typeof insertBrandGalleryAssetSchema>;
export type BrandGalleryAsset = typeof brandGalleryAssets.$inferSelect;

export const brandResearchScans = pgTable("brand_research_scans", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  productId: varchar("product_id").references(() => products.id),
  domain: text("domain").notNull(),
  pages: jsonb("pages").$type<Array<{ url: string; title: string; description: string; screenshot?: string }>>().default(sql`'[]'::jsonb`),
  extractedTexts: jsonb("extracted_texts").$type<Array<{ page: string; headings: string[]; paragraphs: string[]; ctas: string[] }>>().default(sql`'[]'::jsonb`),
  extractedImages: jsonb("extracted_images").$type<Array<{ url: string; alt: string; page: string; type: string }>>().default(sql`'[]'::jsonb`),
  brandVoiceAnalysis: jsonb("brand_voice_analysis").$type<{
    toneWords: string[];
    avoidWords: string[];
    voiceStyle: string;
    colorPalette: string[];
    typography: string[];
    keyMessages: string[];
    emotionalTone: string;
    targetAudienceInferred: string;
    brandPersonality: string;
    visualStyle: string;
  }>(),
  status: text("status").notNull().default("pending"),
  error: text("error"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  completedAt: timestamp("completed_at"),
}, (table) => [
  index("brand_research_product_idx").on(table.productId),
  index("brand_research_status_idx").on(table.status),
]);

export const insertBrandResearchScanSchema = createInsertSchema(brandResearchScans).omit({
  id: true,
  createdAt: true,
  completedAt: true,
});
export type InsertBrandResearchScan = z.infer<typeof insertBrandResearchScanSchema>;
export type BrandResearchScan = typeof brandResearchScans.$inferSelect;

export const generationEngines = pgTable("generation_engines", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  type: text("type").notNull().default("image"),
  provider: text("provider").notNull(),
  modelId: text("model_id").notNull(),
  priority: integer("priority").default(0),
  costPerGeneration: real("cost_per_generation").default(0),
  available: text("available").notNull().default("active"),
  capabilities: jsonb("capabilities").$type<{
    modes: string[];
    maxResolution?: string;
    supportsEditing?: boolean;
    supportsVideo?: boolean;
  }>(),
  config: jsonb("config").$type<Record<string, unknown>>(),
  stats: jsonb("stats").$type<{
    totalGenerations: number;
    totalPassed: number;
    passRate: number;
    avgScore: number;
    byContentType: Record<string, { generations: number; passed: number; passRate: number }>;
  }>(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("gen_engines_slug_idx").on(table.slug),
  index("gen_engines_type_idx").on(table.type),
  index("gen_engines_priority_idx").on(table.priority),
]);

export const insertGenerationEngineSchema = createInsertSchema(generationEngines).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertGenerationEngine = z.infer<typeof insertGenerationEngineSchema>;
export type GenerationEngine = typeof generationEngines.$inferSelect;

export const qualityGateEvaluations = pgTable("quality_gate_evaluations", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  generationId: text("generation_id"),
  engineSlug: text("engine_slug"),
  contentType: text("content_type").notNull().default("image"),
  prompt: text("prompt"),
  imageUrl: text("image_url"),
  overallScore: integer("overall_score").default(0),
  passed: text("passed").notNull().default("false"),
  scores: jsonb("scores").$type<{
    composition: number;
    brandMatch: number;
    productAccuracy: number;
    technicalQuality: number;
    audienceRelevance: number;
    messageMatch: number;
  }>(),
  feedback: jsonb("feedback").$type<{
    strengths: string[];
    weaknesses: string[];
    suggestions: string[];
    improvedPrompt?: string;
  }>(),
  productReferenceUsed: text("product_reference_used"),
  perspectiveMatch: text("perspective_match"),
  attemptNumber: integer("attempt_number").default(1),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("qg_eval_generation_idx").on(table.generationId),
  index("qg_eval_engine_idx").on(table.engineSlug),
  index("qg_eval_passed_idx").on(table.passed),
]);

export const insertQualityGateEvaluationSchema = createInsertSchema(qualityGateEvaluations).omit({
  id: true,
  createdAt: true,
});
export type InsertQualityGateEvaluation = z.infer<typeof insertQualityGateEvaluationSchema>;
export type QualityGateEvaluation = typeof qualityGateEvaluations.$inferSelect;

export const generationAttempts = pgTable("generation_attempts", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  groupId: text("group_id").notNull(),
  attemptNumber: integer("attempt_number").notNull().default(1),
  engineSlug: text("engine_slug").notNull(),
  prompt: text("prompt").notNull(),
  contentType: text("content_type").notNull().default("image"),
  resultUrl: text("result_url"),
  qualityScore: integer("quality_score"),
  passed: text("passed").notNull().default("false"),
  feedback: jsonb("feedback").$type<{
    strengths: string[];
    weaknesses: string[];
    suggestions: string[];
    improvedPrompt?: string;
  }>(),
  durationMs: integer("duration_ms"),
  status: text("status").notNull().default("pending"),
  error: text("error"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("gen_attempts_group_idx").on(table.groupId),
  index("gen_attempts_engine_idx").on(table.engineSlug),
  index("gen_attempts_status_idx").on(table.status),
]);

export const insertGenerationAttemptSchema = createInsertSchema(generationAttempts).omit({
  id: true,
  createdAt: true,
});
export type InsertGenerationAttempt = z.infer<typeof insertGenerationAttemptSchema>;
export type GenerationAttempt = typeof generationAttempts.$inferSelect;

export const autopilotConfig = pgTable("autopilot_config", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  enabled: boolean("enabled").default(false).notNull(),
  scheduleDayOfWeek: integer("schedule_day_of_week").default(1).notNull(),
  scheduleHour: integer("schedule_hour").default(8).notNull(),
  textsPerRun: integer("texts_per_run").default(5).notNull(),
  imagesPerRun: integer("images_per_run").default(3).notNull(),
  videosPerRun: integer("videos_per_run").default(1).notNull(),
  landingPagesPerRun: integer("landing_pages_per_run").default(1).notNull(),
  qualityGateThreshold: integer("quality_gate_threshold").default(60).notNull(),
  targetProductSlugs: jsonb("target_product_slugs").$type<string[]>().default(sql`'[]'::jsonb`),
  notifyOnComplete: boolean("notify_on_complete").default(true).notNull(),
  lastRunAt: timestamp("last_run_at"),
  nextRunAt: timestamp("next_run_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const insertAutopilotConfigSchema = createInsertSchema(autopilotConfig).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertAutopilotConfig = z.infer<typeof insertAutopilotConfigSchema>;
export type AutopilotConfig = typeof autopilotConfig.$inferSelect;

export const autopilotRuns = pgTable("autopilot_runs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  status: text("status").notNull().default("running"),
  triggeredBy: text("triggered_by").notNull().default("scheduler"),
  textsGenerated: integer("texts_generated").default(0),
  imagesGenerated: integer("images_generated").default(0),
  videosGenerated: integer("videos_generated").default(0),
  landingPagesGenerated: integer("landing_pages_generated").default(0),
  qualityGatePassRate: real("quality_gate_pass_rate"),
  qualityGateAvgScore: real("quality_gate_avg_score"),
  approvedCount: integer("approved_count").default(0),
  rejectedCount: integer("rejected_count").default(0),
  pendingCount: integer("pending_count").default(0),
  playbookUpdated: boolean("playbook_updated").default(false),
  analysisRunId: varchar("analysis_run_id"),
  strategyBriefSummary: text("strategy_brief_summary"),
  segmentInsights: jsonb("segment_insights").$type<Array<{ segment: string; count: number; recommendation: string }>>().default(sql`'[]'::jsonb`),
  targetingSuggestions: jsonb("targeting_suggestions").$type<Array<{ creative: string; targetSegment: string; rationale: string; expectedRoas: number }>>().default(sql`'[]'::jsonb`),
  error: text("error"),
  durationMs: integer("duration_ms"),
  startedAt: timestamp("started_at").defaultNow().notNull(),
  completedAt: timestamp("completed_at"),
}, (table) => [
  index("autopilot_runs_status_idx").on(table.status),
  index("autopilot_runs_started_idx").on(table.startedAt),
]);

export const insertAutopilotRunSchema = createInsertSchema(autopilotRuns).omit({
  id: true,
  startedAt: true,
  completedAt: true,
});
export type InsertAutopilotRun = z.infer<typeof insertAutopilotRunSchema>;
export type AutopilotRun = typeof autopilotRuns.$inferSelect;

export const autopilotReviewItems = pgTable("autopilot_review_items", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  runId: varchar("run_id").notNull(),
  assetType: text("asset_type").notNull().default("text"),
  title: text("title").notNull(),
  previewContent: text("preview_content"),
  imageUrl: text("image_url"),
  videoUrl: text("video_url"),
  landingPageHtml: text("landing_page_html"),
  qualityGateScore: integer("quality_gate_score").default(0),
  qualityGatePassed: boolean("quality_gate_passed").default(false),
  qualityGateFeedback: jsonb("quality_gate_feedback").$type<{ strengths: string[]; weaknesses: string[]; suggestions: string[] }>(),
  targetingRecommendation: jsonb("targeting_recommendation").$type<{
    targetSegment: string;
    demographicProfile: string;
    bestPlacement: string;
    expectedRoas: number;
    rationale: string;
  }>(),
  creativeDnaSnapshot: jsonb("creative_dna_snapshot").$type<{
    hookCategory: string;
    tone: string;
    ctaType: string;
    funnelStage: string;
    platform: string;
  }>(),
  reviewStatus: text("review_status").notNull().default("pending"),
  reviewedBy: varchar("reviewed_by"),
  reviewFeedback: text("review_feedback"),
  reviewedAt: timestamp("reviewed_at"),
  productSlug: text("product_slug"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("autopilot_review_run_idx").on(table.runId),
  index("autopilot_review_status_idx").on(table.reviewStatus),
  index("autopilot_review_type_idx").on(table.assetType),
  index("autopilot_review_product_idx").on(table.productSlug),
]);

export const insertAutopilotReviewItemSchema = createInsertSchema(autopilotReviewItems).omit({
  id: true,
  createdAt: true,
});
export type InsertAutopilotReviewItem = z.infer<typeof insertAutopilotReviewItemSchema>;
export type AutopilotReviewItem = typeof autopilotReviewItems.$inferSelect;

export const productInventory = pgTable("product_inventory", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  sku: text("sku").notNull().unique(),
  productId: varchar("product_id").references(() => products.id),
  wooProductId: text("woo_product_id"),
  productName: text("product_name").notNull(),
  stockQuantity: integer("stock_quantity").default(0).notNull(),
  lowStockThreshold: integer("low_stock_threshold").default(10).notNull(),
  stockStatus: text("stock_status").default("instock").notNull(),
  manageStock: boolean("manage_stock").default(true).notNull(),
  // Task #450: kanonisk pris i øre. Brukes av bulk-pris-importen som
  // SKU-nøklet sannhetskilde for pris i admin-flyten. NULL = ikke satt.
  priceOre: integer("price_ore"),
  expiresAt: timestamp("expires_at"),
  // Task #1883: optimistic-locking-versjon. Bumpes for hver mutasjon
  // (manuell justering, transfer ship/receive, PO-mottak, ordre-
  // decrement). Klienten sender inn forventet versjon i `If-Match`-
  // stil; ved mismatch returnerer serveren 409 INVENTORY_VERSION_
  // MISMATCH istedenfor å overskrive en parallell endring.
  version: integer("version").default(0).notNull(),
  // Task #2249-followup — ABC/XYZ-klassifisering eies av Drizzle-skjemaet slik
  // at `db:push --force` ikke dropper kolonnene. Påfylles av
  // `runWeeklyAbcXyzClassification` (server/services/demand-forecast.ts).
  abcClass: text("abc_class"),
  xyzClass: text("xyz_class"),
  abcXyzClassifiedAt: timestamp("abc_xyz_classified_at"),
  lastSyncedAt: timestamp("last_synced_at").defaultNow().notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("product_inventory_sku_idx").on(table.sku),
  index("product_inventory_product_idx").on(table.productId),
  index("product_inventory_stock_idx").on(table.stockQuantity),
]);

export const insertProductInventorySchema = createInsertSchema(productInventory).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertProductInventory = z.infer<typeof insertProductInventorySchema>;
export type ProductInventory = typeof productInventory.$inferSelect;

// =====================================================================
// Task #1885 — Produkt-varianter (bak feature flag).
// Lar et produkt ha 1..N varianter (størrelse, smak, farge etc.) hvor
// hver variant har egen SKU og pris. UI ikke bygget enda — tabellen
// finnes så storefront/checkout/inventory kan kobles på senere uten
// nytt schema-løft.
// =====================================================================
export const productVariants = pgTable("product_variants", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  productId: varchar("product_id").references(() => products.id, { onDelete: "cascade" }).notNull(),
  sku: text("sku").notNull().unique(),
  name: text("name").notNull(),
  // `priceOre` = absolutt pris for varianten. `priceOverrideOre` = positivt
  // eller negativt øre-delta som legges til foreldrepris (lar admin sette
  // "+ 50 kr for L-størrelse" uten å duplisere hele prisstrukturen).
  // Storefront skal foretrekke `priceOre` når den er satt; ellers
  // `parent.basePriceOre + priceOverrideOre`.
  priceOre: integer("price_ore"),
  priceOverrideOre: integer("price_override_ore"),
  currency: text("currency"),
  // `inventoryOffset` lar varianten dele lager med foreldreproduktet, men
  // reservere/legge til et tilleggslager (positivt = mer, negativt = mindre).
  // 0 = identisk med foreldrelager.
  inventoryOffset: integer("inventory_offset").default(0).notNull(),
  attributes: jsonb("attributes").$type<Record<string, string>>().default(sql`'{}'::jsonb`),
  isDefault: boolean("is_default").default(false).notNull(),
  sortOrder: integer("sort_order").default(0).notNull(),
  // Task #2296 — Variant-matrise. axisValues holder { aksenavn → verdi }
  // (f.eks. {"Størrelse":"L","Farge":"Rød"}) slik at samme aksenavn-set
  // kan brukes til bulk-update. Dimensjoner brukes av frakt-kalkulator.
  ean: text("ean"),
  gtin: text("gtin"),
  weightGrams: integer("weight_grams"),
  lengthCm: integer("length_cm"),
  widthCm: integer("width_cm"),
  heightCm: integer("height_cm"),
  inventoryQty: integer("inventory_qty").notNull().default(0),
  axisValues: jsonb("axis_values").$type<Record<string, string>>().default(sql`'{}'::jsonb`),
  variantStatus: text("status").notNull().default("active"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("product_variants_product_idx").on(table.productId),
  index("product_variants_sku_idx").on(table.sku),
]);

export const insertProductVariantSchema = createInsertSchema(productVariants).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertProductVariant = z.infer<typeof insertProductVariantSchema>;
export type ProductVariant = typeof productVariants.$inferSelect;

// =====================================================================
// Task #1885 — Produkt-kategorier i DB (erstatter hardkodet
// vita-pura-product-categories.ts mapping). Mange-til-mange kobles via
// product_category_assignments. Inntil migrering er fullført fungerer
// begge i parallell.
// =====================================================================
export const productCategories = pgTable("product_categories", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  description: text("description"),
  sortOrder: integer("sort_order").default(0).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("product_categories_slug_idx").on(table.slug),
]);

export const insertProductCategorySchema = createInsertSchema(productCategories).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertProductCategory = z.infer<typeof insertProductCategorySchema>;
export type ProductCategory = typeof productCategories.$inferSelect;

export const productCategoryAssignments = pgTable("product_category_assignments", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  productId: varchar("product_id").references(() => products.id, { onDelete: "cascade" }).notNull(),
  categoryId: varchar("category_id").references(() => productCategories.id, { onDelete: "cascade" }).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("product_category_assignments_product_idx").on(table.productId),
  index("product_category_assignments_category_idx").on(table.categoryId),
]);

export const insertProductCategoryAssignmentSchema = createInsertSchema(productCategoryAssignments).omit({
  id: true,
  createdAt: true,
});
export type InsertProductCategoryAssignment = z.infer<typeof insertProductCategoryAssignmentSchema>;
export type ProductCategoryAssignment = typeof productCategoryAssignments.$inferSelect;

// =====================================================================
// Task #612 — AI-pulsen / Insights-motor (Bolk 6)
// Daglig anbefaling som vises i PulseToppen 1C. Én rad per (front, dag),
// generert av server/services/insights-engine.ts. Status sporer
// livssyklusen: pending → shown → (skipped|acted).
// =====================================================================
export const AI_PULSE_SEVERITIES = ["info", "warn", "alert"] as const;
export type AiPulseSeverity = typeof AI_PULSE_SEVERITIES[number];

export const AI_PULSE_STATUSES = ["pending", "shown", "skipped", "acted"] as const;
export type AiPulseStatus = typeof AI_PULSE_STATUSES[number];

export const AI_PULSE_SIGNAL_TYPES = [
  "stock_out",
  "stock_low",
  "roas_drop",
  "conversion_drop",
  "tracking_failure",
  "sync_failure",
  "content_gap",
  "no_signal",
] as const;
export type AiPulseSignalType = typeof AI_PULSE_SIGNAL_TYPES[number];

export const aiPulseInsights = pgTable("ai_pulse_insights", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  // null = system-bred (ingen aktiv front). Per-front anbefalinger ellers.
  frontId: varchar("front_id"),
  // Dato-streng YYYY-MM-DD i Europe/Oslo for å garantere én rad per dag
  // uavhengig av tidssone-konvertering på server vs. cron.
  dateKey: text("date_key").notNull(),
  signalType: text("signal_type").notNull(),
  signalScore: real("signal_score").default(0).notNull(),
  severity: text("severity").notNull().default("info"),
  title: text("title").notNull(),
  message: text("message").notNull(),
  // CTA — primær-handling. Tab/hub er valgfri (ingen → ren info-pulse).
  actionLabel: text("action_label"),
  actionTab: text("action_tab"),
  actionHub: text("action_hub"),
  actionPayload: jsonb("action_payload"),
  // Råsignal-data brukt til å bygge anbefalingen — for debug/læring.
  signalData: jsonb("signal_data"),
  status: text("status").notNull().default("pending"),
  // LLM-metadata for kvalitetsmåling.
  llmProvider: text("llm_provider"),
  llmModel: text("llm_model"),
  llmFallbackUsed: boolean("llm_fallback_used").default(false).notNull(),
  shownAt: timestamp("shown_at"),
  skippedAt: timestamp("skipped_at"),
  actedAt: timestamp("acted_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  // Per (front, dag) skal det normalt finnes én rad. Tjenesten passer på å
  // sjekke før insert, så vi har ikke en hard unique constraint (NULL-
  // semantikk i Postgres ville uansett tillatt flere NULL-frontId per dag).
  index("ai_pulse_date_idx").on(table.dateKey),
  index("ai_pulse_front_date_idx").on(table.frontId, table.dateKey),
  index("ai_pulse_status_idx").on(table.status),
  index("ai_pulse_signal_idx").on(table.signalType),
]);

export const insertAiPulseInsightSchema = createInsertSchema(aiPulseInsights).omit({
  id: true,
  createdAt: true,
});
export type InsertAiPulseInsight = z.infer<typeof insertAiPulseInsightSchema>;
export type AiPulseInsight = typeof aiPulseInsights.$inferSelect;

// Task #922 — Per-produkt funnel-events fra storefront (`view_item`,
// `add_to_cart`, `begin_checkout`). Persisteres fra `/tracking/event`
// når payload inneholder en `productSlug`, slik at admin-rapporten kan
// vise konverteringstrakten View → Cart → Purchase per produkt.
//
// Purchase-tallet hentes fra `order_items` (autoritativ kilde) og slås
// sammen med disse event-tallene per `productSlug`.
//
// Task #1411 — `view_item_scroll` mottas på wire med
// `payload.threshold ∈ {50, 90}` og lagres som `view_item_scroll_50` /
// `view_item_scroll_90` i `event_name`-kolonnen, slik at vi slipper en
// schema-migrering for å legge til en egen `threshold`-kolonne. Aggregat-
// spørringen i `storefront-analytics.ts` plukker dem opp via prefiks.
export const STOREFRONT_PRODUCT_EVENT_NAMES = [
  "view_item",
  "add_to_cart",
  "begin_checkout",
  "view_item_scroll",
] as const;
export type StorefrontProductEventName = typeof STOREFRONT_PRODUCT_EVENT_NAMES[number];

/** Lovlige scroll-terskler for `view_item_scroll`. Andre verdier ignoreres. */
export const STOREFRONT_SCROLL_THRESHOLDS = [50, 90] as const;
export type StorefrontScrollThreshold = typeof STOREFRONT_SCROLL_THRESHOLDS[number];

export const storefrontProductEvents = pgTable("storefront_product_events", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  frontId: varchar("front_id"),
  eventName: text("event_name").notNull(),
  productSlug: text("product_slug").notNull(),
  productId: varchar("product_id"),
  sessionId: varchar("session_id"),
  visitorHash: text("visitor_hash"),
  customerId: varchar("customer_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("sfp_events_front_idx").on(table.frontId),
  index("sfp_events_event_idx").on(table.eventName),
  index("sfp_events_product_idx").on(table.productSlug),
  index("sfp_events_created_idx").on(table.createdAt),
]);

export const insertStorefrontProductEventSchema = createInsertSchema(storefrontProductEvents).omit({
  id: true,
  createdAt: true,
});
export type InsertStorefrontProductEvent = z.infer<typeof insertStorefrontProductEventSchema>;
export type StorefrontProductEvent = typeof storefrontProductEvents.$inferSelect;

// Task #1514 — Per-artikkel scroll-engasjement-events fra storefront
// (`view_article`, `view_article_scroll`). Speiler mønsteret fra
// `storefront_product_events` (Task #922 + #1411), men med `article_slug`
// i stedet for `product_slug` så innholds-teamet kan rangere artikler
// etter "lese-fullføring" og prioritere oppdatering av artikler som
// mister leseren tidlig.
//
// `view_article_scroll` mottas på wire med `payload.threshold ∈ {50, 90}`
// og lagres som `view_article_scroll_50` / `view_article_scroll_90` i
// `event_name`-kolonnen — samme prefiks-trick som for produkt-events,
// så aggregat-spørringen i `storefront-analytics.ts` slipper å lese JSON.
export const STOREFRONT_ARTICLE_EVENT_NAMES = [
  "view_article",
  "view_article_scroll",
] as const;
export type StorefrontArticleEventName = typeof STOREFRONT_ARTICLE_EVENT_NAMES[number];

export const storefrontArticleEvents = pgTable("storefront_article_events", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  frontId: varchar("front_id"),
  eventName: text("event_name").notNull(),
  articleSlug: text("article_slug").notNull(),
  sessionId: varchar("session_id"),
  visitorHash: text("visitor_hash"),
  customerId: varchar("customer_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("sfa_events_front_idx").on(table.frontId),
  index("sfa_events_event_idx").on(table.eventName),
  index("sfa_events_article_idx").on(table.articleSlug),
  index("sfa_events_created_idx").on(table.createdAt),
]);

export const insertStorefrontArticleEventSchema = createInsertSchema(storefrontArticleEvents).omit({
  id: true,
  createdAt: true,
});
export type InsertStorefrontArticleEvent = z.infer<typeof insertStorefrontArticleEventSchema>;
export type StorefrontArticleEvent = typeof storefrontArticleEvents.$inferSelect;
