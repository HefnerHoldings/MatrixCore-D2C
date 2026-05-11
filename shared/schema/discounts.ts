// Task #1963 — Rabatt R-1.
//
// Egen modul for `discount_codes` + det nye `discount_code_uses`-sporet
// som lar oss:
//   1. Refund-aware telleverk:        en rad per innløsning, status
//      (`active`/`refunded`/`cancelled`) styrer om koden er forbrukt.
//   2. `maxUsesPerCustomer`-håndhevelse: vi teller aktive innløsninger
//      pr. kunde (id, ellers e-post/telefon-fallback for gjest).
//   3. Admin-revisjon: nøyaktig hvilke ordrer som har brukt hver kode.
//
// Tabellen er flyttet ut av `system.ts` for konvensjons-ryddighet —
// `system.ts` re-eksporterer fortsatt symbolene så ingen import-stier
// brekker.
import { sql } from "drizzle-orm";
import {
  pgTable,
  text,
  varchar,
  timestamp,
  boolean,
  integer,
  index,
  jsonb,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

// Task #1965 — Promotion-paraply + segment-targeting (R-3).
//
// Felles regelsett som lever som JSONB på `discount_codes` (og senere
// `multi_subscription_discount_rules`). Alle felt er valgfrie — en
// rad uten `audienceRules` betyr "alle kunder" (bakoverkompatibel).
//
// Resolveren i `server/services/promotion-segment-resolver.ts` tar
// dette objektet + en kunde-snapshot og returnerer match/no-match med
// menneskelesbar begrunnelse pr. regel (brukes i checkout, apply og i
// "Test mot kunde"-debug i admin-drawer).
export const RFM_TIERS = [
  "Champions", "Loyal Customers", "Potential Loyalists",
  "New Customers", "Promising", "Need Attention", "About To Sleep",
  "At Risk", "Cannot Lose Them", "Hibernating", "Lost",
] as const;

export const promotionAudienceRulesSchema = z.object({
  firstOrderOnly: z.boolean().optional(),
  customerTags: z.array(z.string().max(60)).max(40).optional(),
  customerSegmentId: z.string().max(100).nullable().optional(),
  rfmTier: z.array(z.string().max(40)).max(20).optional(),
  hasActiveSubscription: z.boolean().nullable().optional(),
  geoCountry: z.array(z.string().length(2)).max(60).optional(),
  minOrderCount: z.number().int().min(0).max(10000).nullable().optional(),
}).strict();
export type PromotionAudienceRules = z.infer<typeof promotionAudienceRulesSchema>;

export const PROMOTION_TRIGGER_KINDS = ["code", "auto"] as const;
export type PromotionTriggerKind = (typeof PROMOTION_TRIGGER_KINDS)[number];

export const PROMOTION_APPLIES_TO = ["all", "subscription", "one_time"] as const;
export type PromotionAppliesTo = (typeof PROMOTION_APPLIES_TO)[number];

export const PROMOTION_STACK_KINDS = [
  "loyalty",        // Lojalitets-rabatt fra subscription-pricing
  "multi_sub",      // Multi-abo-rabatt (M-5)
  "code",           // Annen kupongkode
  "auto",           // Annen automatisk promotion
  "phase",          // Plan-fase / kampanje-fase
] as const;
export type PromotionStackKind = (typeof PROMOTION_STACK_KINDS)[number];

// Task #1966 — Avanserte rabatt-typer (R-4).
//
// `tiered`        : trapp-rabatt — discountValue fra `tiers` velges etter
//                   den HØYESTE matchende `minOrderValueOre`.
// `bxgy`          : "kjøp X få Y gratis" — billigste matchende vare(r)
//                   trekkes fra. `getProductIds` valgfritt; tom liste =
//                   "samme som de kjøpte" (greedy, billigste først).
// `bundle_fixed`  : "alle disse 3 produktene for kr 999" — kurven MÅ
//                   inneholde alle `bundleProductIds`; samlet pris for
//                   bundle-varene overstyres til `bundleTotalOre`.
export const ADVANCED_DISCOUNT_TYPES = ["tiered", "bxgy", "bundle_fixed"] as const;
export type AdvancedDiscountType = (typeof ADVANCED_DISCOUNT_TYPES)[number];

export const discountTierSchema = z.object({
  // Min ordre-beløp i ØRE for å aktivere dette trinnet.
  minOrderValueOre: z.number().int().min(0).max(100_000_000_00),
  // Verdi i prosent (0..100) eller ØRE (avhengig av tierKind).
  discountValue: z.number().int().min(0).max(100_000_000),
  // 'percent' = prosent av ordre, 'fixed_ore' = ØRE av ordre.
  tierKind: z.enum(["percent", "fixed_ore"]).default("percent"),
}).strict();
export type DiscountTier = z.infer<typeof discountTierSchema>;
export const discountTiersSchema = z.array(discountTierSchema).max(10);

export const discountCodes = pgTable("discount_codes", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  code: text("code").notNull(),
  description: text("description"),
  discountType: text("discount_type").notNull().default("percentage"),
  discountValue: integer("discount_value").notNull().default(0),
  minOrderValue: integer("min_order_value").default(0),
  maxUses: integer("max_uses"),
  maxUsesPerCustomer: integer("max_uses_per_customer").default(1),
  usesCount: integer("uses_count").notNull().default(0),
  startsAt: timestamp("starts_at"),
  expiresAt: timestamp("expires_at"),
  isActive: boolean("is_active").notNull().default(true),
  stackable: boolean("stackable").notNull().default(false),
  channels: text("channels").array().default(sql`'{}'::text[]`),
  audience: text("audience"),
  // Målretting: front + scope. frontId=null betyr alle fronter.
  // scope: 'all' | 'products' | 'categories'. scopeIds er produkt- eller kategori-IDer.
  frontId: varchar("front_id"),
  scope: text("scope").notNull().default("all"),
  scopeIds: text("scope_ids").array().default(sql`'{}'::text[]`),
  // Task #1965 — Promotion-paraply (R-3).
  //
  // `triggerKind` skiller "kupongkode" (kunden taster den inn) fra
  // "automatisk" (matches mot kurv+kunde uten brukerinput). Auto-koder
  // kan teknisk fortsatt ha en `code`-streng, men apply-endepunktet
  // avviser dem så ingen klient kan plukke dem ned.
  triggerKind: text("trigger_kind").notNull().default("code"),
  // 'all' | 'subscription' | 'one_time' — checkout-pipelinen krever
  // 'all' eller 'one_time' for engangskjøp; subscription-pricing
  // krever 'all' eller 'subscription' ved fornyelse.
  appliesTo: text("applies_to").notNull().default("all"),
  // Høyere tall vinner når flere matchende rabatter konkurrerer om
  // samme rad (kun-en-vinner). Default 0.
  priority: integer("priority").notNull().default(0),
  // Eksplisitt whitelist av andre promotion-klasser denne kan
  // kombineres med (se `PROMOTION_STACK_KINDS`). Tom liste = ikke
  // stables med noe.
  stackWith: text("stack_with").array().default(sql`'{}'::text[]`),
  // Strukturert audience-regelsett (se `promotionAudienceRulesSchema`).
  // Tom/null = "alle kunder" (bakoverkompatibel).
  audienceRules: jsonb("audience_rules").$type<PromotionAudienceRules>(),
  // Task #1966 — Avanserte typer (R-4).
  // tiers: array av terskler for `discountType='tiered'`.
  tiers: jsonb("tiers").$type<DiscountTier[]>(),
  // BxGy: kjøp X kvantum, få Y kvantum gratis (av billigste matchende vare).
  buyQuantity: integer("buy_quantity"),
  getQuantity: integer("get_quantity"),
  // Hvilke produkt-IDer regnes som "Y" (tom liste = samme som de kjøpte X).
  getProductIds: text("get_product_ids").array().default(sql`'{}'::text[]`),
  // Bundle-fixed: alle disse produkt-IDene MÅ være i kurven; samlet bundle-pris
  // settes til `bundleTotalOre` (uavhengig av enhetspris).
  bundleProductIds: text("bundle_product_ids").array().default(sql`'{}'::text[]`),
  bundleTotalOre: integer("bundle_total_ore"),
  // Task #1966 — Batch-spor: koder som er generert i bulk får samme batchId
  // slik at admin kan slette/aktivere/disable hele batchen.
  batchId: varchar("batch_id"),
  createdByUserId: varchar("created_by_user_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("discount_codes_code_idx").on(table.code),
  index("discount_codes_active_idx").on(table.isActive, table.expiresAt),
  index("discount_codes_front_idx").on(table.frontId),
  index("discount_codes_trigger_idx").on(table.triggerKind, table.isActive),
]);

export const insertDiscountCodeSchema = createInsertSchema(discountCodes).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  usesCount: true,
});
export type InsertDiscountCode = z.infer<typeof insertDiscountCodeSchema>;
export type DiscountCode = typeof discountCodes.$inferSelect;

// Task #1963 — Per-innløsning audit + refund-aware telleverk.
//
// Én rad pr. faktisk innløsning ved checkout. `status` styres av
// ordre-livssyklusen: settes til `refunded` eller `cancelled` når
// ordren går til refund/cancel, og bare `active`-rader teller mot
// `maxUses` / `maxUsesPerCustomer`. `customer_email_norm` /
// `customer_phone_norm` snapshot-es slik at gjeste-kjøp uten
// `customer_id` likevel kan håndheves pr. unik kunde.
export const DISCOUNT_CODE_USE_STATUSES = ["active", "refunded", "cancelled"] as const;
export type DiscountCodeUseStatus = (typeof DISCOUNT_CODE_USE_STATUSES)[number];

export const discountCodeUses = pgTable("discount_code_uses", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  discountCodeId: varchar("discount_code_id").notNull().references(() => discountCodes.id, { onDelete: "cascade" }),
  orderId: varchar("order_id").notNull(),
  customerId: varchar("customer_id"),
  customerEmailNorm: text("customer_email_norm"),
  customerPhoneNorm: text("customer_phone_norm"),
  frontId: varchar("front_id"),
  amountOre: integer("amount_ore").notNull().default(0),
  status: text("status").notNull().default("active"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  refundedAt: timestamp("refunded_at"),
}, (table) => [
  // Én rad pr. (kode, ordre) — beskytter mot dobbel-innsetting hvis
  // pipelinen retries og ordre-id-en gjenbrukes.
  uniqueIndex("discount_code_uses_code_order_uidx").on(table.discountCodeId, table.orderId),
  index("discount_code_uses_code_status_idx").on(table.discountCodeId, table.status),
  index("discount_code_uses_customer_idx").on(table.customerId),
  index("discount_code_uses_email_idx").on(table.customerEmailNorm),
  index("discount_code_uses_phone_idx").on(table.customerPhoneNorm),
  index("discount_code_uses_order_idx").on(table.orderId),
]);

export const insertDiscountCodeUseSchema = createInsertSchema(discountCodeUses).omit({
  id: true,
  createdAt: true,
  refundedAt: true,
});
export type InsertDiscountCodeUse = z.infer<typeof insertDiscountCodeUseSchema>;
export type DiscountCodeUse = typeof discountCodeUses.$inferSelect;
