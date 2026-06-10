// Task #2299 — Membership + paid community.
//
// Åpner virksomheter hvor produktet er TILGANG istedenfor en fysisk vare:
// content creators, bransjeforeninger, online-skoler, paywall-aviser,
// donor-programmer.
//
// Datamodell-oversikt:
//   - membership_tiers + tier_features = tilbudet (gratis/basic/premium/VIP).
//   - memberships + tier_changes = kundens abonnement, gjenbruker eksisterende
//     subscription-engine via subscription_id + provider-ref i metadata.
//   - membership_content_items + membership_content_progress +
//     membership_content_certificates = innholds-gating, progresjon, sertifikater.
//   - donation_campaigns + donations + tax_receipts = donor-modul med
//     norsk skattefradrag-kvittering.
//   - community_links = bro mot Discord/Slack pr kunde.
//
// NB: Alle pris-felter er ØRE (suffix `_ore` eller `Ore` i ts) — se
// gotchas i replit.md. Tenant-felter MÅ være satt for at scope skal virke.

import { sql } from "drizzle-orm";
import {
  pgTable, text, varchar, timestamp, integer, boolean, jsonb,
  index, uniqueIndex, check,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

// =====================================================================
// membership_tiers — tier-definisjoner pr tenant.
// =====================================================================
export const membershipTiers = pgTable("membership_tiers", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().default("matrixcore"),
  organizationId: varchar("organization_id"),
  brandId: varchar("brand_id"),
  frontId: varchar("front_id"),
  name: text("name").notNull(),
  slug: text("slug").notNull(),
  description: text("description"),
  // Pris i ØRE (kr * 100). 0 = gratis tier.
  priceOre: integer("price_ore").notNull().default(0),
  currency: text("currency").notNull().default("NOK"),
  // 'month' | 'year' | 'lifetime'. lifetime = ingen fornyelse.
  billingInterval: text("billing_interval").notNull().default("month"),
  trialDays: integer("trial_days").notNull().default(0),
  // Sortering i UI + paywall (lavest = mest restriktiv tilgang).
  sortOrder: integer("sort_order").notNull().default(0),
  // 'active' | 'archived' — archived skjules fra storefront men beholdes
  // for eksisterende medlemmer.
  status: text("status").notNull().default("active"),
  // Stripe Price ID / Vipps agreement-template / annet PSP-id for at
  // checkout kan binde tier til riktig PSP-objekt.
  pspPriceRef: text("psp_price_ref"),
  metadata: jsonb("metadata").default(sql`'{}'::jsonb`),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("membership_tiers_tenant_slug_unq").on(t.tenantId, t.slug),
  index("membership_tiers_tenant_idx").on(t.tenantId),
  index("membership_tiers_front_idx").on(t.frontId),
  index("membership_tiers_status_idx").on(t.status),
]);

export const insertMembershipTierSchema = createInsertSchema(membershipTiers).omit({
  id: true, createdAt: true, updatedAt: true,
});
export type InsertMembershipTier = z.infer<typeof insertMembershipTierSchema>;
export type MembershipTier = typeof membershipTiers.$inferSelect;

// =====================================================================
// tier_features — pluggbare features pr tier (key/value).
// =====================================================================
// Eksempel: { feature_key: "max_seats", value: "5" }, { "downloads", "true" }.
// Brukes av entitlement-resolver for å svare ja/nei på vilkårlige features.
export const tierFeatures = pgTable("tier_features", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tierId: varchar("tier_id").notNull().references(() => membershipTiers.id, { onDelete: "cascade" }),
  featureKey: text("feature_key").notNull(),
  value: text("value").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("tier_features_tier_key_unq").on(t.tierId, t.featureKey),
  index("tier_features_tier_idx").on(t.tierId),
]);

export const insertTierFeatureSchema = createInsertSchema(tierFeatures).omit({
  id: true, createdAt: true,
});
export type InsertTierFeature = z.infer<typeof insertTierFeatureSchema>;
export type TierFeature = typeof tierFeatures.$inferSelect;

// Task #2979 — Kanonisk status-set for medlemskap. Eksporteres så
// kall-steder (psp-binding, scheduler, admin-UI) deler én sannhetskilde.
// MÅ erklæres FØR `memberships`-tabellen fordi pgTable kjører config-
// callbacken umiddelbart (TDZ ville krasjet ved import).
export const MEMBERSHIP_STATUSES = [
  "incomplete",
  "trialing",
  "active",
  "past_due",
  "paused",
  "cancelled",
  "expired",
] as const;
export type MembershipStatusValue = (typeof MEMBERSHIP_STATUSES)[number];

// =====================================================================
// memberships — kundens aktive medlemskap pr tenant/brand.
// =====================================================================
// Én kunde kan ha flere memberships (f.eks. ulike tenants / brands), men
// kun ÉN aktiv pr (tenant_id, customer_id, brand_id). Vi enforcer ikke
// constraint i DB — entitlement-resolver tar nyeste aktive rad.
export const memberships = pgTable("memberships", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().default("matrixcore"),
  organizationId: varchar("organization_id"),
  brandId: varchar("brand_id"),
  frontId: varchar("front_id"),
  customerId: varchar("customer_id").notNull(),
  tierId: varchar("tier_id").notNull().references(() => membershipTiers.id),
  // Task #2979 — kanonisk status-enum, håndhevet via CHECK i tabellen.
  // 'incomplete' dekker PSP-binding-flyten (se membership/psp-binding.ts).
  // Task #2987 — typet til `MembershipStatusValue` slik at TS fanger
  // ukjente verdier på kompileringstid.
  status: text("status").$type<MembershipStatusValue>().notNull().default("active"),
  startedAt: timestamp("started_at").defaultNow().notNull(),
  trialEndsAt: timestamp("trial_ends_at"),
  currentPeriodStart: timestamp("current_period_start"),
  currentPeriodEnd: timestamp("current_period_end"),
  cancelledAt: timestamp("cancelled_at"),
  cancelAtPeriodEnd: boolean("cancel_at_period_end").notNull().default(false),
  pausedUntil: timestamp("paused_until"),
  // Lenke til eksisterende abo-engine når PSP-fornyelse brukes. NULL =
  // gratis tier eller manuelt admin-opprettet medlemskap.
  subscriptionId: varchar("subscription_id"),
  // PSP-spesifikt felt for direkte oppslag (Stripe sub id, Vipps agreement).
  providerSubscriptionRef: text("provider_subscription_ref"),
  metadata: jsonb("metadata").default(sql`'{}'::jsonb`),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  index("memberships_tenant_idx").on(t.tenantId),
  index("memberships_customer_idx").on(t.customerId),
  index("memberships_tier_idx").on(t.tierId),
  index("memberships_status_idx").on(t.status),
  index("memberships_tenant_customer_idx").on(t.tenantId, t.customerId),
  // Task #2979 — håndhev kanonisk status-enum.
  check(
    "memberships_status_check",
    sql`${t.status} IN (${sql.join(
      MEMBERSHIP_STATUSES.map((s) => sql`${s}`),
      sql`, `,
    )})`,
  ),
]);

export const insertMembershipSchema = createInsertSchema(memberships).omit({
  id: true, createdAt: true, updatedAt: true,
});
export type InsertMembership = z.infer<typeof insertMembershipSchema>;
export type Membership = typeof memberships.$inferSelect;

// =====================================================================
// tier_changes — historikk over tier-bytter med pro-rata-beløp.
// =====================================================================
export const tierChanges = pgTable("tier_changes", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  membershipId: varchar("membership_id").notNull().references(() => memberships.id, { onDelete: "cascade" }),
  fromTierId: varchar("from_tier_id"),
  toTierId: varchar("to_tier_id").notNull(),
  // Pro-rata-beløp i ØRE. Positivt = kunden betaler ekstra (oppgrader),
  // negativt = kunden får kreditt (nedgrader).
  proratedAmountOre: integer("prorated_amount_ore").notNull().default(0),
  reason: text("reason"),
  changedByUserId: varchar("changed_by_user_id"),
  changedAt: timestamp("changed_at").defaultNow().notNull(),
}, (t) => [
  index("tier_changes_membership_idx").on(t.membershipId),
  index("tier_changes_changed_at_idx").on(t.changedAt),
]);

export const insertTierChangeSchema = createInsertSchema(tierChanges).omit({
  id: true, changedAt: true,
});
export type InsertTierChange = z.infer<typeof insertTierChangeSchema>;
export type TierChange = typeof tierChanges.$inferSelect;

// =====================================================================
// membership_content_items — gated innhold (artikkel/video/kurs/lyd).
// =====================================================================
// Egen tabell for å unngå tung kobling mot eksisterende `articles`-tabell
// (som allerede har sin egen plan_item_id-koblingsmekanikk). Storefront
// SDK leser herfra for paywall-rendering.
export const membershipContentItems = pgTable("membership_content_items", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().default("matrixcore"),
  brandId: varchar("brand_id"),
  frontId: varchar("front_id"),
  // 'article' | 'video' | 'audio' | 'course_module' | 'download'.
  type: text("type").notNull().default("article"),
  slug: text("slug").notNull(),
  title: text("title").notNull(),
  // Body som JSONB lar oss lagre rich text uten å låse format.
  body: jsonb("body").default(sql`'{}'::jsonb`),
  // Lenke til DAM-asset (video URL, bilde-id, osv).
  assetId: varchar("asset_id"),
  // Minste tier-nivå for full tilgang. NULL = åpent (gratis-medlem holder).
  minTierId: varchar("min_tier_id").references(() => membershipTiers.id, { onDelete: "set null" }),
  // Smooth paywall: hvor stor andel av body som vises før paywall-kuttet.
  // 0 = full lås, 50 = halv synlig, 100 = ingen lås.
  smoothPaywallPct: integer("smooth_paywall_pct").notNull().default(0),
  // Tidssperre — innhold synlig først etter denne tid for valgte tier.
  // Lavere tier kan ha senere "unlock_at" via metadata.tier_unlock_offsets.
  publishedAt: timestamp("published_at"),
  // Geo-fence: ISO-2 land som er TILLATT (tom array = ingen restriksjon).
  geoAllowList: text("geo_allow_list").array().default(sql`'{}'::text[]`),
  // Geo-fence: ISO-2 land som er BLOKKERT.
  geoBlockList: text("geo_block_list").array().default(sql`'{}'::text[]`),
  // For progresjons-tracking: hvor mange "enheter" innholdet har
  // (avsnitt, leksjoner, sekunder video). Sertifikat utstedes ved
  // `progress_pct >= certification_threshold_pct` hvis issuesCertificate.
  totalUnits: integer("total_units").notNull().default(1),
  issuesCertificate: boolean("issues_certificate").notNull().default(false),
  certificationThresholdPct: integer("certification_threshold_pct").notNull().default(80),
  status: text("status").notNull().default("draft"), // 'draft' | 'published' | 'archived'
  metadata: jsonb("metadata").default(sql`'{}'::jsonb`),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("membership_content_items_tenant_slug_unq").on(t.tenantId, t.slug),
  index("membership_content_items_tenant_idx").on(t.tenantId),
  index("membership_content_items_front_idx").on(t.frontId),
  index("membership_content_items_min_tier_idx").on(t.minTierId),
  index("membership_content_items_status_idx").on(t.status),
]);

export const insertMembershipContentItemSchema = createInsertSchema(membershipContentItems).omit({
  id: true, createdAt: true, updatedAt: true,
});
export type InsertMembershipContentItem = z.infer<typeof insertMembershipContentItemSchema>;
export type MembershipContentItem = typeof membershipContentItems.$inferSelect;

// =====================================================================
// membership_content_progress — progresjons-tracking pr (kunde, content).
// =====================================================================
export const membershipContentProgress = pgTable("membership_content_progress", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  customerId: varchar("customer_id").notNull(),
  contentId: varchar("content_id").notNull().references(() => membershipContentItems.id, { onDelete: "cascade" }),
  // 0–100. Når = 100 settes completedAt og evt. sertifikat utstedes.
  progressPct: integer("progress_pct").notNull().default(0),
  unitsCompleted: integer("units_completed").notNull().default(0),
  startedAt: timestamp("started_at").defaultNow().notNull(),
  lastSeenAt: timestamp("last_seen_at").defaultNow().notNull(),
  completedAt: timestamp("completed_at"),
}, (t) => [
  uniqueIndex("membership_content_progress_customer_content_unq").on(t.customerId, t.contentId),
  index("membership_content_progress_customer_idx").on(t.customerId),
  index("membership_content_progress_content_idx").on(t.contentId),
]);

export const insertMembershipContentProgressSchema = createInsertSchema(membershipContentProgress).omit({
  id: true, startedAt: true, lastSeenAt: true,
});
export type InsertMembershipContentProgress = z.infer<typeof insertMembershipContentProgressSchema>;
export type MembershipContentProgress = typeof membershipContentProgress.$inferSelect;

// =====================================================================
// membership_content_certificates — utstedte gjennomførings-bevis (PDF).
// =====================================================================
export const membershipContentCertificates = pgTable("membership_content_certificates", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().default("matrixcore"),
  customerId: varchar("customer_id").notNull(),
  contentId: varchar("content_id").notNull().references(() => membershipContentItems.id),
  // Snapshot av navn på utstedelses-tidspunktet, så sertifikatet ikke
  // endrer seg om kunden senere bytter navn.
  recipientName: text("recipient_name").notNull(),
  certificateNumber: text("certificate_number").notNull(),
  pdfUrl: text("pdf_url"),
  issuedAt: timestamp("issued_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("membership_content_certificates_number_unq").on(t.certificateNumber),
  uniqueIndex("membership_content_certificates_customer_content_unq").on(t.customerId, t.contentId),
  index("membership_content_certificates_tenant_idx").on(t.tenantId),
  index("membership_content_certificates_customer_idx").on(t.customerId),
]);

export const insertMembershipContentCertificateSchema = createInsertSchema(membershipContentCertificates).omit({
  id: true, issuedAt: true,
});
export type InsertMembershipContentCertificate = z.infer<typeof insertMembershipContentCertificateSchema>;
export type MembershipContentCertificate = typeof membershipContentCertificates.$inferSelect;

// =====================================================================
// donation_campaigns — fundraising-kampanjer for ideelle.
// =====================================================================
export const donationCampaigns = pgTable("donation_campaigns", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().default("matrixcore"),
  organizationId: varchar("organization_id"),
  brandId: varchar("brand_id"),
  frontId: varchar("front_id"),
  name: text("name").notNull(),
  slug: text("slug").notNull(),
  description: text("description"),
  // Mål i ØRE. NULL = åpen kampanje uten konkret mål.
  goalOre: integer("goal_ore"),
  // Denormalisert sum av confirmed donasjoner (raw SQL-oppdatert ved donate).
  raisedOre: integer("raised_ore").notNull().default(0),
  startsAt: timestamp("starts_at"),
  endsAt: timestamp("ends_at"),
  status: text("status").notNull().default("active"), // 'draft' | 'active' | 'closed'
  metadata: jsonb("metadata").default(sql`'{}'::jsonb`),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("donation_campaigns_tenant_slug_unq").on(t.tenantId, t.slug),
  index("donation_campaigns_tenant_idx").on(t.tenantId),
  index("donation_campaigns_status_idx").on(t.status),
]);

export const insertDonationCampaignSchema = createInsertSchema(donationCampaigns).omit({
  id: true, createdAt: true, updatedAt: true, raisedOre: true,
});
export type InsertDonationCampaign = z.infer<typeof insertDonationCampaignSchema>;
export type DonationCampaign = typeof donationCampaigns.$inferSelect;

// =====================================================================
// donations — engangs- eller månedlig donasjon.
// =====================================================================
export const donations = pgTable("donations", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().default("matrixcore"),
  customerId: varchar("customer_id"),
  campaignId: varchar("campaign_id").references(() => donationCampaigns.id, { onDelete: "set null" }),
  // Beløp i ØRE.
  amountOre: integer("amount_ore").notNull(),
  currency: text("currency").notNull().default("NOK"),
  // 'one_time' | 'monthly' | 'yearly'.
  frequency: text("frequency").notNull().default("one_time"),
  // 'public' | 'name_only' | 'anonymous' — styrer hva donor-tavle viser.
  anonymity: text("anonymity").notNull().default("public"),
  // Skattefradrag-status: pending → confirmed → reported. Norge gir
  // skattefradrag for gaver til godkjente organisasjoner — vi snapshotter
  // beløpet inn på `tax_receipts` ved årlig batch-jobb.
  taxDeductible: boolean("tax_deductible").notNull().default(true),
  taxReceiptId: varchar("tax_receipt_id"),
  // PSP-spor for matching (Stripe Charge id, Vipps transactionId).
  providerPaymentRef: text("provider_payment_ref"),
  // Status: 'pending' | 'confirmed' | 'failed' | 'refunded'.
  status: text("status").notNull().default("pending"),
  donorName: text("donor_name"),
  donorEmail: text("donor_email"),
  // Norsk fødselsnummer (kryptert/maskert) — Skatteetaten krever dette
  // for innrapportering. Lagres som hash i metadata, ikke i klartekst.
  metadata: jsonb("metadata").default(sql`'{}'::jsonb`),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  confirmedAt: timestamp("confirmed_at"),
}, (t) => [
  index("donations_tenant_idx").on(t.tenantId),
  index("donations_campaign_idx").on(t.campaignId),
  index("donations_customer_idx").on(t.customerId),
  index("donations_status_idx").on(t.status),
  index("donations_created_at_idx").on(t.createdAt),
]);

export const insertDonationSchema = createInsertSchema(donations).omit({
  id: true, createdAt: true, confirmedAt: true, taxReceiptId: true,
});
export type InsertDonation = z.infer<typeof insertDonationSchema>;
export type Donation = typeof donations.$inferSelect;

// =====================================================================
// tax_receipts — årlig batch-skattefradrag-kvittering (norsk format).
// =====================================================================
export const taxReceipts = pgTable("tax_receipts", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().default("matrixcore"),
  customerId: varchar("customer_id").notNull(),
  year: integer("year").notNull(),
  // Sum av alle confirmed donasjoner i året. ØRE.
  totalAmountOre: integer("total_amount_ore").notNull(),
  // Antall donasjoner med i denne kvitteringen.
  donationCount: integer("donation_count").notNull().default(0),
  // Sekvensielt nr. innenfor (tenant, year). Brukes på PDF-en.
  receiptNumber: text("receipt_number").notNull(),
  recipientName: text("recipient_name").notNull(),
  recipientEmail: text("recipient_email"),
  // Snapshot av Skatteetaten-felter på utstedelses-tidspunktet.
  pdfUrl: text("pdf_url"),
  // Status: 'pending' | 'issued' | 'sent' | 'reported'. 'reported' =
  // innrapportert til Skatteetaten via XML-export.
  status: text("status").notNull().default("pending"),
  issuedAt: timestamp("issued_at").defaultNow().notNull(),
  sentAt: timestamp("sent_at"),
  reportedAt: timestamp("reported_at"),
}, (t) => [
  uniqueIndex("tax_receipts_tenant_customer_year_unq").on(t.tenantId, t.customerId, t.year),
  uniqueIndex("tax_receipts_number_unq").on(t.tenantId, t.receiptNumber),
  index("tax_receipts_tenant_year_idx").on(t.tenantId, t.year),
  index("tax_receipts_status_idx").on(t.status),
]);

export const insertTaxReceiptSchema = createInsertSchema(taxReceipts).omit({
  id: true, issuedAt: true, sentAt: true, reportedAt: true,
});
export type InsertTaxReceipt = z.infer<typeof insertTaxReceiptSchema>;
export type TaxReceipt = typeof taxReceipts.$inferSelect;

// =====================================================================
// tax_report_artifacts — persistert snapshot av Skatteetaten-XML.
// =====================================================================
// Task #2498: når enten admin trigger XML-export ELLER scheduler
// kjører den årlige jobben, lagrer vi XML-strengen som en uforanderlig
// snapshot. Slik kan vi laste ned akkurat den filen som ble innrapportert
// selv om underliggende donations endrer seg senere (refundering osv).
// `xml` er hele filen som tekst — typisk < 200KB pr tenant-år.
export const taxReportArtifacts = pgTable("tax_report_artifacts", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().default("matrixcore"),
  year: integer("year").notNull(),
  // Hvor mange kvitteringer som var inkludert i denne snapshoten.
  receiptCount: integer("receipt_count").notNull().default(0),
  // Sum av alle inkluderte kvitteringer (ØRE).
  totalAmountOre: integer("total_amount_ore").notNull().default(0),
  // 'manual' (admin trigget) eller 'scheduler'.
  source: text("source").notNull().default("manual"),
  xml: text("xml").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  index("tax_report_artifacts_tenant_year_idx").on(t.tenantId, t.year),
]);

export type TaxReportArtifact = typeof taxReportArtifacts.$inferSelect;

// =====================================================================
// community_links — bro mot eksterne community-plattformer.
// =====================================================================
// Én rad pr (customer, provider). Discord-bot leser disse for å
// tildele/fjerne roller når memberships.status endrer seg.
export const communityLinks = pgTable("community_links", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().default("matrixcore"),
  customerId: varchar("customer_id").notNull(),
  // 'discord' | 'slack' | 'discourse'.
  provider: text("provider").notNull(),
  // Ekstern bruker-id i providerens system (Discord user id, Slack user id).
  externalUserId: text("external_user_id").notNull(),
  // Hvilke roller/grupper kunden har fått tildelt. Discord-bot synker
  // mot dette ved tier-endringer.
  assignedRoles: text("assigned_roles").array().default(sql`'{}'::text[]`),
  // 'pending' | 'linked' | 'revoked' — pending = invitasjon sendt men
  // ikke bekreftet av brukeren.
  status: text("status").notNull().default("pending"),
  linkedAt: timestamp("linked_at").defaultNow().notNull(),
  lastSyncedAt: timestamp("last_synced_at"),
  metadata: jsonb("metadata").default(sql`'{}'::jsonb`),
}, (t) => [
  // Tenant-scoped unique key — hindrer at en kunde-id i én tenant
  // overskriver community-link i en annen tenant via samme provider.
  uniqueIndex("community_links_tenant_customer_provider_unq").on(t.tenantId, t.customerId, t.provider),
  index("community_links_tenant_idx").on(t.tenantId),
  index("community_links_provider_idx").on(t.provider),
  index("community_links_status_idx").on(t.status),
]);

export const insertCommunityLinkSchema = createInsertSchema(communityLinks).omit({
  id: true, linkedAt: true, lastSyncedAt: true,
});
export type InsertCommunityLink = z.infer<typeof insertCommunityLinkSchema>;
export type CommunityLink = typeof communityLinks.$inferSelect;

// =====================================================================
// membership_psp_sync_log — idempotency for muterende PSP-operasjoner
// (Stripe Subscription create/update, Vipps agreement create). Mønster
// fra accounting_sync_log (Task #2376). Task #2442 (MVP-1).
// =====================================================================
export const membershipPspSyncLog = pgTable("membership_psp_sync_log", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  membershipId: varchar("membership_id").notNull().references(() => memberships.id, { onDelete: "cascade" }),
  // 'create_subscription' | 'change_tier' | 'cancel_subscription' | 'renew' | 'manual_create'
  kind: text("kind").notNull(),
  idempotencyKey: text("idempotency_key").notNull(),
  // 'stripe' | 'vipps' | 'manual'
  provider: text("provider").notNull(),
  providerRef: text("provider_ref"),
  status: text("status").notNull().default("pending"), // 'pending' | 'success' | 'failed'
  attempts: integer("attempts").notNull().default(0),
  lastError: text("last_error"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  completedAt: timestamp("completed_at"),
}, (t) => [
  uniqueIndex("membership_psp_sync_log_key_unq").on(t.tenantId, t.membershipId, t.kind, t.idempotencyKey),
  index("membership_psp_sync_log_membership_idx").on(t.membershipId),
  index("membership_psp_sync_log_status_idx").on(t.status),
]);

export const insertMembershipPspSyncLogSchema = createInsertSchema(membershipPspSyncLog).omit({
  id: true, createdAt: true, completedAt: true,
});
export type InsertMembershipPspSyncLog = z.infer<typeof insertMembershipPspSyncLogSchema>;
export type MembershipPspSyncLog = typeof membershipPspSyncLog.$inferSelect;

// =====================================================================
// membership_lifecycle_events — append-only event-log brukt av
// scheduler, audit og community-bridge for å spore status-endringer
// over tid. Task #2442 (MVP-1).
// =====================================================================
export const membershipLifecycleEvents = pgTable("membership_lifecycle_events", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  // Task #2772 — Nullable fordi gave-flyten logger 'gift_email_sent'
  // FØR mottakeren har claim'et og fått eget medlemskap.
  membershipId: varchar("membership_id").references(() => memberships.id, { onDelete: "cascade" }),
  customerId: varchar("customer_id").notNull(),
  // 'created' | 'tier_changed' | 'paused' | 'resumed' | 'cancelled'
  // | 'expired' | 'reactivated' | 'renewed' | 'payment_failed'
  // | 'grace_started' | 'downgraded_to_free'
  // | 'gift_email_sent' | 'transfer_email_sent'  (Task #2772)
  eventType: text("event_type").notNull(),
  fromTierId: varchar("from_tier_id"),
  toTierId: varchar("to_tier_id"),
  // Pro-rata-beløp, PSP-ref, retry-count osv.
  payload: jsonb("payload").default(sql`'{}'::jsonb`),
  // Hvilke bridges (discord/discourse) som har plukket opp eventet.
  bridgeStatus: jsonb("bridge_status").default(sql`'{}'::jsonb`),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  index("membership_lifecycle_events_tenant_idx").on(t.tenantId),
  index("membership_lifecycle_events_membership_idx").on(t.membershipId),
  index("membership_lifecycle_events_customer_idx").on(t.customerId),
  index("membership_lifecycle_events_created_idx").on(t.createdAt.desc()),
]);

export const insertMembershipLifecycleEventSchema = createInsertSchema(membershipLifecycleEvents).omit({
  id: true, createdAt: true,
});
export type InsertMembershipLifecycleEvent = z.infer<typeof insertMembershipLifecycleEventSchema>;
export type MembershipLifecycleEvent = typeof membershipLifecycleEvents.$inferSelect;

// =====================================================================
// community_bridges — Task #2498. Per-tenant OAuth/SSO-konfig for
// community-providere (Discourse, Discord, Slack). Selve secrets bor
// her som maskerte felt; ekte produksjons-rotasjon flyttes til
// connector_secrets-vaulten i en oppfølger.
// =====================================================================
export const communityBridges = pgTable("community_bridges", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().default("matrixcore"),
  // 'discourse' | 'discord' | 'slack'
  provider: text("provider").notNull(),
  // Display-navn ("Ditt Selskap forum"). Brukes i admin-UI.
  label: text("label"),
  // Discourse: forum-base-URL ("https://forum.example.com"). Discord/Slack: null.
  baseUrl: text("base_url"),
  // OAuth-config + bot-tokens. Vi lagrer som jsonb for å unngå migrasjon
  // når nye providere kommer til. Eksempel:
  //   discourse: { ssoSecret: "..." }
  //   discord:   { botToken: "...", guildId: "...", roleMap: { tier_slug: roleId } }
  //   slack:     { botToken: "...", workspaceId: "...", channelMap: {...} }
  // ssoSecret/botToken ville ideelt vært i secrets-vault (TODO).
  config: jsonb("config").default(sql`'{}'::jsonb`).notNull(),
  // 'active' | 'disabled' — disabled kobler ut sync uten å slette config.
  status: text("status").notNull().default("active"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("community_bridges_tenant_provider_unq").on(t.tenantId, t.provider),
  index("community_bridges_tenant_idx").on(t.tenantId),
  index("community_bridges_status_idx").on(t.status),
]);

export const insertCommunityBridgeSchema = createInsertSchema(communityBridges).omit({
  id: true, createdAt: true, updatedAt: true,
});
export type InsertCommunityBridge = z.infer<typeof insertCommunityBridgeSchema>;
export type CommunityBridge = typeof communityBridges.$inferSelect;

// =====================================================================
// membership_gifts — Task #2754. Kunde (eller admin) kjøper et
// medlemskap som gave til en e-post-adresse. Gaven har en claim-token
// som mottakeren bruker for å løse den inn (etter login/registrering).
// =====================================================================
export const membershipGifts = pgTable("membership_gifts", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().default("matrixcore"),
  brandId: varchar("brand_id"),
  frontId: varchar("front_id"),
  // Hvem ga gaven. NULL = admin-tildelt (kampanje, support-comp).
  fromCustomerId: varchar("from_customer_id"),
  // Mottaker — match på e-post ved innløsning. Vi normaliserer til lower-case.
  recipientEmail: text("recipient_email").notNull(),
  recipientName: text("recipient_name"),
  // Hvilket tier mottakeren får. Periode = én billing-periode (samme
  // intervall som tier — month/year/lifetime). Lifetime gir tier uten utløp.
  tierId: varchar("tier_id").notNull().references(() => membershipTiers.id),
  // Antall ekstra perioder (default 1) — gjør at giveren kan kjøpe
  // f.eks. 3 måneder. Lifetime ignorerer dette feltet.
  periodsGranted: integer("periods_granted").notNull().default(1),
  // Beløp betalt for gaven i ØRE (suffix _ore = ØRE per replit.md-konvensjon).
  amountOre: integer("amount_ore").notNull().default(0),
  currency: text("currency").notNull().default("NOK"),
  // PSP-ref når gaven er betalt via Stripe/Vipps. NULL for admin-tildelte.
  providerPaymentRef: text("provider_payment_ref"),
  // Personlig hilsen som vises i innløsings-UI/e-post.
  message: text("message"),
  // Engangs-token kun gyldig så lenge status='pending'. Vises i lenken
  // som sendes til mottakeren. 32 byte url-safe random.
  claimToken: text("claim_token").notNull(),
  // 'pending_payment' | 'pending' | 'claimed' | 'cancelled' | 'expired'.
  // Task #2773 — paid gifts (tier.priceOre > 0) opprettes som
  // 'pending_payment' og blir 'pending' (innløsbar) først når PSP-
  // webhook bekrefter at gift-PaymentIntent har lykkes.
  status: text("status").notNull().default("pending"),
  expiresAt: timestamp("expires_at"),
  claimedAt: timestamp("claimed_at"),
  claimedByCustomerId: varchar("claimed_by_customer_id"),
  // Medlemskap som ble opprettet ved innløsning — for opprydding og audit.
  membershipId: varchar("membership_id"),
  metadata: jsonb("metadata").default(sql`'{}'::jsonb`),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("membership_gifts_claim_token_unq").on(t.claimToken),
  index("membership_gifts_tenant_idx").on(t.tenantId),
  index("membership_gifts_recipient_email_idx").on(t.recipientEmail),
  index("membership_gifts_status_idx").on(t.status),
  index("membership_gifts_from_customer_idx").on(t.fromCustomerId),
]);

export const insertMembershipGiftSchema = createInsertSchema(membershipGifts).omit({
  id: true, createdAt: true, updatedAt: true,
});
export type InsertMembershipGift = z.infer<typeof insertMembershipGiftSchema>;
export type MembershipGift = typeof membershipGifts.$inferSelect;

// =====================================================================
// membership_transfers — Task #2754. Eier av et aktivt medlemskap kan
// overføre det til en annen kunde (ved e-post). Vi flytter customer_id
// på medlemskapet ved innløsning, og logger lifecycle 'transferred'.
// PSP-binding beholdes på rad (eier av agreement bytter også).
// =====================================================================
export const membershipTransfers = pgTable("membership_transfers", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().default("matrixcore"),
  membershipId: varchar("membership_id").notNull().references(() => memberships.id, { onDelete: "cascade" }),
  // Avgivende kunde — sannhets-kilde for "kan jeg overføre?".
  fromCustomerId: varchar("from_customer_id").notNull(),
  toEmail: text("to_email").notNull(),
  // Settes ved claim — kan være null inntil mottaker logger inn og
  // matcher e-posten.
  toCustomerId: varchar("to_customer_id"),
  claimToken: text("claim_token").notNull(),
  // 'pending' | 'claimed' | 'cancelled' | 'expired'.
  status: text("status").notNull().default("pending"),
  reason: text("reason"),
  expiresAt: timestamp("expires_at"),
  claimedAt: timestamp("claimed_at"),
  metadata: jsonb("metadata").default(sql`'{}'::jsonb`),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("membership_transfers_claim_token_unq").on(t.claimToken),
  index("membership_transfers_tenant_idx").on(t.tenantId),
  index("membership_transfers_membership_idx").on(t.membershipId),
  index("membership_transfers_from_customer_idx").on(t.fromCustomerId),
  index("membership_transfers_to_email_idx").on(t.toEmail),
  index("membership_transfers_status_idx").on(t.status),
]);

export const insertMembershipTransferSchema = createInsertSchema(membershipTransfers).omit({
  id: true, createdAt: true, updatedAt: true,
});
export type InsertMembershipTransfer = z.infer<typeof insertMembershipTransferSchema>;
export type MembershipTransfer = typeof membershipTransfers.$inferSelect;

// =====================================================================
// Public-facing types — entitlement-resolver returverdi.
// =====================================================================
// Brukes av storefront-SDK + community-bridge for å svare "hva har
// kunden tilgang til akkurat nå".
export type CustomerEntitlements = {
  customerId: string;
  tenantId: string;
  membershipId: string | null;
  tierId: string | null;
  tierSlug: string | null;
  tierName: string | null;
  status: string; // membership.status eller 'none'
  features: Record<string, string>; // tier_features key/value
  trialEndsAt: string | null;
  currentPeriodEnd: string | null;
};

// =====================================================================
// subscription_cancellation_responses — survey-svar ved kansellering.
// =====================================================================
// Task #3141 — Kansellerings-survey. Lagrer én rad per kansellering med
// strukturert årsak (enum) + fritekst og eventuell save-aksjon.
// `savedBy` viser om soft-save-tilbudet hjalp: 'pause'|'downgrade'|'none'.
export const CANCELLATION_REASONS = [
  "price",
  "not_a_fit",
  "not_using",
  "missing_feature",
  "support_experience",
  "found_alternative",
] as const;
export type CancellationReason = (typeof CANCELLATION_REASONS)[number];

export const CANCELLATION_SAVE_OPTIONS = ["pause", "skip_next", "none"] as const;
export type CancellationSaveOption = (typeof CANCELLATION_SAVE_OPTIONS)[number];

export const subscriptionCancellationResponses = pgTable("subscription_cancellation_responses", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().default("matrixcore"),
  subscriptionId: varchar("subscription_id").notNull(),
  customerId: varchar("customer_id"),
  reason: text("reason").$type<CancellationReason>().notNull(),
  freeText: text("free_text"),
  savedBy: text("saved_by").$type<CancellationSaveOption>().notNull().default("none"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  // Én survey-rad per kansellering. onConflictDoUpdate bruker denne.
  uniqueIndex("sub_cancellation_unique_sub").on(t.subscriptionId),
  index("sub_cancellation_tenant_idx").on(t.tenantId),
  index("sub_cancellation_customer_idx").on(t.customerId),
  index("sub_cancellation_created_at_idx").on(t.createdAt),
]);

export const insertSubscriptionCancellationResponseSchema = createInsertSchema(subscriptionCancellationResponses).omit({
  id: true, createdAt: true,
});
export type InsertSubscriptionCancellationResponse = z.infer<typeof insertSubscriptionCancellationResponseSchema>;
export type SubscriptionCancellationResponse = typeof subscriptionCancellationResponses.$inferSelect;

// Paywall-decision returnert til storefront SDK.
export type PaywallDecision = {
  contentId: string;
  slug: string;
  // 'allow' = full visning. 'paywall' = blokkert / smooth-cut. 'geo_blocked' = lukket pga geo.
  decision: "allow" | "paywall" | "geo_blocked" | "not_published";
  // Kun satt ved 'paywall': hvor stor andel av body skal vises.
  visiblePct: number;
  requiredTierId: string | null;
  requiredTierName: string | null;
  reason: string;
};

// =====================================================================
// subscription_mrr_snapshots — Task #3142 daglig MRR-bevegelse-snapshot.
// =====================================================================
// Én rad pr (tenant_id, date, plan_id). Daglig snapshot-jobb
// sammenligner aktive abonnementer mot gårsdagens snapshot og fordeler
// MRR-endringer i fire buckets:
//   existing      = uendret MRR fra forrige periode
//   activation    = ny MRR fra abonnementer som ikke eksisterte i går
//   expansion     = økt MRR fra abonnementer som eksisterte i går
//   contraction   = redusert MRR fra abonnementer som eksisterte i går
//   churn         = tapt MRR fra abonnementer som ikke lenger er aktive
//
// Alle beløp er i ØRE. NULL plan_id = aggregat på tvers av alle planer.
export const subscriptionMrrSnapshots = pgTable("subscription_mrr_snapshots", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().default("matrixcore"),
  // ISO-dato for snapshotet (YYYY-MM-DD).
  date: text("date").notNull(),
  // NULL = aggregert på tvers av alle planer; satt = kun denne planen.
  planId: varchar("plan_id"),
  planName: text("plan_name"),
  // Alle beløp i ØRE.
  existingMrrOre: integer("existing_mrr_ore").notNull().default(0),
  activationMrrOre: integer("activation_mrr_ore").notNull().default(0),
  expansionMrrOre: integer("expansion_mrr_ore").notNull().default(0),
  contractionMrrOre: integer("contraction_mrr_ore").notNull().default(0),
  churnMrrOre: integer("churn_mrr_ore").notNull().default(0),
  // Totalt antall aktive abonnementer på snapshot-dagen (for denne planen).
  activeCount: integer("active_count").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  index("subscription_mrr_snapshots_tenant_date_idx").on(t.tenantId, t.date),
  index("subscription_mrr_snapshots_date_plan_idx").on(t.date, t.planId),
]);

export const insertSubscriptionMrrSnapshotSchema = createInsertSchema(subscriptionMrrSnapshots).omit({
  id: true, createdAt: true,
});
export type InsertSubscriptionMrrSnapshot = z.infer<typeof insertSubscriptionMrrSnapshotSchema>;
export type SubscriptionMrrSnapshot = typeof subscriptionMrrSnapshots.$inferSelect;
