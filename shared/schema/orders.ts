import { sql } from "drizzle-orm";
import { fronts } from "./fronts";
import { pgTable, text, varchar, timestamp, boolean, integer, index, jsonb, uniqueIndex, check, type AnyPgColumn } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
// Task #1109 — FK-koblingen `orders.reorder_invitation_id → reorder_invitations(id)`
// må deklareres i Drizzle-skjemaet for at `drizzle-kit push` skal beholde
// constraint-en (push diff-er kun mot skjema, ikke mot eksisterende DDL).
// `reorderInvitations` defineres i admin-modules.ts. admin-modules.ts har
// ingen imports tilbake til orders.ts (verifisert), så direkte import gir
// ingen runtime-cycle. Drizzles `references(() => …)` er uansett en lazy
// callback, så TDZ-problemer er ikke et tema.
import { reorderInvitations } from "./admin-modules";

export const customers = pgTable("customers", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  // Task #1983 — phone løsnet fra NOT NULL slik at B2B-kontakter uten
  // mobilnummer kan opprettes. UNIQUE-constraint beholdt på feltet —
  // PostgreSQL behandler NULL som distinct, så flere rader uten phone er
  // tillatt. Drizzle-push håndterer DROP NOT NULL automatisk.
  phone: text("phone").unique(),
  email: text("email"),
  firstName: text("first_name"),
  lastName: text("last_name"),
  totalOrders: integer("total_orders").default(0),
  totalRevenue: integer("total_revenue").default(0),
  cancelledOrders: integer("cancelled_orders").default(0),
  clv: integer("clv").default(0),
  fraudScore: integer("fraud_score").default(0),
  fraudFlags: text("fraud_flags"),
  isBlocked: boolean("is_blocked").default(false),
  firstUtmSource: text("first_utm_source"),
  firstUtmMedium: text("first_utm_medium"),
  firstUtmCampaign: text("first_utm_campaign"),
  firstLandingPage: text("first_landing_page"),
  firstReferrer: text("first_referrer"),
  lastUtmSource: text("last_utm_source"),
  lastUtmMedium: text("last_utm_medium"),
  lastUtmCampaign: text("last_utm_campaign"),
  rfmRecency: integer("rfm_recency"),
  rfmFrequency: integer("rfm_frequency"),
  rfmMonetary: integer("rfm_monetary"),
  rfmSegment: text("rfm_segment"),
  subscriptionStatus: text("subscription_status"),
  subscriptionStartDate: timestamp("subscription_start_date"),
  subscriptionCancelledDate: timestamp("subscription_cancelled_date"),
  subscriptionDurationDays: integer("subscription_duration_days"),
  totalRenewals: integer("total_renewals").default(0),
  nextPaymentDate: timestamp("next_payment_date"),
  firstOrderAt: timestamp("first_order_at"),
  lastOrderAt: timestamp("last_order_at"),
  // Task #225 — checkout pipeline.
  // SMS-verifisering bypasses i 90 dager etter siste verifisering.
  lastVerifiedAt: timestamp("last_verified_at"),
  verificationBypassUntil: timestamp("verification_bypass_until"),
  // Kreditt-status: 'ok' | 'watch' | 'blocked' | 'whitelisted' | 'blacklisted'.
  // Cachet beslutning fra siste credit_check_log; live-tall hentes alltid
  // fra invoice_ledger ved hver checkout.
  creditStatus: text("credit_status").default("ok"),
  creditCheckedAt: timestamp("credit_checked_at"),
  // Task #451 — Salgsmotor (B2B / MVA per land).
  // 'b2c' (default) | 'b2b'. B2B-kunder kan ha org.nr og lengre betalings-
  // frist. Brukes til prisliste-oppslag og faktura-håndtering.
  customerType: text("customer_type").notNull().default("b2c"),
  // Firmanavn brukes i stedet for first/last på faktura når customerType='b2b'.
  companyName: text("company_name"),
  // Org.nr (uten formattering, kun siffer). Validert i route-laget.
  orgNumber: text("org_number"),
  // Default forfall i dager (B2B: 14/30/60). Brukes som dueDays-snapshot
  // ved utstedelse hvis satt — ellers globalt default (14).
  defaultDueDays: integer("default_due_days"),
  // Task #2412 — `priceListId` (legacy) er fjernet; pris-resolveren
  // (`resolveUnifiedPrice`) finner aktiv prisliste via assignments.
  // Kunden er fritatt for MVA (NGO, eksport-håndtering).
  vatExempt: boolean("vat_exempt").notNull().default(false),
  // ISO 3166-1 alpha-2 (NO, SE, DK, DE, …). Brukes til OSS/IOSS-håndtering.
  countryCode: text("country_code").default("NO"),
  // Task #1046 — kundens opt-out for proaktive sporings-varsler
  // (`shipment_out_for_delivery`, `shipment_delivered`,
  // `withdrawal_returned_at_warehouse`). Default true så eksisterende
  // kunder fortsatt får varsler. EmailDispatcher leser dette feltet og
  // hopper over de tre sporings-malene når det er false. Andre malene
  // (ordrebekreftelse, faktura, refusjon, withdrawal-flow) påvirkes
  // ikke — kunden kan ikke skru av forretnings-kritiske varsler.
  trackingNotificationsEnabled: boolean("tracking_notifications_enabled").notNull().default(true),
  // Task #1983 — Kunder K-1 fundament (denormaliserte score-/prediksjons-felt
  // og tags). Disse feltene oppdateres av daglig scheduler-jobb
  // (server/scheduler/customer-health-daily.ts). Health-vekter ligger i
  // system_settings.customer_health_weights og kan justeres uten redeploy.
  healthScore: integer("health_score"),
  healthScoreUpdatedAt: timestamp("health_score_updated_at"),
  predictedNextOrderAt: timestamp("predicted_next_order_at"),
  predictedClv12mOre: integer("predicted_clv_12m_ore"),
  // Denormalisert siste NPS-svar (0..10) hentet fra survey_responses via
  // survey_invitations.customer_id. Brukes i Kunde360 og helse-vekt.
  lastNpsScore: integer("last_nps_score"),
  lastNpsAt: timestamp("last_nps_at"),
  // Fri-form admin-tags (VIP, Risiko, B2B-test, …). Drives av admin-UI i K-2.
  tags: text("tags").array().default(sql`'{}'::text[]`).notNull(),
  // Per-kunde kreditt-tak i øre. Brukes av salgs-/faktura-flyten i K-3.
  creditLimitOre: integer("credit_limit_ore"),
  // Task #1998 (S-2 / K-1) — segment-builder-felter. `npsScore` (-100..100)
  // settes/aggregeres for segment-regler (skiller seg fra `lastNpsScore` som
  // er rå siste 0..10-svar fra survey). `lifetimeLoyaltyTier` er navngitt
  // tier (bronze/silver/gold/...) brukt direkte som segment-betingelse.
  npsScore: integer("nps_score"),
  lifetimeLoyaltyTier: text("lifetime_loyalty_tier"),
  // Task #2294 — Multi-tenant. Kunder er ALLTID delt på tenant-nivå
  // (cross-org svindel-graf). Task #2979: NOT NULL med default 'matrixcore'
  // slik at constraint-en holder seg uten å kreve at bootstrap har kjørt
  // før første insert. Eksisterende NULL-rader backfilles av
  // `ensureMultiTenantBootstrap()` og av pre-push-cleanup-en i
  // `scripts/db-push-noninteractive.sh`.
  tenantId: varchar("tenant_id").notNull().default("matrixcore"),
  // Task #741 / #2381 — Eksterne import-kilder (Woo/Shopify/...). Per-front
  // dedup-nøkkel sammen med `sourceFrontId`. Skjemaet eier disse så
  // `db:push` ikke dropper dem mellom store-import-jobber.
  sourcePlatform: text("source_platform"),
  sourceId: text("source_id"),
  sourceFrontId: varchar("source_front_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("customers_tenant_idx").on(table.tenantId),
  // Task #2978 (DB T-C) — Composite (tenant_id, email) for checkout-
  // identifisering: lookup på e-post er ALLTID scope-et per tenant.
  index("customers_tenant_email_idx").on(table.tenantId, table.email),
  uniqueIndex("customers_source_per_front_uq")
    .on(table.sourceFrontId, table.sourcePlatform, table.sourceId)
    .where(sql`source_platform IS NOT NULL AND source_id IS NOT NULL AND source_front_id IS NOT NULL`),
  index("customers_email_idx").on(table.email),
  index("customers_fraud_score_idx").on(table.fraudScore),
  index("customers_rfm_segment_idx").on(table.rfmSegment),
  index("customers_sub_status_idx").on(table.subscriptionStatus),
  index("customers_type_idx").on(table.customerType),
  index("customers_orgnr_idx").on(table.orgNumber),
  index("customers_country_idx").on(table.countryCode),
  // Task #1983 — Kunde-segmentering og helse-rangering i admin-UI.
  index("customers_health_score_idx").on(table.healthScore),
  index("customers_predicted_next_order_idx").on(table.predictedNextOrderAt),
  // Task #1998 (S-2) — segment-regler over npsScore + lifetimeLoyaltyTier.
  index("customers_nps_idx").on(table.npsScore),
  index("customers_loyalty_tier_idx").on(table.lifetimeLoyaltyTier),
]);

export const insertCustomerSchema = createInsertSchema(customers).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertCustomer = z.infer<typeof insertCustomerSchema>;
export type Customer = typeof customers.$inferSelect;
export type UpdateCustomer = Partial<InsertCustomer> & { updatedAt?: Date };

// Task #2979 — Kanoniske status-verdier. CHECK-constraints på `orders.status`
// og `subscriptions.status` håndheves nedenfor via Drizzle `check()`.
// Settet er konservativt: union av alle eksisterende kall-steder i koden
// (admin-labels.OrderStatus + analytics-service.VALID_ORDER_STATUSES +
// 'partially_refunded' fra refusjons-flyten). Endring av enum-verdier er
// utenfor scope — vi validerer KUN settet som finnes i dag.
export const ORDER_STATUSES = [
  "pending",
  "fraud_held",
  "processing",
  "shipped",
  "delivered",
  "fulfilled",
  "completed",
  "cancelled",
  "failed",
  "refunded",
  "partially_refunded",
  "woo_created",
  "woo_failed",
  "woo_failed_permanent",
] as const;
export type OrderStatusValue = (typeof ORDER_STATUSES)[number];

export const SUBSCRIPTION_STATUSES = [
  "pending",
  "trialing",
  "active",
  "paused",
  "on-hold",
  "past_due",
  "pending-cancel",
  "cancelled",
  "expired",
] as const;
export type SubscriptionStatusValue = (typeof SUBSCRIPTION_STATUSES)[number];

// Task #2987 — Sentral mapper for "smuglede" status-verdier som kommer fra
// eksterne kilder (WooCommerce-imports, eldre Woo-eksporter, manuelle
// admin-input). Alle ikke-kanoniske verdier MÅ rutes gjennom denne mapperen
// før de skrives til `orders.status` — ellers slår CHECK-constraint-en til
// ved DB-skrivingen (#2979). Returnerer `null` for ukjente verdier slik at
// kall-stedet selv kan velge fallback.
const LEGACY_ORDER_STATUS_ALIASES: Record<string, OrderStatusValue> = {
  // WooCommerce eldre status-strenger.
  "pending-payment": "pending",
  "pending_payment": "pending",
  "on-hold": "pending",
  "on_hold": "pending",
  "wc-pending": "pending",
  "wc-processing": "processing",
  "wc-completed": "completed",
  "wc-cancelled": "cancelled",
  "wc-refunded": "refunded",
  "wc-failed": "failed",
  "trash": "cancelled",
  // Aliaser fra eldre interne flyter.
  "fraud-held": "fraud_held",
  "partial_refund": "partially_refunded",
  "partial-refunded": "partially_refunded",
};

export function mapToOrderStatus(raw: string | null | undefined): OrderStatusValue | null {
  if (!raw) return null;
  const normalized = raw.trim().toLowerCase();
  if ((ORDER_STATUSES as readonly string[]).includes(normalized)) {
    return normalized as OrderStatusValue;
  }
  return LEGACY_ORDER_STATUS_ALIASES[normalized] ?? null;
}

export function isOrderStatus(value: unknown): value is OrderStatusValue {
  return typeof value === "string" && (ORDER_STATUSES as readonly string[]).includes(value);
}

export function isSubscriptionStatus(value: unknown): value is SubscriptionStatusValue {
  return typeof value === "string" && (SUBSCRIPTION_STATUSES as readonly string[]).includes(value);
}

export const subscriptions = pgTable("subscriptions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  customerId: varchar("customer_id").references(() => customers.id),
  wooSubscriptionId: text("woo_subscription_id").unique(),
  phone: text("phone"),
  status: text("status").$type<SubscriptionStatusValue>().notNull(),
  startDate: timestamp("start_date"),
  endDate: timestamp("end_date"),
  cancelledDate: timestamp("cancelled_date"),
  nextPaymentDate: timestamp("next_payment_date"),
  billingPeriod: text("billing_period"),
  billingInterval: integer("billing_interval").default(1),
  totalRenewals: integer("total_renewals").default(0),
  recurringAmount: integer("recurring_amount").default(0),
  relatedOrderIds: text("related_order_ids").array().default(sql`'{}'::text[]`),
  // Internal subscription engine fields. `engine='woo'` rows are the legacy
  // Woo mirror and are not touched by the renewal scheduler / pricing
  // engine. `engine='internal'` rows are owned end-to-end by us.
  engine: text("engine").notNull().default("woo"),
  planId: varchar("plan_id"),
  sourceOrderId: varchar("source_order_id"),
  cycleFrequencyUnit: text("cycle_frequency_unit"),
  cycleFrequencyValue: integer("cycle_frequency_value"),
  quantityPerDelivery: integer("quantity_per_delivery").default(1),
  currentCycleNumber: integer("current_cycle_number").default(0),
  nextBillingAt: timestamp("next_billing_at"),
  pausedUntil: timestamp("paused_until"),
  cancelAtPeriodEnd: boolean("cancel_at_period_end").default(false),
  nextPriceOverride: integer("next_price_override"),
  // Task #M-4 — pause-justert lojalitets-streak (dager). Scheduler
  // legger til dager siden forrige fornyelse, men ekskluderer pause-
  // perioder kortere/lik template.maxPauseDaysForLoyalty (default 180).
  // Pricing-engine bruker dette istedenfor raa daysActive for
  // tier.thresholdKind=days_active.
  loyaltyStreakDaysActive: integer("loyalty_streak_days_active").notNull().default(0),
  // Task #1866 — when satt peker abonnementet på en frosset versjon av
  // planen (snapshot av grunnpris + faser + lojalitetsnivåer). Renewal-
  // motoren leser snapshot-en når den er satt, ellers fall-back til
  // live-planen. Lar oss endre planen for nye kunder uten å endre prisen
  // for grandfatherede abonnement.
  planVersionId: varchar("plan_version_id").references((): any => subscriptionPlanVersions.id, { onDelete: "set null" }),
  // Task #1977 — Bundle B-4: når satt peker abonnementet på et bundle-
  // produkt (bundles.product_id). Renewal-motoren leser dette og
  // ekspanderer bundle-en til komponent-rader på fornyelses-ordren via
  // `expandBundlesInAggregate`. Nullable for å bevare backward-compat
  // for eksisterende single-produkt-abonnement (subscription_plans.product_id).
  productId: varchar("product_id"),
  // Task #194: campaign that opened this subscription. Renewals inherit it
  // through the parent order so attribution flows the entire lifetime.
  subscriptionCampaignId: varchar("subscription_campaign_id"),
  // Task #194: starting phase override picked from the campaign. When set,
  // the renewal pricing engine begins phase walking from this phase id
  // (skipping any phases with a lower sequence) so a campaign that points
  // at "steady state" really skips the welcome phase.
  startPhaseId: varchar("start_phase_id"),
  // Task #222: hvilken front abonnementet ble opprettet på. Backfilles til
  // default-front på startup. Holdes nullable for backward-compat.
  frontId: varchar("front_id"),
  // Task #1868 — PSP-spesifikke felter (Vipps agreementId, Stripe
  // customerId/subscriptionId, Klarna referanse). Valideres med
  // discriminated union på `psp`-feltet før insert/update — se
  // `shared/schema/subscription-metadata.ts`.
  metadata: jsonb("metadata").default(sql`'{}'::jsonb`),
  // Task #2004 (RR-2) — denormaliserer hvilken ordre som er den FØRSTE
  // leveringen i abonnementet (inklusive eventuelle gratis-fase-leveranser).
  // RR-2 sin auto-decision-motor håndhever angrerett-regelen: kunden kan
  // kun bruke selvbetjent angrerett på første leveranse — alt annet rutes
  // til kundeservice (manual review). Settes automatisk når den første
  // shipment-en for ordren går til status='delivered' (se
  // `shipment-service.appendTrackingEvents`). Backfill-script
  // `scripts/backfill-subscription-first-delivery.ts` fyller historikk.
  firstDeliveryOrderId: varchar("first_delivery_order_id"),
  firstDeliveryDeliveredAt: timestamp("first_delivery_delivered_at"),
  // Task #2004 (RR-2) — settes til true når en angrerett-sak på første
  // leveranse er auto-godkjent. RR-4 leser dette flagget for å trigge
  // auto-cancel av abonnementet ved selve refusjonen.
  pendingFirstDeliveryWithdrawal: boolean("pending_first_delivery_withdrawal").default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("subscriptions_customer_idx").on(table.customerId),
  index("subscriptions_woo_id_idx").on(table.wooSubscriptionId),
  index("subscriptions_status_idx").on(table.status),
  index("subscriptions_phone_idx").on(table.phone),
  index("subscriptions_engine_idx").on(table.engine),
  index("subscriptions_next_billing_idx").on(table.nextBillingAt),
  index("subscriptions_plan_idx").on(table.planId),
  index("subscriptions_sub_campaign_idx").on(table.subscriptionCampaignId),
  index("subscriptions_front_idx").on(table.frontId),
  // Task #1868 — Sammensatte indekser for hot queries. Scheduler henter
  // due-abos via (engine,status,next_billing_at); admin-listen filtrerer
  // ofte (front_id,status); kunde-360 viser (customer_id,status).
  index("subscriptions_status_next_billing_idx").on(table.status, table.nextBillingAt),
  index("subscriptions_front_status_idx").on(table.frontId, table.status),
  index("subscriptions_customer_status_idx").on(table.customerId, table.status),
  // Task #2978 (DB T-C) — GIN på metadata for filter-spørringer som
  // matcher på `agreementId` (Vipps) og `customerId` (Stripe/Klarna).
  index("subscriptions_metadata_gin_idx").using("gin", table.metadata),
  // Task #2979 — håndhev kanonisk status-enum.
  check(
    "subscriptions_status_check",
    sql`${table.status} IN (${sql.join(
      SUBSCRIPTION_STATUSES.map((s) => sql`${s}`),
      sql`, `,
    )})`,
  ),
]);

export const insertSubscriptionSchema = createInsertSchema(subscriptions).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertSubscription = z.infer<typeof insertSubscriptionSchema>;
export type Subscription = typeof subscriptions.$inferSelect;
export type UpdateSubscription = Partial<InsertSubscription> & { updatedAt?: Date };

// =====================================================================
// Subscription engine v1 — plans, phases, loyalty tiers, events.
// See docs/subscription-engine-v1.md for the design notes.
// =====================================================================

// Task #M-1 — Plan-mal/instans-splitt. Mal = oppskrift (faser, lojalitet,
  // frekvens-default + maks-pause-policy for streak). Instans (subscription_plans)
  // = mal koblet til konkret produkt med egen pris. Aboet peker fortsatt paa
  // instans, saa ingen abo maa migreres.
  export const subscriptionPlanTemplates = pgTable("subscription_plan_templates", {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    name: text("name").notNull(),
    slug: text("slug").notNull().unique(),
    description: text("description"),
    defaultCycleFrequencyUnit: text("default_cycle_frequency_unit").notNull().default("month"),
    defaultCycleFrequencyValue: integer("default_cycle_frequency_value").notNull().default(1),
    defaultQuantityPerDelivery: integer("default_quantity_per_delivery").notNull().default(1),
    // Task #M-4 — maks sammenhengende pause (i dager) som beholder
    // lojalitets-streak. Default 180 dager (~ 6 mnd).
    maxPauseDaysForLoyalty: integer("max_pause_days_for_loyalty").notNull().default(180),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  }, (table) => [
    index("subscription_plan_templates_slug_idx").on(table.slug),
    index("subscription_plan_templates_status_idx").on(table.status),
  ]);

  export const insertSubscriptionPlanTemplateSchema = createInsertSchema(subscriptionPlanTemplates).omit({
    id: true,
    createdAt: true,
    updatedAt: true,
  });
  export type InsertSubscriptionPlanTemplate = z.infer<typeof insertSubscriptionPlanTemplateSchema>;
  export type SubscriptionPlanTemplate = typeof subscriptionPlanTemplates.$inferSelect;

  // Task #M-5 — Multi-abo-rabatt paa kunde+front-niva. Trapp av regler:
  // admin definerer per front "fra X aktive abo gir Y% / Y oere rabatt" og
  // regelen med hoeyest min_active_subs som er truffet vinner. Reglene er
  // front-scoped (Ditt Produkt kan ha en trapp, Ditt Selskap en annen). Pricing
  // teller subscriptions WHERE status IN ('active','paused') AND front_id =
  // regelens frontId.
  export const multiSubscriptionDiscountRules = pgTable("multi_subscription_discount_rules", {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    frontId: varchar("front_id").notNull().references(() => fronts.id, { onDelete: "cascade" }),
    // Mengden aktive abo (>= dette) som kreves for at regelen skal gjelde.
    // Eks: trapp 2/3/5 -> tre rader med min_active_subs 2, 3, 5.
    minActiveSubs: integer("min_active_subs").notNull(),
    discountMode: text("discount_mode").notNull(), // percent_off | amount_off
    // For percent_off: heltall 0..100. For amount_off: oere.
    value: integer("value").notNull(),
    label: text("label"),
    status: text("status").notNull().default("active"), // active | disabled
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  }, (table) => [
    index("multi_sub_discount_rules_front_idx").on(table.frontId),
    index("multi_sub_discount_rules_front_status_idx").on(table.frontId, table.status),
    uniqueIndex("multi_sub_discount_rules_front_min_uq").on(table.frontId, table.minActiveSubs),
  ]);

  export const insertMultiSubscriptionDiscountRuleSchema = createInsertSchema(multiSubscriptionDiscountRules).omit({
    id: true,
    createdAt: true,
    updatedAt: true,
  });
  export type InsertMultiSubscriptionDiscountRule = z.infer<typeof insertMultiSubscriptionDiscountRuleSchema>;
  export type MultiSubscriptionDiscountRule = typeof multiSubscriptionDiscountRules.$inferSelect;

  
  export const subscriptionPlans = pgTable("subscription_plans", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  description: text("description"),
  // Task #M-1 — instans peker paa mal. Nullable inntil backfill er kjoert;
  // M-1.5 gjoer NOT NULL etter monitoring.
  templateId: varchar("template_id").references(() => subscriptionPlanTemplates.id, { onDelete: "restrict" }),
  productId: varchar("product_id"),
  productName: text("product_name").notNull(),
  productSlug: text("product_slug"),
  // Task #1866 — pris i ØRE. Kolonnen het tidligere `base_price` med
  // misvisende kommentar om kroner; rename til `base_price_ore` for å
  // gjøre enheten eksplisitt på disk og i koden.
  basePriceOre: integer("base_price_ore").notNull(),
  status: text("status").notNull().default("active"),
  cycleFrequencyUnit: text("cycle_frequency_unit").notNull().default("month"),
  cycleFrequencyValue: integer("cycle_frequency_value").notNull().default(1),
  quantityPerDelivery: integer("quantity_per_delivery").notNull().default(1),
  defaultCycle: jsonb("default_cycle"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("subscription_plans_slug_idx").on(table.slug),
  index("subscription_plans_status_idx").on(table.status),
  index("subscription_plans_template_idx").on(table.templateId),
  index("subscription_plans_product_idx").on(table.productId),
]);

export const insertSubscriptionPlanSchema = createInsertSchema(subscriptionPlans).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertSubscriptionPlan = z.infer<typeof insertSubscriptionPlanSchema>;
export type SubscriptionPlan = typeof subscriptionPlans.$inferSelect;

// =====================================================================
// Task #1866 — Plan-versjonering.
// Hver gang admin trykker «Lagre som ny versjon» fryser vi grunnpris,
// faser og lojalitetsnivåer som JSON-snapshots i denne tabellen og setter
// subscriptions.plan_version_id på de abonnementene som skal grandfatheres
// eller migreres. Renewal-motoren leser snapshot-en når feltet er satt.
// =====================================================================
export const subscriptionPlanVersions = pgTable("subscription_plan_versions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  planId: varchar("plan_id").notNull().references(() => subscriptionPlans.id, { onDelete: "cascade" }),
  versionNumber: integer("version_number").notNull(),
  basePriceOre: integer("base_price_ore").notNull(),
  // Snapshot av faser (samme form som subscriptionPlanPhases-rader, uten DB-id-felter).
  phasesSnapshot: jsonb("phases_snapshot").notNull().default(sql`'[]'::jsonb`),
  // Snapshot av lojalitetsnivåer.
  loyaltyTiersSnapshot: jsonb("loyalty_tiers_snapshot").notNull().default(sql`'[]'::jsonb`),
  notes: text("notes"),
  createdBy: text("created_by"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("subscription_plan_versions_plan_idx").on(table.planId),
  uniqueIndex("subscription_plan_versions_plan_version_uq").on(table.planId, table.versionNumber),
]);

export const insertSubscriptionPlanVersionSchema = createInsertSchema(subscriptionPlanVersions).omit({
  id: true,
  createdAt: true,
});
export type InsertSubscriptionPlanVersion = z.infer<typeof insertSubscriptionPlanVersionSchema>;
export type SubscriptionPlanVersion = typeof subscriptionPlanVersions.$inferSelect;

export const subscriptionPlanPhases = pgTable("subscription_plan_phases", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  // Task #M-2 — planId er nullable: rene template-phases (uten
  // tilknyttet legacy-plan) har planId NULL og kun templateId satt.
  // Backfilled phases beholder begge FK-ene.
  planId: varchar("plan_id").references(() => subscriptionPlans.id, { onDelete: "cascade" }),
  templateId: varchar("template_id").references(() => subscriptionPlanTemplates.id, { onDelete: "cascade" }),
  sequence: integer("sequence").notNull(),
  kind: text("kind").notNull(),
  // Number of cycles this phase covers; null = infinite (steady state).
  cycles: integer("cycles"),
  priceMode: text("price_mode").notNull(),
  value: integer("value").notNull().default(0),
  label: text("label"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("subscription_plan_phases_plan_idx").on(table.planId),
  index("subscription_plan_phases_template_idx").on(table.templateId),
  // Task #M-2 — bevarer per-plan uniqueness for legacy-rader (planId set);
  // nye template-phases bruker parallell unique paa (templateId, sequence).
  uniqueIndex("subscription_plan_phases_plan_seq_uq").on(table.planId, table.sequence),
  uniqueIndex("subscription_plan_phases_template_seq_uq").on(table.templateId, table.sequence),
]);

export const insertSubscriptionPlanPhaseSchema = createInsertSchema(subscriptionPlanPhases).omit({
  id: true,
  createdAt: true,
});
export type InsertSubscriptionPlanPhase = z.infer<typeof insertSubscriptionPlanPhaseSchema>;
export type SubscriptionPlanPhase = typeof subscriptionPlanPhases.$inferSelect;

export const loyaltyTiers = pgTable("loyalty_tiers", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  // Task #M-2 — planId er nullable; se phases-tabellen.
  planId: varchar("plan_id").references(() => subscriptionPlans.id, { onDelete: "cascade" }),
  templateId: varchar("template_id").references(() => subscriptionPlanTemplates.id, { onDelete: "cascade" }),
  sequence: integer("sequence").notNull(),
  name: text("name"),
  thresholdKind: text("threshold_kind").notNull().default("renewals"),
  threshold: integer("threshold").notNull(),
  discountMode: text("discount_mode").notNull(),
  value: integer("value").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("loyalty_tiers_plan_idx").on(table.planId),
  index("loyalty_tiers_template_idx").on(table.templateId),
  uniqueIndex("loyalty_tiers_plan_seq_uq").on(table.planId, table.sequence),
  uniqueIndex("loyalty_tiers_template_seq_uq").on(table.templateId, table.sequence),
]);

export const insertLoyaltyTierSchema = createInsertSchema(loyaltyTiers).omit({
  id: true,
  createdAt: true,
});
export type InsertLoyaltyTier = z.infer<typeof insertLoyaltyTierSchema>;
export type LoyaltyTier = typeof loyaltyTiers.$inferSelect;

export const subscriptionEvents = pgTable("subscription_events", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  subscriptionId: varchar("subscription_id").notNull().references(() => subscriptions.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  payload: jsonb("payload"),
  actor: text("actor"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("subscription_events_sub_idx").on(table.subscriptionId),
  index("subscription_events_kind_idx").on(table.kind),
  index("subscription_events_created_idx").on(table.createdAt),
]);

export const insertSubscriptionEventSchema = createInsertSchema(subscriptionEvents).omit({
  id: true,
  createdAt: true,
});
export type InsertSubscriptionEvent = z.infer<typeof insertSubscriptionEventSchema>;
export type SubscriptionEvent = typeof subscriptionEvents.$inferSelect;

// Idempotency table for renewals. (subscriptionId, cycleNumber) is unique;
// the scheduler inserts here first, and a unique-violation tells us another
// run already created the renewal — so we skip safely.
export const subscriptionRenewalKeys = pgTable("subscription_renewal_keys", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  subscriptionId: varchar("subscription_id").notNull().references(() => subscriptions.id, { onDelete: "cascade" }),
  cycleNumber: integer("cycle_number").notNull(),
  orderId: varchar("order_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("subscription_renewal_keys_sub_cycle_uq").on(table.subscriptionId, table.cycleNumber),
]);

export type SubscriptionRenewalKey = typeof subscriptionRenewalKeys.$inferSelect;

// Task #387 — Logger hver kjøring av fornyelses-jobben (både scheduler-,
// dry-run- og force-run-kjøringer). Brukes av admin-panelet for å vise
// "Siste-kjøring"-kort + 20-historikk slik at kundeservice ser om jobben
// går som den skal.
export const renewalRuns = pgTable("renewal_runs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  startedAt: timestamp("started_at").defaultNow().notNull(),
  finishedAt: timestamp("finished_at"),
  processed: integer("processed").default(0).notNull(),
  succeeded: integer("succeeded").default(0).notNull(),
  failed: integer("failed").default(0).notNull(),
  skipped: integer("skipped").default(0).notNull(),
  totalAmountOre: integer("total_amount_ore").default(0).notNull(),
  dryRun: boolean("dry_run").default(false).notNull(),
  // Filter brukt ved kjøring (null = alle due abos).
  subscriptionId: varchar("subscription_id"),
  triggeredByUserId: varchar("triggered_by_user_id"),
  triggerSource: text("trigger_source").default("scheduler").notNull(),
  notes: text("notes"),
}, (table) => [
  index("renewal_runs_started_idx").on(table.startedAt),
  index("renewal_runs_dry_run_idx").on(table.dryRun),
]);

export const insertRenewalRunSchema = createInsertSchema(renewalRuns).omit({
  id: true,
  startedAt: true,
});
export type InsertRenewalRun = z.infer<typeof insertRenewalRunSchema>;
export type RenewalRun = typeof renewalRuns.$inferSelect;

// Customer-portal magic-code login. We never store the raw code — only a
// bcrypt hash. Codes expire after 10 minutes (enforced in code) and lock
// after 5 failed verify attempts.
//
// The `phone` column was originally NOT NULL when SMS was the only channel.
// We now also support email-based login, so `phone` is nullable, `email`
// is nullable, and exactly one of them is set per row. `channel` records
// which transport was used so audit + rate-limiting can stay accurate.
export const customerLoginCodes = pgTable("customer_login_codes", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  phone: text("phone"),
  email: text("email"),
  channel: text("channel").default("sms").notNull(),
  codeHash: text("code_hash").notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  attempts: integer("attempts").default(0).notNull(),
  consumedAt: timestamp("consumed_at"),
  ipAddress: text("ip_address"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("customer_login_codes_phone_idx").on(table.phone),
  index("customer_login_codes_email_idx").on(table.email),
  index("customer_login_codes_expires_idx").on(table.expiresAt),
]);

export type CustomerLoginCode = typeof customerLoginCodes.$inferSelect;

// Audit log for customer-portal login attempts (request + verify). The raw
// code is never stored here. Used for rate-limiting + sporbarhet only.
// Same nullability story as customerLoginCodes: legacy rows have phone set,
// new email rows have email set, `channel` distinguishes them.
export const customerLoginAttempts = pgTable("customer_login_attempts", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  phone: text("phone"),
  email: text("email"),
  channel: text("channel").default("sms").notNull(),
  ipAddress: text("ip_address"),
  kind: text("kind").notNull(),
  success: boolean("success").default(false).notNull(),
  reason: text("reason"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("customer_login_attempts_phone_idx").on(table.phone),
  index("customer_login_attempts_email_idx").on(table.email),
  index("customer_login_attempts_ip_idx").on(table.ipAddress),
  index("customer_login_attempts_created_idx").on(table.createdAt),
]);

export type CustomerLoginAttempt = typeof customerLoginAttempts.$inferSelect;

export const customerAddresses = pgTable("customer_addresses", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  customerId: varchar("customer_id").references(() => customers.id),
  phone: text("phone").notNull(),
  address: text("address").notNull(),
  zipCode: text("zip_code").notNull(),
  city: text("city").notNull(),
  normalizedAddress: text("normalized_address"),
  addressHash: text("address_hash"),
  timesUsed: integer("times_used").default(1),
  lastUsedAt: timestamp("last_used_at").defaultNow(),
  names: text("names"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("customer_addresses_phone_idx").on(table.phone),
  index("customer_addresses_hash_idx").on(table.addressHash),
  index("customer_addresses_zip_idx").on(table.zipCode),
  index("cust_addr_hash_phone_idx").on(table.addressHash, table.phone),
]);

export const insertCustomerAddressSchema = createInsertSchema(customerAddresses).omit({
  id: true,
  createdAt: true,
});

export type InsertCustomerAddress = z.infer<typeof insertCustomerAddressSchema>;
export type CustomerAddress = typeof customerAddresses.$inferSelect;

export const orders = pgTable("orders", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  // Task #300 — multi-tenant. Defaultes til 'matrixcore' for alle eksisterende
  // ordrer; settes per tenant for ordrer som kommer fra eksterne eiendommer
  // (Invoyo, demo-partnere) via fraud-motorens sjekk-API.
  tenantId: varchar("tenant_id").notNull().default("matrixcore"),
  
  // Epic 5: Markedsplasser (Amazon / eBay)
  externalChannelId: varchar("external_channel_id"), // Refererer til external_sales_channels.id
  externalOrderId: text("external_order_id"), // F.eks. Amazon Order ID (114-1234567-1234567)
  
  wooOrderId: text("woo_order_id"),
  firstName: text("first_name").notNull(),
  lastName: text("last_name").notNull(),
  email: text("email").notNull(),
  phone: text("phone").notNull(),
  address: text("address"),
  zipCode: text("zip_code"),
  city: text("city"),
  orderValue: integer("order_value"),
  currency: text("currency").default("NOK"),
  // Task #821 — valutaen kunden så i kassen (NOK forblir bokført currency).
  displayCurrency: text("display_currency"),
  // Task #881 — locale kunden så i kassen (f.eks. "nb-NO" / "en-GB").
  // Brukes av kvittering-e-poster til å formattere visnings-valuta etter
  // samme språk som kunden valgte i storefronten. NULL = bruk
  // base-locale (nb-NO).
  displayLocale: text("display_locale"),
  // Task #2987 — `status` typet til `OrderStatusValue` slik at TS fanger
  // ukjente verdier på kompileringstid (i tillegg til CHECK-constraint i DB).
  // Eksterne/legacy-verdier MÅ gjennom `mapToOrderStatus` før skriving.
  status: text("status").$type<OrderStatusValue>().default("pending"),
  utmSource: text("utm_source"),
  utmMedium: text("utm_medium"),
  utmCampaign: text("utm_campaign"),
  utmTerm: text("utm_term"),
  utmContent: text("utm_content"),
  utmId: text("utm_id"),
  referrer: text("referrer"),
  landingPage: text("landing_page"),
  sessionId: varchar("session_id"),
  visitorId: text("visitor_id"),
  gclid: text("gclid"),
  fbclid: text("fbclid"),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  deviceType: text("device_type"),
  fraudScore: integer("fraud_score").default(0),
  fraudFlags: text("fraud_flags"),
  fraudReviewed: boolean("fraud_reviewed").default(false),
  fraudReviewedBy: text("fraud_reviewed_by"),
  fraudReviewedAt: timestamp("fraud_reviewed_at"),
  // Behavioral fraud-engine (Task #301): kombinert score fra rule-based +
  // behavior-based signaler, samt array av matchende signature-id-er.
  compositeFraudScore: integer("composite_fraud_score"),
  signatureMatchIds: text("signature_match_ids").array(),
  wooStatus: text("woo_status"),
  wooSyncedAt: timestamp("woo_synced_at"),
  wooNotes: text("woo_notes"),
  sessionPages: integer("session_pages"),
  sessionEntry: text("session_entry"),
  sessionDuration: integer("session_duration"),
  screenWidth: integer("screen_width"),
  scrollDepthOnCheckout: integer("scroll_depth_checkout"),
  fbEventId: text("fb_event_id"),
  fbPurchaseFired: boolean("fb_purchase_fired").default(false),
  fbPurchaseFiredAt: timestamp("fb_purchase_fired_at"),
  // Task #225 — checkout-pipeline + tracking-firewall.
  // identityMutationFlags: array av 'phone_new_address', 'email_reused_diff_phone' osv.
  identityMutationFlags: text("identity_mutation_flags").array().default(sql`'{}'::text[]`),
  // SMS-verifisering: 'not_required' | 'required' | 'pending' | 'verified' | 'expired' | 'failed'
  verificationRequired: boolean("verification_required").default(false),
  verificationStatus: text("verification_status").default("not_required"),
  verifiedAt: timestamp("verified_at"),
  // Tracking-firewall: 'approved' | 'pending_review' | 'rejected'.
  // Score 0-60 → approved, 61-90 → pending_review, 91+ → rejected.
  trackingGateStatus: text("tracking_gate_status").default("approved"),
  trackingFiredAt: timestamp("tracking_fired_at"),
  trackingApprovedBy: text("tracking_approved_by"),
  customerId: varchar("customer_id"),
  retryCount: integer("retry_count").default(0),
  reviewRequestSentAt: timestamp("review_request_sent_at"),
  processingStartedAt: timestamp("processing_started_at"),
  // Subscription engine v1: tag renewals so the order flow can render them
  // distinctly without changing any per-order processing. Self-ref to the
  // first order in the subscription chain.
  parentOrderId: varchar("parent_order_id").references((): AnyPgColumn => orders.id),
  sourceKind: text("source_kind").default("new"),
  subscriptionId: varchar("subscription_id"),
  isRenewal: boolean("is_renewal").default(false),
  // Task #194: which sales offer (subscriptionCampaigns row) this order was
  // attributed to. Inherited by renewal orders so Kampanje-Hub can split
  // first-order vs renewal contributions per campaign.
  subscriptionCampaignId: varchar("subscription_campaign_id"),
  // Task #222: multi-front fundament. `frontId` peker på `fronts.id`. Eldre
  // ordre uten verdi backfilles til default-front på startup. Holdes nullable
  // for å bevare backward-compat.
  frontId: varchar("front_id"),
  paymentMethod: text("payment_method"),
  paymentStatus: text("payment_status"),
  // Task #805 — verve-koden ordren ble lagt med (?ref=KODE). Persisteres
  // her slik at konverterings-belønningen (100 kr til verver + vervet)
  // kan tildeles ved leveranse, ikke ved checkout.
  referralCode: text("referral_code"),
  // Task #223: ordre-motor. 'woo' = speilet fra Woo, fakturerer via Woo.
  // 'internal' = full eierskap her, fakturerer via InvoiceService.
  engine: text("engine").default("woo"),
  // Task #223: hvordan faktura når kunden — 'in_package' (3PL legger PDF i
  // pakken), 'email' (sendes ved shipped), 'portal_only' (henter på min-side).
  deliveryMethod: text("delivery_method").default("portal_only"),
  withdrawalDeadline: timestamp("withdrawal_deadline"),
  // Task #451 — salgsmotor.
  // 'online' (default — fra checkout/woo) | 'manual' (admin opprettet)
  // | 'draft' (konvertert fra sales_offers) | 'b2b' (B2B-ordre — kan
  // overlappe med manual/draft, brukes som filter-dimensjon).
  kind: text("kind").notNull().default("online"),
  // Snapshot av land for OSS/IOSS-håndtering. Default = NO.
  countryCode: text("country_code").default("NO"),
  // Snapshot MVA-sats (% i hele tall) brukt på denne ordren. Null = bruk
  // standard ved utstedelse.
  vatRateOverride: integer("vat_rate_override"),
  // OSS/IOSS-skjema valgt på ordre-tidspunktet (snapshot på faktura).
  ossScheme: text("oss_scheme"),
  // Org.nr-snapshot ved B2B-manuell ordre (kan også hentes fra customer).
  orgNumber: text("org_number"),
  // Task #2412 — `priceListId` (legacy snapshot) er fjernet sammen med
  // legacy `price_lists`-tabellen. `resolveUnifiedPrice` er nå
  // sannhetskilden ved prising av nye linjer.
  // Lenke tilbake til opprinnelig salgs-tilbud, hvis ordren kommer fra et.
  salesOfferId: varchar("sales_offer_id"),
  // Hvilken admin opprettet ordren manuelt (audit, brukes på kvittering).
  createdByAdmin: varchar("created_by_admin"),
  // Internt notat fra admin — vises på faktura-PDF som intern referanse.
  internalNote: text("internal_note"),
  // Task #813 — anvendt rabattkode (snapshot på ordren). discountCode er
  // den normaliserte koden (uppercase, uten whitespace) slik den ble lagret
  // i discount_codes-tabellen. discountAmount er beløpet trukket fra
  // ordren i øre. freeShipping settes når koden er av type
  // 'free_shipping' så fraktmotor og kvittering kan respektere flagget.
  discountCode: text("discount_code"),
  discountAmount: integer("discount_amount").default(0),
  freeShipping: boolean("free_shipping").default(false),
  // Task #1971 — Routing-engine: hvilket lager ordren er rutet til.
  // Settes av `pickWarehouseForOrder` (3PL-pull eller manuell label),
  // og kan overstyres av admin via PATCH før plukk. NULL = ennå ikke
  // rutet (legacy / single-warehouse-installasjoner).
  warehouseId: varchar("warehouse_id"),
  // Task #1106 — Direkte FK til den re-bestillings-invitasjonen som
  // ble brukt i `confirmReorder`. Settes i samme transaksjon som
  // `sourceKind='reorder'`. Erstatter den tidligere tids-/heuristikk-
  // baserte koblingen i `listAdminInvitations`.
  // Task #1109 — FK deklarert i Drizzle-skjemaet (ikke bare i SQL-
  // migrasjonen) slik at `drizzle-kit push` ikke dropper constraint-en
  // hver gang dev-DB-en synkes.
  reorderInvitationId: varchar("reorder_invitation_id").references(
    () => reorderInvitations.id,
    { onDelete: "set null" },
  ),
  // Task #2373 — Lønnsomhetsmotor Fase 2. Snapshot av faktiske kost-tall.
  // Settes ved konvertering (CAC fra UTM/ad_spend) og ved fulfillment-event
  // (frakt-ut + fulfillment-kost). Detalj-stack ligger i
  // `orders_actual_economics`. NB: orders har INGEN `updated_at` — disse
  // settes via direkte UPDATE uten å sette en updated_at-kolonne.
  marketingAcquisitionCostOre: integer("marketing_acquisition_cost_ore"),
  fulfillmentCostOre: integer("fulfillment_cost_ore"),
  // Task #741 / #2381 — Eksterne import-kilder. Dedup-nøkkel
  // (frontId, sourcePlatform, sourceId) per front. Skjemaet eier disse så
  // `db:push` ikke dropper dem mellom store-import-jobber.
  sourcePlatform: text("source_platform"),
  sourceId: text("source_id"),
  // Task #2977 — Generisk jsonb-bøtte for ordre-bundne markører som
  // ikke fortjener egne kolonner (f.eks. Vipps express-hydration-køen,
  // se `server/scheduler/vipps-express-hydration.ts`). Default tom
  // jsonb-objekt slik at `metadata->'...'` alltid er trygt å lese.
  metadata: jsonb("metadata").default(sql`'{}'::jsonb`).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("orders_created_at_idx").on(table.createdAt),
  uniqueIndex("orders_source_per_front_uq")
    .on(table.frontId, table.sourcePlatform, table.sourceId)
    .where(sql`source_platform IS NOT NULL AND source_id IS NOT NULL AND front_id IS NOT NULL`),
  index("orders_kind_idx").on(table.kind),
  index("orders_country_idx").on(table.countryCode),
  index("orders_oss_idx").on(table.ossScheme),
  index("orders_orgnr_idx").on(table.orgNumber),
  index("orders_sales_offer_idx").on(table.salesOfferId),
  index("orders_front_idx").on(table.frontId),
  index("orders_payment_status_idx").on(table.paymentStatus),
  index("orders_status_idx").on(table.status),
  index("orders_utm_source_idx").on(table.utmSource),
  index("orders_customer_idx").on(table.customerId),
  index("orders_woo_status_idx").on(table.wooStatus),
  index("orders_fraud_score_idx").on(table.fraudScore),
  index("orders_phone_idx").on(table.phone),
  index("orders_woo_order_id_idx").on(table.wooOrderId),
  index("orders_visitor_id_idx").on(table.visitorId),
  index("orders_phone_created_idx").on(table.phone, table.createdAt),
  index("orders_parent_idx").on(table.parentOrderId),
  index("orders_subscription_idx").on(table.subscriptionId),
  index("orders_source_kind_idx").on(table.sourceKind),
  index("orders_sub_campaign_idx").on(table.subscriptionCampaignId),
  index("orders_tenant_idx").on(table.tenantId),
  index("orders_reorder_invitation_idx").on(table.reorderInvitationId),
  index("orders_warehouse_idx").on(table.warehouseId),
  // Task #2978 (DB T-C) — Composite (tenant_id, created_at desc) for
  // dashboard-tidsrange-spørringer pr. tenant.
  index("orders_tenant_created_idx").on(table.tenantId, table.createdAt.desc()),
  // Task #1861 — composite indexes for admin Ordre-listen.
  // (status, createdAt desc) dekker default-listen som filtrerer på status
  // og sorterer på `created_at desc`. (frontId, status) dekker per-front
  // dashboards/IDOR-skoping når Ditt Selskap går live.
  index("orders_status_created_idx").on(table.status, table.createdAt.desc()),
  index("orders_front_status_idx").on(table.frontId, table.status),
  // Task #2979 — håndhev kanonisk status-enum. NULL tillates (gamle rader);
  // ny insert/update må bruke en kjent verdi.
  check(
    "orders_status_check",
    sql`${table.status} IS NULL OR ${table.status} IN (${sql.join(
      ORDER_STATUSES.map((s) => sql`${s}`),
      sql`, `,
    )})`,
  ),
]);

// Task #1861 — Audit-spor for sensitive ordre-mutasjoner (etikett-utstedelse,
// refusjon, status-endring osv.). Holdes adskilt fra `audit_logs` (som
// dekker hele admin-flaten) for å gi en kompakt, ordre-sentrert tidslinje
// som klienten kan vise i OrdreDetalj-drawer (egen klient-sak). `actorId`
// peker på `users.id` (kan være null for system-jobber). `payload` holder
// før/etter-diff og evt. ekstra metadata (carrier, trackingNumber, beløp).
export const orderEvents = pgTable("order_events", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  // Task #1861 — `orderId` er nullbar for å støtte audit-rader som ikke
  // peker på én konkret ordre (f.eks. `kind="export_run"` som logger en
  // CSV-eksport av flere ordrer). Når satt har vi FK + cascade som før
  // slik at sletting av en ordre rydder tidslinjen automatisk.
  orderId: varchar("order_id").references(() => orders.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  actorId: varchar("actor_id"),
  actorEmail: text("actor_email"),
  payload: jsonb("payload"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("order_events_order_idx").on(table.orderId),
  index("order_events_kind_idx").on(table.kind),
  index("order_events_created_idx").on(table.createdAt),
]);

export const insertOrderEventSchema = createInsertSchema(orderEvents).omit({
  id: true,
  createdAt: true,
});
export type InsertOrderEvent = z.infer<typeof insertOrderEventSchema>;
export type OrderEvent = typeof orderEvents.$inferSelect;

export const insertOrderSchema = createInsertSchema(orders).omit({
  id: true,
  createdAt: true,
  fraudReviewedAt: true,
  wooSyncedAt: true,
  fbPurchaseFiredAt: true,
});

export type InsertOrder = z.infer<typeof insertOrderSchema>;
export type Order = typeof orders.$inferSelect;

// Per-line breakdown of an order. Required for accurate per-product analytics
// (e.g. /api/analytics/top-products) when the catalog has more than one SKU.
// Snapshot fields (productName/productSlug/sku) preserve the historical value
// even if the product is later renamed or deleted.
export const orderItems = pgTable("order_items", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  orderId: varchar("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }),
  productId: varchar("product_id"),
  productName: text("product_name").notNull(),
  productSlug: text("product_slug"),
  sku: text("sku"),
  quantity: integer("quantity").notNull().default(1),
  unitPrice: integer("unit_price").notNull(),
  // Task #1977 — Bundle B-4: når denne raden er en KOMPONENT av et bundle-
  // kjøp, peker `parentBundleId` til bundles.id og `bundleInstanceId`
  // grupperer alle komponent-rader som ble lagt i samme "Legg alle"-trykk
  // (slik at to instanser av samme bundle vises som to grupper i admin).
  // `bundleComponentId` peker valgfritt til bundle_components.id slik at
  // refusjon/retur kan vite hvilken komponent-slot raden representerer.
  // `variantSku` er den faktisk valgte SKU-en når komponenten har varianter
  // (kan avvike fra `sku`-snapshot for visning). Alle nullable for legacy.
  parentBundleId: varchar("parent_bundle_id"),
  bundleInstanceId: text("bundle_instance_id"),
  bundleComponentId: varchar("bundle_component_id"),
  variantSku: text("variant_sku"),
  // Task #2373 — Snapshot av faktisk landed-kost (cogs + frakt-inn) per
  // linje, samt hvilken fulfillment-metode + lager linja faktisk ble
  // levert via. Settes av `snapshotOrderEconomics`.
  landedCostOre: integer("landed_cost_ore"),
  fulfillmentMethod: text("fulfillment_method"),
  originWarehouseId: varchar("origin_warehouse_id"),
  // Task #2492 — Marketplace MVP-1. Splittet payout per linje. Når
  // `vendorId` er satt tilhører linja en tredjeparts-vendor (vendors.id);
  // null = tenantens egen butikk. `vendorAmountOre` + `platformCommissionOre`
  // er snapshot fra checkout-pipeline (commissionResolverFor + applyCommission)
  // og beholdes selv om kommisjons-reglene endres senere. Sum bør være lik
  // unitPrice * quantity for vendor-linjer.
  vendorId: varchar("vendor_id"),
  vendorAmountOre: integer("vendor_amount_ore"),
  platformCommissionOre: integer("platform_commission_ore"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("order_items_order_idx").on(table.orderId),
  index("order_items_product_idx").on(table.productId),
  index("order_items_product_slug_idx").on(table.productSlug),
  index("order_items_bundle_instance_idx").on(table.bundleInstanceId),
  index("order_items_parent_bundle_idx").on(table.parentBundleId),
  index("order_items_vendor_idx").on(table.vendorId),
  // Task #2979 — kvantum må alltid være positivt; en 0/negativ rad
  // representerer en datafeil (skulle vært slettet eller refundert).
  check("order_items_quantity_positive_check", sql`${table.quantity} > 0`),
]);

export const insertOrderItemSchema = createInsertSchema(orderItems).omit({
  id: true,
  createdAt: true,
});

export type InsertOrderItem = z.infer<typeof insertOrderItemSchema>;
export type OrderItem = typeof orderItems.$inferSelect;

export const pendingConversions = pgTable("pending_conversions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  orderId: varchar("order_id").references(() => orders.id),
  wooOrderId: text("woo_order_id").unique(),
  eventId: text("event_id").notNull(),
  eventSourceUrl: text("event_source_url").notNull(),
  email: text("email"),
  phone: text("phone"),
  firstName: text("first_name"),
  lastName: text("last_name"),
  city: text("city"),
  zipCode: text("zip_code"),
  externalId: text("external_id"),
  clientIpAddress: text("client_ip_address"),
  clientUserAgent: text("client_user_agent"),
  fbc: text("fbc"),
  fbp: text("fbp"),
  orderValue: integer("order_value").notNull(),
  currency: text("currency").default("NOK"),
  utmSource: text("utm_source"),
  utmMedium: text("utm_medium"),
  utmCampaign: text("utm_campaign"),
  utmTerm: text("utm_term"),
  utmContent: text("utm_content"),
  status: text("status").default("pending"),
  firedAt: timestamp("fired_at"),
  cancelledAt: timestamp("cancelled_at"),
  cancelReason: text("cancel_reason"),
  fraudScore: integer("fraud_score").default(0),
  fraudBlocked: boolean("fraud_blocked").default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("pending_conv_status_idx").on(table.status),
  index("pending_conv_woo_idx").on(table.wooOrderId),
  index("pending_conv_order_idx").on(table.orderId),
  index("pending_conv_status_created_idx").on(table.status, table.createdAt),
]);

export const insertPendingConversionSchema = createInsertSchema(pendingConversions).omit({
  id: true,
  createdAt: true,
  firedAt: true,
  cancelledAt: true,
});

export type InsertPendingConversion = z.infer<typeof insertPendingConversionSchema>;
export type PendingConversion = typeof pendingConversions.$inferSelect;

export const fraudProfiles = pgTable("fraud_profiles", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  // Task #300 — multi-tenant. Tabellen er planlagt utfaset til fordel for
  // behavioral_profiles, men beholdes i overgangsperioden.
  tenantId: varchar("tenant_id").notNull().default("matrixcore"),
  phone: text("phone"),
  email: text("email"),
  ipAddress: text("ip_address"),
  addressHash: text("address_hash"),
  source: text("source").notNull(),
  wooOrderId: text("woo_order_id"),
  riskType: text("risk_type").notNull(),
  severity: text("severity").default("medium"),
  details: text("details"),
  isActive: boolean("is_active").default(true),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  expiresAt: timestamp("expires_at"),
}, (table) => [
  index("fraud_profiles_phone_idx").on(table.phone),
  index("fraud_profiles_email_idx").on(table.email),
  index("fraud_profiles_ip_idx").on(table.ipAddress),
  index("fraud_profiles_hash_idx").on(table.addressHash),
  index("fraud_profiles_active_idx").on(table.isActive),
  index("fraud_profiles_tenant_idx").on(table.tenantId),
]);

export const insertFraudProfileSchema = createInsertSchema(fraudProfiles).omit({
  id: true,
  createdAt: true,
});

export type InsertFraudProfile = z.infer<typeof insertFraudProfileSchema>;
export type FraudProfile = typeof fraudProfiles.$inferSelect;

export const wooSyncLog = pgTable("woo_sync_log", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  syncType: text("sync_type").notNull(),
  status: text("status").notNull(),
  recordsProcessed: integer("records_processed").default(0),
  recordsCreated: integer("records_created").default(0),
  recordsUpdated: integer("records_updated").default(0),
  errors: text("errors"),
  startedAt: timestamp("started_at").defaultNow().notNull(),
  completedAt: timestamp("completed_at"),
  duration: integer("duration"),
});

export const insertWooSyncLogSchema = createInsertSchema(wooSyncLog).omit({
  id: true,
  startedAt: true,
  completedAt: true,
});

export type InsertWooSyncLog = z.infer<typeof insertWooSyncLogSchema>;
export type WooSyncLog = typeof wooSyncLog.$inferSelect;

// Task #2975 — dedupe-rad for WooCommerce inbound-webhook.
// Speilet av `payment_events` for PSP-webhookene: vi insetter raden
// SISTE steg, etter at upsert mot orders/customers har lykkes. Hvis
// upsert kaster (DB-timeout, FK-konflikt) skrives INGEN rad, og WC sin
// neste retry får kjørt full kjede på nytt. `deliveryId` er unik per
// utlevering fra WooCommerce (`x-wc-webhook-delivery-id`) — WC sender
// samme delivery-id ved retries av samme event.
export const wcInboundEvents = pgTable("wc_inbound_events", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  deliveryId: text("delivery_id").notNull().unique(),
  webhookId: text("webhook_id"),
  topic: text("topic").notNull(),
  resourceId: text("resource_id"),
  rawPayload: jsonb("raw_payload"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("wc_inbound_events_topic_idx").on(table.topic),
  index("wc_inbound_events_created_idx").on(table.createdAt),
]);

export const insertWcInboundEventSchema = createInsertSchema(wcInboundEvents).omit({
  id: true,
  createdAt: true,
});

export type InsertWcInboundEvent = z.infer<typeof insertWcInboundEventSchema>;
export type WcInboundEvent = typeof wcInboundEvents.$inferSelect;

export const visitorProfiles = pgTable("visitor_profiles", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  // Task #300 — multi-tenant.
  tenantId: varchar("tenant_id").notNull().default("matrixcore"),
  visitorId: text("visitor_id").notNull(),
  language: text("language"),
  languages: text("languages"),
  timezone: text("timezone"),
  os: text("os"),
  platform: text("platform"),
  screenWidth: integer("screen_width"),
  screenHeight: integer("screen_height"),
  screenColorDepth: integer("screen_color_depth"),
  viewportWidth: integer("viewport_width"),
  viewportHeight: integer("viewport_height"),
  devicePixelRatio: text("device_pixel_ratio"),
  connectionType: text("connection_type"),
  connectionDownlink: text("connection_downlink"),
  connectionRtt: integer("connection_rtt"),
  cpuCores: integer("cpu_cores"),
  deviceMemory: text("device_memory"),
  touchSupport: boolean("touch_support"),
  maxTouchPoints: integer("max_touch_points"),
  cookiesEnabled: boolean("cookies_enabled"),
  doNotTrack: boolean("do_not_track"),
  gpuVendor: text("gpu_vendor"),
  gpuRenderer: text("gpu_renderer"),
  adBlocker: boolean("ad_blocker"),
  visitCount: integer("visit_count").default(0),
  pluginCount: integer("plugin_count"),
  ipAddress: text("ip_address"),
  ipCity: text("ip_city"),
  ipRegion: text("ip_region"),
  ipCountry: text("ip_country"),
  ipIsp: text("ip_isp"),
  ipTimezone: text("ip_timezone"),
  ipLat: text("ip_lat"),
  ipLon: text("ip_lon"),
  browserName: text("browser_name"),
  browserVersion: text("browser_version"),
  osVersion: text("os_version"),
  deviceBrand: text("device_brand"),
  deviceModel: text("device_model"),
  userAgent: text("user_agent"),
  vpnSuspected: boolean("vpn_suspected").default(false),
  vpnReason: text("vpn_reason"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("visitor_profiles_visitor_idx").on(table.visitorId),
  index("visitor_profiles_tenant_idx").on(table.tenantId),
]);

export const insertVisitorProfileSchema = createInsertSchema(visitorProfiles).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertVisitorProfile = z.infer<typeof insertVisitorProfileSchema>;
export type VisitorProfile = typeof visitorProfiles.$inferSelect;

export const abandonedCarts = pgTable("abandoned_carts", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  visitorId: text("visitor_id"),
  sessionId: text("session_id"),
  firstName: text("first_name"),
  lastName: text("last_name"),
  email: text("email"),
  phone: text("phone"),
  address: text("address"),
  zipCode: text("zip_code"),
  city: text("city"),
  recoveryToken: text("recovery_token").notNull().unique(),
  emailSent: boolean("email_sent").default(false),
  emailSentAt: timestamp("email_sent_at"),
  smsSent: boolean("sms_sent").default(false),
  smsSentAt: timestamp("sms_sent_at"),
  recovered: boolean("recovered").default(false),
  recoveredAt: timestamp("recovered_at"),
  convertedOrderId: text("converted_order_id"),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("abandoned_carts_email_idx").on(table.email),
  index("abandoned_carts_phone_idx").on(table.phone),
  index("abandoned_carts_token_idx").on(table.recoveryToken),
  index("abandoned_carts_visitor_idx").on(table.visitorId),
]);

export const insertAbandonedCartSchema = createInsertSchema(abandonedCarts).omit({
  id: true,
  emailSent: true,
  emailSentAt: true,
  smsSent: true,
  smsSentAt: true,
  recovered: true,
  recoveredAt: true,
  convertedOrderId: true,
  createdAt: true,
});

export type InsertAbandonedCart = z.infer<typeof insertAbandonedCartSchema>;
export type AbandonedCart = typeof abandonedCarts.$inferSelect;

export const customerHistory = pgTable("customer_history", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  phone: text("phone").notNull().unique(),
  email: text("email"),
  firstName: text("first_name"),
  lastName: text("last_name"),
  totalWooOrders: integer("total_woo_orders").default(0),
  completedOrders: integer("completed_orders").default(0),
  cancelledOrders: integer("cancelled_orders").default(0),
  refundedOrders: integer("refunded_orders").default(0),
  failedOrders: integer("failed_orders").default(0),
  totalSpent: integer("total_spent").default(0),
  cancellationRate: integer("cancellation_rate").default(0),
  firstOrderDate: timestamp("first_order_date"),
  lastOrderDate: timestamp("last_order_date"),
  subscriptionStatus: text("subscription_status"),
  subscriptionCancelCount: integer("subscription_cancel_count").default(0),
  subscriptionRestartCount: integer("subscription_restart_count").default(0),
  shortestSubscriptionDays: integer("shortest_subscription_days"),
  riskLevel: text("risk_level").default("low"),
  riskScore: integer("risk_score").default(0),
  riskFlags: text("risk_flags"),
  lastSyncedAt: timestamp("last_synced_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("customer_history_phone_idx").on(table.phone),
  index("customer_history_risk_idx").on(table.riskLevel),
  index("customer_history_risk_score_idx").on(table.riskScore),
]);

export type CustomerHistory = typeof customerHistory.$inferSelect;

export const fbEventLog = pgTable("fb_event_log", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  eventName: text("event_name").notNull(),
  eventId: text("event_id").notNull(),
  eventTime: integer("event_time").notNull(),
  eventSourceUrl: text("event_source_url"),
  actionSource: text("action_source").default("website"),
  hasEmail: boolean("has_email").default(false),
  hasPhone: boolean("has_phone").default(false),
  hasFirstName: boolean("has_fn").default(false),
  hasLastName: boolean("has_ln").default(false),
  hasExternalId: boolean("has_external_id").default(false),
  hasFbp: boolean("has_fbp").default(false),
  hasFbc: boolean("has_fbc").default(false),
  hasIp: boolean("has_ip").default(false),
  hasUserAgent: boolean("has_ua").default(false),
  hasCity: boolean("has_city").default(false),
  hasZip: boolean("has_zip").default(false),
  hasCountry: boolean("has_country").default(false),
  hasContents: boolean("has_contents").default(false),
  paramCount: integer("param_count").default(0),
  success: boolean("success").default(false),
  errorMessage: text("error_message"),
  fbResponseId: text("fb_response_id"),
  orderId: text("order_id"),
  wooOrderId: text("woo_order_id"),
  visitorId: text("visitor_id"),
  isDelayed: boolean("is_delayed").default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("fb_event_log_event_name_idx").on(table.eventName),
  index("fb_event_log_created_idx").on(table.createdAt),
  index("fb_event_log_order_idx").on(table.orderId),
  index("fb_event_log_success_idx").on(table.success),
  index("fb_log_event_created_idx").on(table.eventName, table.createdAt),
]);

export const insertFbEventLogSchema = createInsertSchema(fbEventLog).omit({
  id: true,
  createdAt: true,
});

export type InsertFbEventLog = z.infer<typeof insertFbEventLogSchema>;
export type FbEventLog = typeof fbEventLog.$inferSelect;
