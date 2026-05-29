import { sql } from "drizzle-orm";
import { pgTable, text, varchar, timestamp, boolean, integer, index, json, jsonb, real, serial, uniqueIndex, primaryKey, doublePrecision } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import { orders } from "./orders";
import { adCampaigns } from "./marketing";

export const sites = pgTable("sites", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull().unique(),
  displayName: text("display_name"),
  siteType: text("site_type").default("woocommerce"),
  baseUrl: text("base_url").notNull(),
  wooConsumerKey: text("woo_consumer_key"),
  wooConsumerSecret: text("woo_consumer_secret"),
  themeColor: text("theme_color").default("#D4AF37"),
  logoUrl: text("logo_url"),
  stripeEnabled: boolean("stripe_enabled").default(false),
  stripePublishableKey: text("stripe_publishable_key"),
  stripeSecretKey: text("stripe_secret_key"),
  stripeWebhookSecret: text("stripe_webhook_secret"),
  // Task #2861 — To-veis Woo-sync. `consumer` (default) = dagens
  // oppførsel der Woo eier PIM/lager/pris og vi bare leser. `master`
  // = MatrixCORE pusher endringer på navn/beskrivelse/pris/lager/bilder
  // til Woo, og Woo blir presentasjonslag. Per-site valg slik at
  // SaaS-kunder kan velge "gate"-modus uten å påvirke andre sites.
  wooSyncMode: text("woo_sync_mode").notNull().default("consumer"),
  isActive: boolean("is_active").default(true),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// Task #2861 — Per-(product, site)-state for outbound Woo-push.
// En rad opprettes første gang en master-modus-site ser et produkt, og
// holder rede på siste push-checksum (av det vi sendte), siste observerte
// Woo-checksum (av det Woo svarte med på neste read) og evt. conflict-
// snapshot for diff-vieweren i admin. `lastPushedAt` driver delta-jobben
// (alle produkter endret etter denne tiden plukkes opp).
export const wooProductSyncState = pgTable("woo_product_sync_state", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  siteId: varchar("site_id").notNull().references(() => sites.id, { onDelete: "cascade" }),
  productId: varchar("product_id").notNull(),
  // Woo-produkt-ID som vi har skrevet til (NULL frem til første POST).
  wooProductId: text("woo_product_id"),
  // SHA-256 av JSON-payloaden vi sist sendte, slik at vi kan oppdage
  // at Woo har blitt endret utenfor MatrixCORE (lokal Woo-override).
  lastPushedChecksum: text("last_pushed_checksum"),
  // SHA-256 av Woo-svaret slik vi tolket det sist (samme nøkkelfelter).
  // Avvik mellom dette og en ny Woo-read = ekstern endring.
  lastWooChecksum: text("last_woo_checksum"),
  lastPushedAt: timestamp("last_pushed_at"),
  lastPushStatus: text("last_push_status"), // pushed | conflict | error | skipped
  lastPushError: text("last_push_error"),
  // Konflikt-snapshot. JSON med { ours, theirs, fields: string[] } slik
  // diff-vieweren kan vise side-by-side. NULL = ingen åpen konflikt.
  conflictDetectedAt: timestamp("conflict_detected_at"),
  conflictData: jsonb("conflict_data"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("woo_product_sync_state_site_product_uq").on(table.siteId, table.productId),
  index("woo_product_sync_state_site_idx").on(table.siteId),
  index("woo_product_sync_state_pushed_at_idx").on(table.lastPushedAt),
  index("woo_product_sync_state_conflict_idx").on(table.conflictDetectedAt),
]);

export type WooProductSyncState = typeof wooProductSyncState.$inferSelect;
export type InsertWooProductSyncState = typeof wooProductSyncState.$inferInsert;

// Task #2973 — Postgres-backed token-bucket for utgående WooCommerce-trafikk.
//
// Erstatter in-memory `TokenBucket` i `server/services/woocommerce/outbound.ts`
// slik at samlet rate holdes på tvers av alle app-noder ved multi-node-deploy.
// Én rad pr. site. `tokens` er dobbel-presisjon float slik at delvis refill
// mellom to kall bevares uten avrunding. Aktiveres via env-var
// `WOO_PG_RATE_LIMIT=true` (feature-flag for gradvis utrulling).
//
// Atomisk token-plukk kjøres som:
//   INSERT … ON CONFLICT (site_id) DO UPDATE
//     SET tokens = LEAST(burst, tokens + elapsed * rate) - 1
//   WHERE LEAST(burst, tokens + elapsed * rate) >= 1
//   RETURNING tokens
// Returnerer rad = token plukket. Tom = ikke nok tokens, vent og prøv igjen.
export const wooOutboundRateState = pgTable("woo_outbound_rate_state", {
  siteId: varchar("site_id").notNull().primaryKey(),
  tenantId: varchar("tenant_id"),
  tokens: doublePrecision("tokens").notNull().default(10),
  refilledAt: timestamp("refilled_at", { withTimezone: true }).defaultNow().notNull(),
});

export const insertSiteSchema = createInsertSchema(sites).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertSite = z.infer<typeof insertSiteSchema>;
export type Site = typeof sites.$inferSelect;

export const apiKeys = pgTable("api_keys", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  keyHash: text("key_hash").notNull().unique(),
  keyPrefix: text("key_prefix").notNull(),
  permissions: text("permissions").array().default(sql`'{}'::text[]`),
  rateLimit: integer("rate_limit").default(1000),
  isActive: boolean("is_active").default(true),
  lastUsedAt: timestamp("last_used_at"),
  expiresAt: timestamp("expires_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertApiKeySchema = createInsertSchema(apiKeys).omit({
  id: true,
  createdAt: true,
  lastUsedAt: true,
});

export type InsertApiKey = z.infer<typeof insertApiKeySchema>;
export type ApiKey = typeof apiKeys.$inferSelect;

export const webhooks = pgTable("webhooks", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  url: text("url").notNull(),
  secret: text("secret").notNull(),
  events: text("events").array().default(sql`'{}'::text[]`),
  isActive: boolean("is_active").default(true),
  lastTriggeredAt: timestamp("last_triggered_at"),
  failureCount: integer("failure_count").default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertWebhookSchema = createInsertSchema(webhooks).omit({
  id: true,
  createdAt: true,
  lastTriggeredAt: true,
  failureCount: true,
});

export type InsertWebhook = z.infer<typeof insertWebhookSchema>;
export type Webhook = typeof webhooks.$inferSelect;

export const webhookDeliveries = pgTable("webhook_deliveries", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  webhookId: varchar("webhook_id").references(() => webhooks.id).notNull(),
  event: text("event").notNull(),
  payload: text("payload").notNull(),
  responseStatus: integer("response_status"),
  responseBody: text("response_body"),
  success: boolean("success").default(false),
  attemptCount: integer("attempt_count").default(1),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export type WebhookDelivery = typeof webhookDeliveries.$inferSelect;

export const productReviews = pgTable("product_reviews", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  orderId: varchar("order_id").references(() => orders.id),
  // Task #622 — Stable join key fra anmeldelse → produkt for storefront-
  // aggregeringen (stjerne-snitt per produkt). Vi lagrer slug (ikke
  // productId) fordi review-skjemaet historisk har brukt slug, og
  // produkter kan endre id ved re-import. Forblir nullable: Task #1050
  // har backfilt eldre rader der ordren entydig peker på ett produkt,
  // men anmeldelser knyttet til multi-produkt-ordrer (eller helt uten
  // orderId) kan fortsatt være NULL og inngår da ikke i per-produkt-
  // aggregatet.
  productSlug: text("product_slug"),
  // Task #1057 — Når en moderator har sett på en anmeldelse uten
  // `productSlug` og bevisst valgt "ingen tilknytning" (f.eks. fordi
  // anmeldelsen ikke gjelder et katalog-produkt), settes denne til
  // true. Det skiller "ikke vurdert ennå" fra "vurdert, ingen kobling"
  // slik at admin-køen for manglende lenker ikke fortsetter å vise
  // ferdig-vurderte rader. Når `productSlug` settes (manuelt eller
  // automatisk) regnes også raden som vurdert, så filteret bare
  // surfacer rader som faktisk trenger handling.
  productLinkReviewed: boolean("product_link_reviewed").default(false).notNull(),
  // Task #1067 — Liten audit-trail på manuell produkt-tilknytning. Når
  // en moderator setter eller fjerner `productSlug` via admin-UI lagrer
  // vi hvem (admin user id) og når. Brukes både for å vise "Lenket av X
  // den Y" i Reviews-fanen og for å kunne grave i moderatorbeslutninger
  // ved trust-/rating-disputter. Begge er nullable: eldre rader og
  // automatisk satte slugs (Task #1050-backfill) har ingen aktør.
  productLinkReviewedBy: varchar("product_link_reviewed_by"),
  productLinkReviewedAt: timestamp("product_link_reviewed_at"),
  customerEmail: text("customer_email").notNull(),
  customerName: text("customer_name").notNull(),
  rating: integer("rating").notNull(),
  title: text("title").notNull(),
  content: text("content").notNull(),
  gyllenGlod: integer("gyllen_glod"),
  hudkvalitet: integer("hudkvalitet"),
  opplevdVerdi: integer("opplevd_verdi"),
  brukervennlighet: integer("brukervennlighet"),
  villeAnbefalt: integer("ville_anbefalt"),
  reviewToken: varchar("review_token").unique(),
  images: text("images"),
  status: text("status").default("pending"),
  rejectionReason: text("rejection_reason"),
  verifiedPurchase: boolean("verified_purchase").default(false),
  helpfulCount: integer("helpful_count").default(0),
  notHelpfulCount: integer("not_helpful_count").default(0),
  rewardCode: text("reward_code"),
  rewardSent: boolean("reward_sent").default(false),
  rewardSentAt: timestamp("reward_sent_at"),
  interviewInterest: boolean("interview_interest").default(false),
  interviewPhone: text("interview_phone"),
  interviewPreferredTime: text("interview_preferred_time"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  approvedAt: timestamp("approved_at"),
  moderatedBy: varchar("moderated_by"),
});

export const insertProductReviewSchema = createInsertSchema(productReviews).omit({
  id: true,
  createdAt: true,
  approvedAt: true,
  helpfulCount: true,
  notHelpfulCount: true,
  rewardSent: true,
  rewardSentAt: true,
  productLinkReviewed: true,
  productLinkReviewedBy: true,
  productLinkReviewedAt: true,
});

export type InsertProductReview = z.infer<typeof insertProductReviewSchema>;
export type ProductReview = typeof productReviews.$inferSelect;

// Task #1067 — Per-handling audit-tabell for manuell produkt-tilknytning.
// Mens kolonnene `productLinkReviewedBy/At` på `productReviews` viser
// *siste* moderator-handling, gir denne tabellen full historikk
// (forrige/ny slug per kall) slik at trust-/rating-disputter kan
// rekonstrueres. Holdes adskilt fra `auditLogs` for å slippe
// JSON-graving og for å kunne indeksere på review-id direkte.
export const productReviewLinkAudits = pgTable("product_review_link_audits", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  reviewId: varchar("review_id").notNull(),
  actorId: varchar("actor_id").notNull(),
  previousSlug: text("previous_slug"),
  newSlug: text("new_slug"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("product_review_link_audits_review_idx").on(table.reviewId),
  index("product_review_link_audits_actor_idx").on(table.actorId),
  index("product_review_link_audits_created_at_idx").on(table.createdAt),
]);

export type ProductReviewLinkAudit = typeof productReviewLinkAudits.$inferSelect;
export type InsertProductReviewLinkAudit = typeof productReviewLinkAudits.$inferInsert;

export const videoReviews = pgTable("video_reviews", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  firstName: text("first_name").notNull(),
  lastName: text("last_name").notNull(),
  email: text("email").notNull(),
  phone: text("phone").notNull(),
  birthdate: text("birthdate"),
  socialMediaLink: text("social_media_link"),
  videoUrl: text("video_url").notNull(),
  videoPath: text("video_path"),
  thumbnailUrl: text("thumbnail_url"),
  duration: integer("duration"),
  status: text("status").default("pending"),
  rejectionReason: text("rejection_reason"),
  moderatorNotes: text("moderator_notes"),
  giftCardCode: text("gift_card_code"),
  giftCardSent: boolean("gift_card_sent").default(false),
  giftCardSentAt: timestamp("gift_card_sent_at"),
  termsAccepted: boolean("terms_accepted").default(false),
  ageConfirmed: boolean("age_confirmed").default(false),
  interviewInterest: boolean("interview_interest").default(false),
  interviewPhone: text("interview_phone"),
  interviewPreferredTime: text("interview_preferred_time"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  approvedAt: timestamp("approved_at"),
  moderatedBy: varchar("moderated_by"),
  featured: boolean("featured").default(false).notNull(),
  sortOrder: integer("sort_order").default(0).notNull(),
  hiddenFromStorefront: boolean("hidden_from_storefront").default(false).notNull(),
});

export const insertVideoReviewSchema = createInsertSchema(videoReviews).omit({
  id: true,
  createdAt: true,
  approvedAt: true,
  giftCardSent: true,
  giftCardSentAt: true,
  featured: true,
  sortOrder: true,
  hiddenFromStorefront: true,
});

export type InsertVideoReview = z.infer<typeof insertVideoReviewSchema>;
export type VideoReview = typeof videoReviews.$inferSelect;

export const reviewHelpfulVotes = pgTable("review_helpful_votes", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  reviewId: varchar("review_id").references(() => productReviews.id).notNull(),
  visitorId: text("visitor_id").notNull(),
  isHelpful: boolean("is_helpful").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export type ReviewHelpfulVote = typeof reviewHelpfulVotes.$inferSelect;

export const abTests = pgTable("ab_tests", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  page: text("page").notNull(),
  element: text("element").notNull(),
  status: text("status").notNull().default("draft"),
  variants: text("variants").notNull(),
  trafficSplit: integer("traffic_split").default(50),
  winnerVariant: text("winner_variant"),
  startedAt: timestamp("started_at"),
  endedAt: timestamp("ended_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("ab_tests_status_idx").on(table.status),
  index("ab_tests_page_idx").on(table.page),
]);

export const insertAbTestSchema = createInsertSchema(abTests).omit({
  id: true,
  createdAt: true,
  startedAt: true,
  endedAt: true,
  winnerVariant: true,
});

export type InsertAbTest = z.infer<typeof insertAbTestSchema>;
export type AbTest = typeof abTests.$inferSelect;

export const abTestImpressions = pgTable("ab_test_impressions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  testId: varchar("test_id").references(() => abTests.id).notNull(),
  visitorId: text("visitor_id").notNull(),
  variant: text("variant").notNull(),
  converted: boolean("converted").default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("ab_impressions_test_idx").on(table.testId),
  index("ab_impressions_visitor_idx").on(table.visitorId),
]);

export const insertAbTestImpressionSchema = createInsertSchema(abTestImpressions).omit({
  id: true,
  createdAt: true,
  converted: true,
});

export type InsertAbTestImpression = z.infer<typeof insertAbTestImpressionSchema>;
export type AbTestImpression = typeof abTestImpressions.$inferSelect;

export const dashboardSettings = pgTable("dashboard_settings", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  key: text("key").notNull().unique(),
  value: jsonb("value").notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export type DashboardSetting = typeof dashboardSettings.$inferSelect;

export const audienceSegments = pgTable("audience_segments", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  description: text("description"),
  rules: jsonb("rules").notNull(),
  estimatedSize: integer("estimated_size").default(0),
  platforms: text("platforms").array().default(sql`'{}'::text[]`),
  syncFrequency: text("sync_frequency").default("daily"),
  isActive: boolean("is_active").default(true).notNull(),
  segmentType: text("segment_type").default("custom_audience"),
  lookalikePercentage: integer("lookalike_percentage").default(1),
  includeCustomerValue: boolean("include_customer_value").default(false),
  remoteLookalikeAudienceId: text("remote_lookalike_audience_id"),
  lastSyncAt: timestamp("last_sync_at"),
  remoteMetaAudienceId: text("remote_meta_audience_id"),
  remoteGoogleAudienceId: text("remote_google_audience_id"),
  // Task #2000 (S-4) — Per-kanal remote audience-IDer for de nye adapterne.
  remoteKlaviyoListId: text("remote_klaviyo_list_id"),
  remoteTiktokAudienceId: text("remote_tiktok_audience_id"),
  remoteSnapchatSegmentId: text("remote_snapchat_segment_id"),
  remotePinterestAudienceId: text("remote_pinterest_audience_id"),
  // Task #1997 (S-1) — modus styrer recompute-oppførsel:
  //   live         — evaluer ad-hoc, ingen materialisering
  //   cached       — evaluer ad-hoc, men cache `member_count` ved recompute
  //   materialized — recompute fyller `audience_segment_members` + emitter
  //                  entered/exited-events
  //   frozen       — bevar eksisterende medlemmer uendret, ingen recompute
  computationMode: text("computation_mode").notNull().default("live"),
  // 'manual' | 'hourly' | 'daily' | 'realtime'
  refreshSchedule: text("refresh_schedule").notNull().default("manual"),
  lastComputedAt: timestamp("last_computed_at"),
  memberCount: integer("member_count").default(0).notNull(),
  frozenAt: timestamp("frozen_at"),
  // Task #1998 (S-2) — front-scope. NULL = "alle fronter / global".
  // Brukes av builderens front-scope-velger og av listesidens filter-bar.
  frontId: varchar("front_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("audience_segments_active_idx").on(table.isActive),
  index("audience_segments_type_idx").on(table.segmentType),
  index("audience_segments_refresh_idx").on(table.refreshSchedule, table.computationMode),
  index("audience_segments_front_idx").on(table.frontId),
]);

// Task #1998 (S-2) — første versjon av daglig snapshot ble erstattet av
// den utvidede definisjonen lenger nede (Task #1999 + #2000) som har
// `day`/`zScore`/`anomalyFlagged`. Den gamle deklarasjonen er fjernet
// for å unngå dobbel `export`.
//
// Task #1997 (S-1) — materialiserte medlemskap. En rad pr. (segment, kunde)
// som er inne i segmentet akkurat nå. Diff-en mellom forrige og denne
// recompute-en driver `audienceSegmentEvents` (entered/exited).
export const audienceSegmentMembers = pgTable("audience_segment_members", {
  segmentId: varchar("segment_id").notNull().references(() => audienceSegments.id, { onDelete: "cascade" }),
  customerId: varchar("customer_id").notNull(),
  enteredAt: timestamp("entered_at").defaultNow().notNull(),
}, (table) => [
  primaryKey({ columns: [table.segmentId, table.customerId] }),
  index("audience_segment_members_segment_idx").on(table.segmentId),
  index("audience_segment_members_customer_idx").on(table.customerId),
]);

export type AudienceSegmentMember = typeof audienceSegmentMembers.$inferSelect;

// Task #1997 (S-1) — versjons-snapshot av regler. Skrives FØR commit i
// PATCH/POST-routes, slik at en endring lagrer det som var "før" som en
// historikk-rad og det som er "nå" på selve segmentet.
export const audienceSegmentHistory = pgTable("audience_segment_history", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  segmentId: varchar("segment_id").notNull().references(() => audienceSegments.id, { onDelete: "cascade" }),
  rules: jsonb("rules").notNull(),
  name: text("name"),
  description: text("description"),
  computationMode: text("computation_mode"),
  refreshSchedule: text("refresh_schedule"),
  changedBy: varchar("changed_by"),
  changedAt: timestamp("changed_at").defaultNow().notNull(),
  // 'created' | 'rules_changed' | 'meta_changed' | 'mode_changed' | 'frozen' | 'unfrozen'
  changeKind: text("change_kind").notNull().default("rules_changed"),
}, (table) => [
  index("audience_segment_history_segment_idx").on(table.segmentId, table.changedAt),
]);

export type AudienceSegmentHistory = typeof audienceSegmentHistory.$inferSelect;

// Task #1997 (S-1) — entry/exit-events fra recompute-tjenesten.
// Marketing-orchestration plukker opp disse og trigger flows.
// `consumedAt` settes når en flow har plukket opp eventet (S-3+).
export const audienceSegmentEvents = pgTable("audience_segment_events", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  segmentId: varchar("segment_id").notNull().references(() => audienceSegments.id, { onDelete: "cascade" }),
  customerId: varchar("customer_id").notNull(),
  // 'entered' | 'exited'
  kind: text("kind").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  consumedAt: timestamp("consumed_at"),
}, (table) => [
  index("audience_segment_events_segment_kind_idx").on(table.segmentId, table.kind, table.createdAt),
  index("audience_segment_events_unconsumed_idx").on(table.consumedAt, table.createdAt),
]);

export type AudienceSegmentEvent = typeof audienceSegmentEvents.$inferSelect;

export const insertAudienceSegmentSchema = createInsertSchema(audienceSegments).omit({
  id: true,
  estimatedSize: true,
  lastSyncAt: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertAudienceSegment = z.infer<typeof insertAudienceSegmentSchema>;
export type AudienceSegment = typeof audienceSegments.$inferSelect;

export const audienceSyncRuns = pgTable("audience_sync_runs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  segmentId: varchar("segment_id").references(() => audienceSegments.id),
  platform: text("platform").notNull(),
  status: text("status").notNull().default("pending"),
  audienceId: text("audience_id"),
  audienceName: text("audience_name"),
  matchedUsers: integer("matched_users").default(0),
  exportedUsers: integer("exported_users").default(0),
  errorMessage: text("error_message"),
  remoteJobResourceName: text("remote_job_resource_name"),
  startedAt: timestamp("started_at").defaultNow().notNull(),
  completedAt: timestamp("completed_at"),
}, (table) => [
  index("audience_sync_runs_segment_idx").on(table.segmentId),
  index("audience_sync_runs_status_idx").on(table.status),
]);

export type AudienceSyncRun = typeof audienceSyncRuns.$inferSelect;

// Task #1999 (S-3) + Task #2000 (S-4) — daglige snapshots av member_count
// for tidsserie-grafen i segment-detalj-drawer (S-3) OG for z-score-basert
// anomaly-detection (S-4). UNIQUE(segment_id, day) hindrer dobbelt-skriving
// hvis daily-tikk kjøres flere ganger. zScore/anomalyFlagged skrives av
// scheduler/segment-anomaly.ts pr. UTC-dag.
// NB: Renamed fra `audienceSegmentSizeSnapshots` til
// `audienceSegmentDailySizeSnapshots` (table `audience_segment_daily_size_snapshots`)
// fordi navnet kolliderte med S-2-deklarasjonen høyere oppe (capturedAt/
// memberCount) og brakk server-builden (`Multiple exports with the same name`).
export const audienceSegmentDailySizeSnapshots = pgTable("audience_segment_daily_size_snapshots", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  segmentId: varchar("segment_id").notNull().references(() => audienceSegments.id, { onDelete: "cascade" }),
  day: text("day").notNull(),
  memberCount: integer("member_count").notNull().default(0),
  zScore: doublePrecision("z_score"),
  anomalyFlagged: boolean("anomaly_flagged").default(false).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("audience_segment_daily_size_snapshots_seg_day_uniq").on(table.segmentId, table.day),
  index("audience_segment_daily_size_snapshots_seg_idx").on(table.segmentId, table.day),
]);

export type AudienceSegmentDailySizeSnapshot = typeof audienceSegmentDailySizeSnapshots.$inferSelect;

// Task #1999 (S-3) — entry/exit-trigger-config: kobler et segment til en
// flow som skal kjøres når kunder enters/exits. flowKind er enten
// 'marketing' (marketing_flows) eller 'automation' (automation_flows).
export const audienceSegmentTriggers = pgTable("audience_segment_triggers", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  segmentId: varchar("segment_id").notNull().references(() => audienceSegments.id, { onDelete: "cascade" }),
  // 'entered' | 'exited'
  eventType: text("event_type").notNull(),
  // 'marketing' | 'automation'
  flowKind: text("flow_kind").notNull().default("automation"),
  flowId: varchar("flow_id").notNull(),
  isActive: boolean("is_active").notNull().default(true),
  lastConsumedAt: timestamp("last_consumed_at"),
  consumedCount: integer("consumed_count").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("audience_segment_triggers_segment_idx").on(table.segmentId, table.eventType),
]);

export type AudienceSegmentTrigger = typeof audienceSegmentTriggers.$inferSelect;

// Task #1999 (S-3) — audit-logg for CSV-eksporter. Lagrer hvem som
// eksporterte hva og når, slik at vi kan rapportere GDPR-/personvern-
// uttrekk på etterspørsel.
export const dataExportAudit = pgTable("data_export_audit", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  purpose: text("purpose").notNull(),
  segmentId: varchar("segment_id"),
  exportedBy: varchar("exported_by"),
  rowCount: integer("row_count").notNull().default(0),
  format: text("format").notNull().default("csv"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("data_export_audit_purpose_idx").on(table.purpose, table.createdAt),
  index("data_export_audit_segment_idx").on(table.segmentId, table.createdAt),
]);

export type DataExportAudit = typeof dataExportAudit.$inferSelect;

export const audiencePlatformConnections = pgTable("audience_platform_connections", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  platform: text("platform").notNull(),
  accountId: text("account_id"),
  accountName: text("account_name"),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  adAccountId: text("ad_account_id"),
  tokenExpiresAt: timestamp("token_expires_at"),
  status: text("status").notNull().default("disconnected"),
  capabilities: text("capabilities").array().default(sql`'{}'::text[]`),
  lastSyncAt: timestamp("last_sync_at"),
  syncError: text("sync_error"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export type AudiencePlatformConnection = typeof audiencePlatformConnections.$inferSelect;

export const dropoutProfiles = pgTable("dropout_profiles", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  visitorId: text("visitor_id").notNull(),
  sessionId: text("session_id"),
  pagesVisited: text("pages_visited").array().default(sql`'{}'::text[]`),
  pagesMissing: text("pages_missing").array().default(sql`'{}'::text[]`),
  totalTimeMs: integer("total_time_ms").default(0),
  maxScrollDepth: integer("max_scroll_depth").default(0),
  ctaClicks: text("cta_clicks").array().default(sql`'{}'::text[]`),
  exitPage: text("exit_page"),
  exitIntentCount: integer("exit_intent_count").default(0),
  searchTerm: text("search_term"),
  deviceType: text("device_type"),
  contentCategoriesViewed: text("content_categories_viewed").array().default(sql`'{}'::text[]`),
  funnelStageReached: text("funnel_stage_reached"),
  hypothesisCategory: text("hypothesis_category"),
  hypothesisConfidence: real("hypothesis_confidence").default(0),
  hypothesisReasoning: text("hypothesis_reasoning"),
  recommendedTreatment: text("recommended_treatment"),
  treatmentDelivered: text("treatment_delivered"),
  treatmentPlatform: text("treatment_platform"),
  returned: boolean("returned").default(false),
  returnedAt: timestamp("returned_at"),
  returnedVia: text("returned_via"),
  converted: boolean("converted").default(false),
  convertedAt: timestamp("converted_at"),
  convertedOrderId: text("converted_order_id"),
  hypothesisConfirmed: boolean("hypothesis_confirmed"),
  visitorCluster: integer("visitor_cluster"),
  conversionProbability: real("conversion_probability"),
  analyzedAt: timestamp("analyzed_at").defaultNow(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("dropout_profiles_visitor_idx").on(table.visitorId),
  index("dropout_profiles_session_idx").on(table.sessionId),
  index("dropout_profiles_hypothesis_idx").on(table.hypothesisCategory),
  index("dropout_profiles_converted_idx").on(table.converted),
  index("dropout_profiles_cluster_idx").on(table.visitorCluster),
]);

export const insertDropoutProfileSchema = createInsertSchema(dropoutProfiles).omit({
  id: true,
  analyzedAt: true,
  createdAt: true,
});

export type InsertDropoutProfile = z.infer<typeof insertDropoutProfileSchema>;
export type DropoutProfile = typeof dropoutProfiles.$inferSelect;

export const hypothesisPerformance = pgTable("hypothesis_performance", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  hypothesisCategory: text("hypothesis_category").notNull(),
  triggerPattern: jsonb("trigger_pattern"),
  clusterId: integer("cluster_id"),
  totalHypotheses: integer("total_hypotheses").default(0),
  treatmentsDelivered: integer("treatments_delivered").default(0),
  returned: integer("returned").default(0),
  converted: integer("converted").default(0),
  confirmed: integer("confirmed").default(0),
  returnRate: real("return_rate").default(0),
  conversionRate: real("conversion_rate").default(0),
  confirmationRate: real("confirmation_rate").default(0),
  avgTimeToReturnHours: real("avg_time_to_return_hours"),
  bestTreatment: text("best_treatment"),
  bestPlatform: text("best_platform"),
  byDevice: jsonb("by_device"),
  byChannel: jsonb("by_channel"),
  lastComputedAt: timestamp("last_computed_at").defaultNow(),
}, (table) => [
  index("hypothesis_perf_category_idx").on(table.hypothesisCategory),
  index("hypothesis_perf_cluster_idx").on(table.clusterId),
]);

export const insertHypothesisPerformanceSchema = createInsertSchema(hypothesisPerformance).omit({
  id: true,
  lastComputedAt: true,
});
export type InsertHypothesisPerformance = z.infer<typeof insertHypothesisPerformanceSchema>;
export type HypothesisPerformance = typeof hypothesisPerformance.$inferSelect;

export const visitorClusters = pgTable("visitor_clusters", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  clusterId: integer("cluster_id").notNull(),
  clusterName: text("cluster_name").notNull(),
  centroid: jsonb("centroid"),
  size: integer("size").default(0),
  conversionRate: real("conversion_rate").default(0),
  avgConversionProbability: real("avg_conversion_probability").default(0),
  dominantHypothesis: text("dominant_hypothesis"),
  bestTreatment: text("best_treatment"),
  bestPlatform: text("best_platform"),
  description: text("description"),
  computedAt: timestamp("computed_at").defaultNow().notNull(),
}, (table) => [
  index("visitor_clusters_cluster_id_idx").on(table.clusterId),
]);

export const insertVisitorClusterSchema = createInsertSchema(visitorClusters).omit({
  id: true,
  computedAt: true,
});
export type InsertVisitorCluster = z.infer<typeof insertVisitorClusterSchema>;
export type VisitorCluster = typeof visitorClusters.$inferSelect;

export const mlModelVersions = pgTable("ml_model_versions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  modelType: text("model_type").notNull(),
  version: integer("version").notNull(),
  accuracy: real("accuracy"),
  samplesTrained: integer("samples_trained").default(0),
  featureImportance: jsonb("feature_importance"),
  trainedAt: timestamp("trained_at").defaultNow().notNull(),
  active: boolean("active").default(true).notNull(),
}, (table) => [
  index("ml_model_versions_type_idx").on(table.modelType),
  index("ml_model_versions_active_idx").on(table.active),
]);

export const insertMlModelVersionSchema = createInsertSchema(mlModelVersions).omit({
  id: true,
  trainedAt: true,
});
export type InsertMlModelVersion = z.infer<typeof insertMlModelVersionSchema>;
export type MlModelVersion = typeof mlModelVersions.$inferSelect;

export const exitIntentChats = pgTable("exit_intent_chats", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  visitorId: text("visitor_id").notNull(),
  sessionId: text("session_id"),
  messages: jsonb("messages").default(sql`'[]'::jsonb`),
  messagesCount: integer("messages_count").default(0),
  userContext: jsonb("user_context"),
  outcome: text("outcome").default("closed"),
  converted: boolean("converted").default(false),
  convertedOrderId: text("converted_order_id"),
  dropoutCategory: text("dropout_category"),
  openedAt: timestamp("opened_at").defaultNow().notNull(),
  closedAt: timestamp("closed_at"),
}, (table) => [
  index("exit_intent_chats_visitor_idx").on(table.visitorId),
  index("exit_intent_chats_outcome_idx").on(table.outcome),
]);

export const insertExitIntentChatSchema = createInsertSchema(exitIntentChats).omit({
  id: true,
  openedAt: true,
});
export type InsertExitIntentChat = z.infer<typeof insertExitIntentChatSchema>;
export type ExitIntentChat = typeof exitIntentChats.$inferSelect;

export const dashboardGoals = pgTable("dashboard_goals", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  metric: text("metric").notNull(),
  targetValue: real("target_value").notNull(),
  currentValue: real("current_value").default(0),
  period: text("period").notNull().default("monthly"),
  active: boolean("active").default(true),
  deadline: timestamp("deadline"),
  description: text("description"),
  category: text("category").default("custom"),
  aiSuggested: boolean("ai_suggested").default(false),
  aiAnalysis: text("ai_analysis"),
  aiAnalysisDate: timestamp("ai_analysis_date"),
  milestones: jsonb("milestones").$type<Array<{ value: number; label: string; reached: boolean }>>(),
  tactics: jsonb("tactics").$type<Array<{ title: string; description: string; status: string; priority: string }>>(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertDashboardGoalSchema = createInsertSchema(dashboardGoals).omit({
  id: true,
  currentValue: true,
  aiAnalysis: true,
  aiAnalysisDate: true,
  createdAt: true,
});
export type InsertDashboardGoal = z.infer<typeof insertDashboardGoalSchema>;
export type DashboardGoal = typeof dashboardGoals.$inferSelect;

// Task #2980 — `system_events` brukes som catch-all event-logg for
// drifts-/AI-/SEO-jobber. Kjente `type`-verdier i bruk pr. mai 2026:
//   ai_visibility_check, ai_visibility_alert, ai_citation_check,
//   auto_tuning, cannibalization_report, source_health_critical,
//   gsc_sync. Nye types må dokumenteres i
//   docs/architecture/23-telemetry-retention.md før de tas i bruk.
// Vi pålegger ikke CHECK constraint (åpne event-typer fra fremtidige
// integrasjoner), men har composite-indekser for både type- og
// severity-filtrering, slik at admin-dashbordet kan rendre live
// drift-feed uten full-scan.
export const systemEvents = pgTable("system_events", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  type: text("type").notNull(),
  title: text("title").notNull(),
  detail: text("detail"),
  severity: text("severity").default("info"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("system_events_created_at_idx").on(table.createdAt),
  // Task #2980 (DB T-E) — composite for filtrering på (type, tid) og
  // (severity, tid). UI-en grupperer på type og varsler på severity, så
  // begge er hot-patterns.
  index("system_events_type_created_idx").on(table.type, table.createdAt.desc()),
  index("system_events_severity_created_idx").on(table.severity, table.createdAt.desc()),
]);

export const insertSystemEventSchema = createInsertSchema(systemEvents).omit({
  id: true,
  createdAt: true,
});
export type InsertSystemEvent = z.infer<typeof insertSystemEventSchema>;
export type SystemEvent = typeof systemEvents.$inferSelect;

export const aiConversations = pgTable("ai_conversations", {
  id: serial("id").primaryKey(),
  sessionId: text("session_id").notNull(),
  role: text("role").notNull(),
  content: text("content").notNull(),
  toolCalls: jsonb("tool_calls"),
  toolResults: jsonb("tool_results"),
  activeTab: text("active_tab"),
  // Task #1186 — Stempel for AI-stemme-overstyringen som var aktiv da svaret
  // ble produsert. `voiceVersionHash` er en kort, stabil hash slik at
  // før/etter-sammenligningen mot dagens overstyring blir entydig, og
  // `voiceOverride` lagrer selve verdien for å vise hva stemmen besto av.
  voiceVersionHash: text("voice_version_hash"),
  voiceOverride: jsonb("voice_override"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertAiConversationSchema = createInsertSchema(aiConversations).omit({
  createdAt: true,
});
export type InsertAiConversation = z.infer<typeof insertAiConversationSchema>;
export type AiConversation = typeof aiConversations.$inferSelect;

export const aiReminders = pgTable("ai_reminders", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  dueAt: timestamp("due_at").notNull(),
  status: text("status").notNull().default("pending"),
  actionType: text("action_type"),
  actionPayload: jsonb("action_payload"),
  createdBy: text("created_by").notNull().default("ai"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  completedAt: timestamp("completed_at"),
});

export const insertAiReminderSchema = createInsertSchema(aiReminders).omit({
  createdAt: true,
  completedAt: true,
});
export type InsertAiReminder = z.infer<typeof insertAiReminderSchema>;
export type AiReminder = typeof aiReminders.$inferSelect;

export const siteSettings = pgTable("site_settings", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  key: text("key").notNull().unique(),
  value: text("value"),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const insertSiteSettingSchema = createInsertSchema(siteSettings).omit({
  id: true,
  updatedAt: true,
});

export type InsertSiteSetting = z.infer<typeof insertSiteSettingSchema>;
export type SiteSetting = typeof siteSettings.$inferSelect;

// AI-copilot forslag. Status-flyt: pending → executing → executed → reverted
// (eller dismissed/reverting). Reversering kun innen REVERT_WINDOW_MS (24t).
export const aiActionSuggestions = pgTable("ai_action_suggestions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  type: text("type").notNull(),
  contextKey: text("context_key"),
  title: text("title").notNull(),
  context: jsonb("context").notNull().default(sql`'{}'::jsonb`),
  consequenceText: text("consequence_text").notNull(),
  score: integer("score").notNull().default(0),
  status: text("status").notNull().default("pending"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  executedBy: varchar("executed_by"),
  executedAt: timestamp("executed_at"),
  dismissedAt: timestamp("dismissed_at"),
  reversalToken: text("reversal_token"),
  revertedAt: timestamp("reverted_at"),
  revertPayload: jsonb("revert_payload"),
  auditLogId: varchar("audit_log_id"),
}, (table) => [
  index("ai_action_suggestions_status_idx").on(table.status),
  index("ai_action_suggestions_type_idx").on(table.type),
  uniqueIndex("ai_action_suggestions_pending_uq").on(table.type, table.contextKey).where(sql`status = 'pending'`),
]);

export const insertAiActionSuggestionSchema = createInsertSchema(aiActionSuggestions).omit({
  id: true,
  createdAt: true,
  executedAt: true,
  executedBy: true,
  dismissedAt: true,
  reversalToken: true,
  revertedAt: true,
  revertPayload: true,
  auditLogId: true,
});
export type InsertAiActionSuggestion = z.infer<typeof insertAiActionSuggestionSchema>;
export type AiActionSuggestion = typeof aiActionSuggestions.$inferSelect;

export const aiContextSnapshots = pgTable("ai_context_snapshots", {
  id: serial("id").primaryKey(),
  snapshotType: text("snapshot_type").notNull(),
  data: jsonb("data").notNull().default({}),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const auditLogs = pgTable("audit_logs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  adminUser: text("admin_user").notNull(),
  action: text("action").notNull(),
  entityType: text("entity_type").notNull(),
  entityId: text("entity_id"),
  details: jsonb("details"),
  ipAddress: text("ip_address"),
  // Task #2867 — tenant-id lagt til av `ensureTenantRlsPolicies` for
  // RLS-isolasjon. Speilet i Drizzle-schema (#2978) slik at fremtidige
  // db:push ikke dropper composite-indeksen under.
  tenantId: varchar("tenant_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("audit_logs_created_at_idx").on(table.createdAt),
  index("audit_logs_action_idx").on(table.action),
  index("audit_logs_entity_type_idx").on(table.entityType),
  index("audit_logs_admin_user_idx").on(table.adminUser),
  index("audit_logs_tenant_idx").on(table.tenantId),
  // Task #2978 (DB T-C) — Composite (tenant_id, created_at desc) for
  // compliance-lookups som filtrerer på tenant og sorterer på tid.
  index("audit_logs_tenant_created_idx").on(table.tenantId, table.createdAt.desc()),
  // Hot-pattern: WHERE entity_type=X AND entity_id=Y ORDER BY created_at DESC
  // (engine-api, inbox-admin, cross-front-publishing). Single-col-indeksene
  // alene tvinger Bitmap-OR + sort; composite gir indeks-only-traversering.
  index("audit_logs_entity_lookup_idx").on(table.entityType, table.entityId, table.createdAt.desc()),
  // Hot-pattern: WHERE action=X AND entity_type=Y AND created_at >= Z
  // (i18n.ai_translate månedstotal, cross-front auto-repush feed).
  index("audit_logs_action_entity_created_idx").on(table.action, table.entityType, table.createdAt.desc()),
]);

export const insertAuditLogSchema = createInsertSchema(auditLogs).omit({
  id: true,
  createdAt: true,
});
export type InsertAuditLog = z.infer<typeof insertAuditLogSchema>;
export type AuditLog = typeof auditLogs.$inferSelect;

// Task #797 — Strukturert tilgangs-logg for admin-API. Vi logger hver
// avvist tilgang (front_mismatch, manglende lookup-token, ugyldig
// abandoned-cart-binding, superadmin-krav) og sensitive vellykkede
// handlinger (bulk-eksport, webhook-replay) slik at mistenkelig adferd
// blir synlig i ettertid. Holdes adskilt fra `auditLogs` (som
// hovedsakelig dokumenterer admin-endringer) for å gjøre det lett å
// filtrere kun på tilgangs-hendelser.
export const adminAuditLog = pgTable("admin_audit_log", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: text("user_id"),
  role: text("role"),
  frontId: text("front_id"),
  ipAddress: text("ip_address"),
  method: text("method"),
  endpoint: text("endpoint").notNull(),
  resourceType: text("resource_type"),
  resourceId: text("resource_id"),
  outcome: text("outcome").notNull(),
  reason: text("reason").notNull(),
  details: jsonb("details"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("admin_audit_log_created_at_idx").on(table.createdAt),
  index("admin_audit_log_outcome_idx").on(table.outcome),
  index("admin_audit_log_reason_idx").on(table.reason),
  index("admin_audit_log_user_idx").on(table.userId),
]);

export type AdminAuditLogRow = typeof adminAuditLog.$inferSelect;

// Task #1113 — Daglig aggregert teller for innkommende `/api/*`-requests.
// Brukt av `/api/admin/platform-usage` til "API-kall"-måleren slik at vi
// teller ekte trafikk (storefront, integrasjoner, webhooks) i stedet for
// kun admin-handlinger fra `audit_logs`. `date` er UTC-dato på formatet
// `YYYY-MM-DD` og fungerer som primærnøkkel — middlewaren batcher inn
// deltaer og UPSERT-er én rad per dag for å holde skrivebelastningen lav.
export const apiRequestCounts = pgTable("api_request_counts", {
  date: text("date").primaryKey(),
  count: integer("count").notNull().default(0),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export type ApiRequestCount = typeof apiRequestCounts.$inferSelect;

export const aiCitationChecks = pgTable("ai_citation_checks", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  keyword: text("keyword").notNull(),
  platform: text("platform").notNull(),
  cited: boolean("cited").default(false).notNull(),
  citationSnippet: text("citation_snippet"),
  competitorsCited: jsonb("competitors_cited"),
  shareOfVoice: integer("share_of_voice").default(0),
  position: integer("position"),
  responseType: text("response_type"),
  modelName: text("model_name"),
  responseText: text("response_text"),
  serpPosition: integer("serp_position"),
  checkedAt: timestamp("checked_at").defaultNow().notNull(),
}, (table) => [
  index("ai_citation_keyword_idx").on(table.keyword),
  index("ai_citation_checked_idx").on(table.checkedAt),
  index("ai_citation_model_idx").on(table.modelName),
]);

export const insertAiCitationCheckSchema = createInsertSchema(aiCitationChecks).omit({
  id: true,
  checkedAt: true,
});
export type InsertAiCitationCheck = z.infer<typeof insertAiCitationCheckSchema>;
export type AiCitationCheck = typeof aiCitationChecks.$inferSelect;

export const aiVisibilitySnapshots = pgTable("ai_visibility_snapshots", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  score: integer("score").notNull(),
  citationRate: integer("citation_rate").default(0),
  avgPosition: real("avg_position"),
  avgShareOfVoice: integer("avg_share_of_voice").default(0),
  keywordsChecked: integer("keywords_checked").default(0),
  keywordsCited: integer("keywords_cited").default(0),
  modelsUsed: integer("models_used").default(0),
  serpAvgPosition: real("serp_avg_position"),
  visibilityGap: real("visibility_gap"),
  competitorData: jsonb("competitor_data"),
  imageSearchData: jsonb("image_search_data"),
  serpFeaturesData: jsonb("serp_features_data"),
  aiSummary: text("ai_summary"),
  weekNumber: integer("week_number"),
  periodStart: timestamp("period_start").notNull(),
  periodEnd: timestamp("period_end").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("ai_visibility_snapshots_created_idx").on(table.createdAt),
  index("ai_visibility_snapshots_week_idx").on(table.weekNumber),
]);

export const insertAiVisibilitySnapshotSchema = createInsertSchema(aiVisibilitySnapshots).omit({
  id: true,
  createdAt: true,
});
export type InsertAiVisibilitySnapshot = z.infer<typeof insertAiVisibilitySnapshotSchema>;
export type AiVisibilitySnapshot = typeof aiVisibilitySnapshots.$inferSelect;

export const brandMentions = pgTable("brand_mentions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  url: text("url").notNull(),
  pageTitle: text("page_title"),
  snippet: text("snippet"),
  searchQuery: text("search_query"),
  brandVariant: text("brand_variant"),
  sentiment: text("sentiment").default("neutral"),
  domain: text("domain"),
  isOwnSite: boolean("is_own_site").default(false),
  checkedAt: timestamp("checked_at").defaultNow().notNull(),
}, (table) => [
  index("brand_mentions_checked_idx").on(table.checkedAt),
  index("brand_mentions_sentiment_idx").on(table.sentiment),
  index("brand_mentions_domain_idx").on(table.domain),
]);

export const insertBrandMentionSchema = createInsertSchema(brandMentions).omit({
  id: true,
  checkedAt: true,
});
export type InsertBrandMention = z.infer<typeof insertBrandMentionSchema>;
export type BrandMention = typeof brandMentions.$inferSelect;

export const orbMemory = pgTable("orb_memory", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  key: text("key").notNull().unique(),
  value: text("value").notNull(),
  category: text("category").notNull().default("general"),
  confidence: real("confidence").default(1.0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("orb_memory_category_idx").on(table.category),
]);

export const insertOrbMemorySchema = createInsertSchema(orbMemory).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertOrbMemory = z.infer<typeof insertOrbMemorySchema>;
export type OrbMemory = typeof orbMemory.$inferSelect;

export const orbConversations = pgTable("orb_conversations", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  sessionId: text("session_id").notNull(),
  role: text("role").notNull(),
  content: text("content").notNull(),
  toolCalls: jsonb("tool_calls"),
  metadata: jsonb("metadata"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("orb_conversations_session_idx").on(table.sessionId),
  index("orb_conversations_created_idx").on(table.createdAt),
]);

export const insertOrbConversationSchema = createInsertSchema(orbConversations).omit({
  id: true,
  createdAt: true,
});
export type InsertOrbConversation = z.infer<typeof insertOrbConversationSchema>;
export type OrbConversation = typeof orbConversations.$inferSelect;

export const orbNotifications = pgTable("orb_notifications", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  type: text("type").notNull(),
  title: text("title").notNull(),
  message: text("message").notNull(),
  severity: text("severity").notNull().default("info"),
  read: boolean("read").notNull().default(false),
  metadata: jsonb("metadata"),
  // Task #666 — Manuell ack med tidspunkt. Brukes av cooldown-logikken
  // i `isInCooldown` (scheduler/novelty-quality-alerts.ts) og av
  // `acknowledgeOrbNotification` for å markere når en admin har
  // håndtert et varsel manuelt. Migreres inn av `ensureOrbTables`.
  acknowledgedAt: timestamp("acknowledged_at"),
  // Task #983 — opprinnelig text-versjon av acknowledged_by er erstattet
  // av varchar-versjonen lenger ned i samme tabell-definisjon (Task #1607).
  // Definisjonen her er fjernet for å unngå "duplicate property"-feil ved
  // tsc strict-build.
  // Task #1538 — Per-bruker varsel-routing. NULL = bredspekteret varsel
  // (synlig for alle admins, bevarer eksisterende oppførsel for f.eks.
  // `block_customer_log`). Satt til en konkret bruker (typisk siste
  // editor av kilden) for varsler som bare angår én redaktør, slik at
  // andre admins ikke ser private «re-push hoppet over»-varsler.
  recipientUserId: varchar("recipient_user_id"),
  // Task #1607 — Sporer hvilken admin som faktisk kvitterte ut varselet
  // (manuell ack via Article Hub eller automatisk ack når noen åpner
  // hub-en/skrur på auto-sync). NULL = ikke ack'et enda, eller ack'et
  // av et internt/ikke-bruker-bundet kall. Brukes for revisjon slik at
  // superadmin ser hvem som leste varselet. Migreres inn av
  // `ensureOrbTables`.
  acknowledgedBy: varchar("acknowledged_by"),
  // Task #3064 — Drift-innboks. `category` grupperer varsler ("system",
  // "drift", "sikkerhet", "betaling", "kundeservice"…). `tenantId` lar
  // superadmin filtrere på tenant; NULL = plattform-globalt. `dedupKey`
  // brukes for cooldown/idempotent insert ("kind:entity"). `sourceUrl`
  // er CTA-en admin trykker for å gå til kilden. `snoozedUntil` skjuler
  // varselet inntil tidspunktet. `resolvedAt/By` skiller "lest" fra
  // "håndtert".
  category: text("category"),
  tenantId: varchar("tenant_id"),
  dedupKey: text("dedup_key"),
  sourceUrl: text("source_url"),
  snoozedUntil: timestamp("snoozed_until"),
  resolvedAt: timestamp("resolved_at"),
  resolvedBy: varchar("resolved_by"),
  // Task #3088 — Intelligent gruppering ved varsel-stormer. Når flere
  // dispatch()-kall med samme dedup_key ankommer innenfor et bundle-vindu
  // (default 5 min) oppdateres denne telleren i stedet for å opprette nye
  // rader. Push sendes kun ved bestemte terskel-verdier (2, 5, 10, 25…).
  groupCount: integer("group_count").notNull().default(1),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("orb_notifications_read_idx").on(table.read),
  index("orb_notifications_created_idx").on(table.createdAt),
  index("orb_notifications_recipient_idx").on(table.recipientUserId),
  index("orb_notifications_category_idx").on(table.category),
  index("orb_notifications_tenant_idx").on(table.tenantId),
  index("orb_notifications_dedup_idx").on(table.dedupKey),
]);

// Task #3064 — Drift-innboks: kategorier som brukes i UI-filter og i
// `user_notification_preferences`. "system" = plattform-drift (default).
export const NOTIFICATION_CATEGORIES = [
  "system",
  "drift",
  "sikkerhet",
  "betaling",
  "kundeservice",
  "innhold",
  "marked",
] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

export const NOTIFICATION_CHANNELS = ["inbox", "email", "push"] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

// Task #3064 — Per-bruker preferanser pr. (kategori × kanal). `inbox` er
// alltid på (drift-innboksen i admin), men admin kan slå av e-post/push
// pr. kategori. `quietHoursStart/End` (24t-format "HH:MM") demper push i
// definert vindu; `quietOverrideCritical=true` lar severity=critical
// likevel pinge gjennom.
export const userNotificationPreferences = pgTable("user_notification_preferences", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull(),
  tenantId: varchar("tenant_id"),
  category: text("category").notNull(),
  channel: text("channel").notNull(),
  enabled: boolean("enabled").notNull().default(true),
  quietHoursStart: text("quiet_hours_start"),
  quietHoursEnd: text("quiet_hours_end"),
  quietOverrideCritical: boolean("quiet_override_critical").notNull().default(true),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("user_notif_prefs_uniq").on(
    table.userId,
    table.tenantId,
    table.category,
    table.channel,
  ),
  index("user_notif_prefs_user_idx").on(table.userId),
]);

export const insertUserNotificationPreferenceSchema = createInsertSchema(userNotificationPreferences).omit({
  id: true,
  updatedAt: true,
});
export type InsertUserNotificationPreference = z.infer<typeof insertUserNotificationPreferenceSchema>;
export type UserNotificationPreference = typeof userNotificationPreferences.$inferSelect;

export const insertOrbNotificationSchema = createInsertSchema(orbNotifications).omit({
  id: true,
  createdAt: true,
});
export type InsertOrbNotification = z.infer<typeof insertOrbNotificationSchema>;
export type OrbNotification = typeof orbNotifications.$inferSelect;

export const PORTAL_MODULES = ["kampanjer", "artikler", "salg", "svindel", "varsler"] as const;
export type PortalModule = typeof PORTAL_MODULES[number];

export const portalUsers = pgTable("portal_users", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  name: text("name").notNull(),
  active: boolean("active").notNull().default(true),
  // Task #706 — abonnerer på daglig 06:00 Oslo natt-rapport per front.
  // Brukeren får kun seksjoner for moduler de har tilgang til.
  nightReportSubscribed: boolean("night_report_subscribed").notNull().default(false),
  lastLoginAt: timestamp("last_login_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertPortalUserSchema = createInsertSchema(portalUsers).omit({
  id: true,
  lastLoginAt: true,
  createdAt: true,
});
export type InsertPortalUser = z.infer<typeof insertPortalUserSchema>;
export type PortalUser = typeof portalUsers.$inferSelect;

export const portalUserModules = pgTable("portal_user_modules", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => portalUsers.id, { onDelete: "cascade" }),
  module: text("module").notNull(),
  campaignId: varchar("campaign_id").references(() => adCampaigns.id),
}, (table) => [
  index("portal_user_modules_user_idx").on(table.userId),
]);

export const insertPortalUserModuleSchema = createInsertSchema(portalUserModules).omit({
  id: true,
});
export type InsertPortalUserModule = z.infer<typeof insertPortalUserModuleSchema>;
export type PortalUserModule = typeof portalUserModules.$inferSelect;

export const portalAlerts = pgTable("portal_alerts", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => portalUsers.id, { onDelete: "cascade" }),
  campaignId: varchar("campaign_id").references(() => adCampaigns.id),
  kpiType: text("kpi_type").notNull(),
  operator: text("operator").notNull(),
  threshold: real("threshold").notNull(),
  alertLevel: text("alert_level").notNull().default("info"),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("portal_alerts_user_idx").on(table.userId),
]);

export const insertPortalAlertSchema = createInsertSchema(portalAlerts).omit({
  id: true,
  createdAt: true,
});
export type InsertPortalAlert = z.infer<typeof insertPortalAlertSchema>;
export type PortalAlert = typeof portalAlerts.$inferSelect;

export const alertEvents = pgTable("alert_events", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  alertId: varchar("alert_id").notNull().references(() => portalAlerts.id, { onDelete: "cascade" }),
  userId: varchar("user_id").notNull().references(() => portalUsers.id, { onDelete: "cascade" }),
  campaignId: varchar("campaign_id"),
  kpiType: text("kpi_type").notNull(),
  actualValue: real("actual_value").notNull(),
  threshold: real("threshold").notNull(),
  operator: text("operator").notNull(),
  alertLevel: text("alert_level").notNull(),
  read: boolean("read").notNull().default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("alert_events_user_idx").on(table.userId),
  index("alert_events_read_idx").on(table.read),
  index("alert_events_created_idx").on(table.createdAt),
]);

export const insertAlertEventSchema = createInsertSchema(alertEvents).omit({
  id: true,
  createdAt: true,
});
export type InsertAlertEvent = z.infer<typeof insertAlertEventSchema>;
export type AlertEvent = typeof alertEvents.$inferSelect;

export const partners = pgTable("partners", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  utmSources: text("utm_sources").array().default(sql`'{}'::text[]`).notNull(),
  campaignIds: text("campaign_ids").array().default(sql`'{}'::text[]`),
  campaignAccess: jsonb("campaign_access").default(sql`'[]'::jsonb`),
  isActive: boolean("is_active").notNull().default(true),
  // Task #711 — Hvilken front partneren "tilhører". Brukes av portalen til å
  // oppdage at en partner har logget inn på feil tenant-subdomene (f.eks.
  // partner for vita-pura kommer til royal-tan-portalen) og vise en
  // blokkerende veiviser i stedet for en tom kampanjeliste. Nullable så
  // eksisterende partnere uten tilhørighet ikke blokkeres før admin har
  // satt verdien.
  frontId: varchar("front_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("partners_email_idx").on(table.email),
  index("partners_active_idx").on(table.isActive),
  index("partners_front_idx").on(table.frontId),
]);

export const insertPartnerSchema = createInsertSchema(partners).omit({
  id: true,
  createdAt: true,
});
export type InsertPartner = z.infer<typeof insertPartnerSchema>;
export type Partner = typeof partners.$inferSelect;

export const adminNotifications = pgTable("admin_notifications", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  type: text("type").notNull(),
  title: text("title").notNull(),
  message: text("message").notNull(),
  link: text("link"),
  isRead: boolean("is_read").default(false).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("admin_notif_read_idx").on(table.isRead),
  index("admin_notif_created_idx").on(table.createdAt),
  index("admin_notif_type_idx").on(table.type),
]);

export const insertAdminNotificationSchema = createInsertSchema(adminNotifications).omit({
  id: true,
  createdAt: true,
});
export type InsertAdminNotification = z.infer<typeof insertAdminNotificationSchema>;
export type AdminNotification = typeof adminNotifications.$inferSelect;

export const ga4DailyCache = pgTable("ga4_daily_cache", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  propertyId: text("property_id").notNull(),
  date: timestamp("date").notNull(),
  sessions: integer("sessions").default(0),
  activeUsers: integer("active_users").default(0),
  pageViews: integer("page_views").default(0),
  bounceRate: real("bounce_rate").default(0),
  avgSessionDuration: real("avg_session_duration").default(0),
  screenPageViewsPerSession: real("screen_page_views_per_session").default(0),
  newUsers: integer("new_users").default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("ga4_cache_property_date_idx").on(table.propertyId, table.date),
]);

export const insertGa4DailyCacheSchema = createInsertSchema(ga4DailyCache).omit({
  id: true,
  createdAt: true,
});
export type InsertGa4DailyCache = z.infer<typeof insertGa4DailyCacheSchema>;
export type Ga4DailyCache = typeof ga4DailyCache.$inferSelect;

export const reports = pgTable("reports", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  title: text("title").notNull(),
  prompt: text("prompt").notNull(),
  blocks: jsonb("blocks").default(sql`'[]'::jsonb`),
  status: text("status").notNull().default("generating"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("reports_status_idx").on(table.status),
  index("reports_created_at_idx").on(table.createdAt),
]);

export const insertReportSchema = createInsertSchema(reports).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertReport = z.infer<typeof insertReportSchema>;
export type Report = typeof reports.$inferSelect;

// Task #395 — utvidet status-enum med 'queued' og 'bouncing' (i tillegg til
// 'sent' og 'failed') så driftsansvarlige kan se utboks-køen, ikke bare
// arkivet. `nextRetryAt` styrer bakoff for retry-scheduler. `retryCount`
// teller manuelle/automatiske gjensendinger.
export const communicationLogs = pgTable("communication_logs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  channel: text("channel").notNull(),
  type: text("type").notNull(),
  recipientAddress: text("recipient_address").notNull(),
  recipientName: text("recipient_name"),
  senderAddress: text("sender_address"),
  subject: text("subject"),
  htmlContent: text("html_content"),
  textContent: text("text_content"),
  // 'queued' | 'sent' | 'failed' | 'bouncing'
  status: text("status").notNull().default("sent"),
  errorMessage: text("error_message"),
  relatedEntityType: text("related_entity_type"),
  relatedEntityId: text("related_entity_id"),
  metadata: jsonb("metadata"),
  // Task #395 — retry-state for utboks
  retryCount: integer("retry_count").notNull().default(0),
  nextRetryAt: timestamp("next_retry_at"),
  sentAt: timestamp("sent_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("communication_logs_channel_idx").on(table.channel),
  index("communication_logs_type_idx").on(table.type),
  index("communication_logs_status_idx").on(table.status),
  index("communication_logs_created_at_idx").on(table.createdAt),
  index("communication_logs_recipient_idx").on(table.recipientAddress),
  // Task #395 — komposit-indeks som driver utboks-tabellen i Markedsføring →
  // Utboks. Filtrerer effektivt på (channel, status) og sorterer på createdAt.
  index("communication_logs_outbox_idx").on(table.channel, table.status, table.createdAt),
]);

export const insertCommunicationLogSchema = createInsertSchema(communicationLogs).omit({
  id: true,
  createdAt: true,
});
export type InsertCommunicationLog = z.infer<typeof insertCommunicationLogSchema>;
export type CommunicationLog = typeof communicationLogs.$inferSelect;

export const emailTemplates = pgTable("email_templates", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  type: text("type").notNull().unique(),
  name: text("name").notNull(),
  subject: text("subject").notNull(),
  htmlContent: text("html_content").notNull(),
  designJson: jsonb("design_json"),
  variables: text("variables").array().default(sql`'{}'::text[]`),
  isActive: boolean("is_active").default(true),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("email_templates_type_idx").on(table.type),
]);

export const insertEmailTemplateSchema = createInsertSchema(emailTemplates).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertEmailTemplate = z.infer<typeof insertEmailTemplateSchema>;
export type EmailTemplate = typeof emailTemplates.$inferSelect;

// Task #633 — admin-overstyrte SMS-maler. Speiler `email_templates`-strukturen,
// men SMS har bare `body` (ingen subject, ingen html, ingen designJson). Når
// en rad finnes for `type`, skal `getResolvedSmsTemplate` returnere den i
// stedet for hard-koda defaults i `server/sms-templates-defaults.ts`.
export const smsTemplates = pgTable("sms_templates", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  type: text("type").notNull().unique(),
  name: text("name").notNull(),
  body: text("body").notNull(),
  variables: text("variables").array().default(sql`'{}'::text[]`),
  isActive: boolean("is_active").default(true),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("sms_templates_type_idx").on(table.type),
]);

export const insertSmsTemplateSchema = createInsertSchema(smsTemplates).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertSmsTemplate = z.infer<typeof insertSmsTemplateSchema>;
export type SmsTemplate = typeof smsTemplates.$inferSelect;

// =====================================================================
// user_invites — utestående bruker-invitasjoner. Token sendes per e-post,
// utløper etter 7 dager. Når mottaker setter passord på `/accept-invite/:token`
// opprettes en `users`-rad med ønsket rolle og invitasjonen markeres akseptert.
// =====================================================================
export const userInvites = pgTable("user_invites", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  email: text("email").notNull(),
  role: text("role").notNull().default("viewer"),
  displayName: text("display_name"),
  token: text("token").notNull().unique(),
  invitedByUserId: varchar("invited_by_user_id"),
  invitedByEmail: text("invited_by_email"),
  expiresAt: timestamp("expires_at").notNull(),
  acceptedAt: timestamp("accepted_at"),
  acceptedByUserId: varchar("accepted_by_user_id"),
  revokedAt: timestamp("revoked_at"),
  emailSentAt: timestamp("email_sent_at"),
  // Task #480 — per-front rolle-tildelinger som påføres ved aksept.
  // Format: [{ frontId: string, role: "owner"|"editor"|"viewer"|"custom", customLabel?: string }]
  frontRoles: jsonb("front_roles"),
  // Task #2944 — Forhåndsutfylt stilling og team. Superadmin kan sette disse
  // allerede ved invitasjon slik at `users.title`/`users.team` blir prefilled
  // når mottakeren aksepterer. Begge er valgfrie; tomme felter beholder
  // dagens flyt (brukeren kan selv fylle inn i `/innstillinger` senere).
  title: text("title"),
  team: text("team"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("user_invites_email_idx").on(table.email),
  index("user_invites_token_idx").on(table.token),
  index("user_invites_status_idx").on(table.acceptedAt, table.revokedAt, table.expiresAt),
]);

export const insertUserInviteSchema = createInsertSchema(userInvites).omit({
  id: true,
  createdAt: true,
  acceptedAt: true,
  acceptedByUserId: true,
  revokedAt: true,
  emailSentAt: true,
});
export type InsertUserInvite = z.infer<typeof insertUserInviteSchema>;
export type UserInvite = typeof userInvites.$inferSelect;

// =====================================================================
// discount_codes — rabatt-koder for ordre-checkout. Hver kode har type
// (percentage / fixed_amount / free_shipping), verdi og enkle bruksregler.
// Brukstellere oppdateres når kode innløses.
// =====================================================================
// Task #1963 — Skjemaet er flyttet til `shared/schema/discounts.ts`.
// `shared/schema.ts`-barreled re-eksporterer derfra. Ingen interne
// kallsteder importerer fra `@shared/schema/system` direkte.

export const sessionStore = pgTable("session", {
  sid: varchar("sid").primaryKey(),
  sess: json("sess").notNull(),
  expire: timestamp("expire", { precision: 6 }).notNull(),
}, (table) => [
  index("IDX_session_expire").on(table.expire),
]);

export type SessionStoreRecord = typeof sessionStore.$inferSelect;

export const googleIndexingLog = pgTable("google_indexing_log", {
  id: serial("id").primaryKey(),
  url: text("url").notNull(),
  type: text("type").notNull(),
  success: boolean("success").notNull(),
  statusCode: integer("status_code"),
  error: text("error"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("gidx_log_created_idx").on(table.createdAt.desc()),
]);

export const insertGoogleIndexingLogSchema = createInsertSchema(googleIndexingLog).omit({
  id: true,
  createdAt: true,
});
export type InsertGoogleIndexingLog = z.infer<typeof insertGoogleIndexingLogSchema>;
export type GoogleIndexingLog = typeof googleIndexingLog.$inferSelect;

export const jobQueue = pgTable("job_queue", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  type: text("type").notNull(),
  status: text("status").notNull().default("pending"),
  payload: jsonb("payload"),
  result: jsonb("result"),
  error: text("error"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("job_queue_status_idx").on(table.status),
  index("job_queue_type_idx").on(table.type),
]);

export const insertJobQueueSchema = createInsertSchema(jobQueue).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertJobQueue = z.infer<typeof insertJobQueueSchema>;
export type JobQueue = typeof jobQueue.$inferSelect;

// =====================================================================
// Task #448 — Marketing-engagement-data inn (Resend/Twilio/GSC/GA4/Meta CAPI).
// =====================================================================

// email_events — én rad per Resend-event (delivered/opened/clicked/bounced/
// complained/delivery_delayed). Lenker tilbake til email_outbox via messageId
// så Utboks kan vise åpne-/klikk-rate per kind/template.
export const emailEvents = pgTable("email_events", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  outboxId: varchar("outbox_id"),
  messageId: text("message_id").notNull(),
  // Speilet fra email_outbox.kind så aggregering per flow/template går uten join.
  kind: text("kind"),
  // 'sent' | 'delivered' | 'opened' | 'clicked' | 'bounced' | 'complained' | 'delivery_delayed'
  eventType: text("event_type").notNull(),
  occurredAt: timestamp("occurred_at").notNull(),
  // For email.clicked — hvilken lenke ble klikket.
  url: text("url"),
  userAgent: text("user_agent"),
  ipAddress: text("ip_address"),
  rawPayload: jsonb("raw_payload"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("email_events_message_idx").on(table.messageId),
  index("email_events_outbox_idx").on(table.outboxId),
  index("email_events_kind_event_idx").on(table.kind, table.eventType),
  index("email_events_occurred_idx").on(table.occurredAt),
  // Resend kan resende samme event ved retry — dedup på (messageId, event, ts).
  uniqueIndex("email_events_dedup_uq").on(table.messageId, table.eventType, table.occurredAt),
]);

export const insertEmailEventSchema = createInsertSchema(emailEvents).omit({
  id: true,
  createdAt: true,
});
export type InsertEmailEvent = z.infer<typeof insertEmailEventSchema>;
export type EmailEvent = typeof emailEvents.$inferSelect;

// sms_log — én rad per Twilio-MessageSid med DLR-status. Skrives ved
// utsending med dlrStatus='queued', oppdateres av StatusCallback med
// delivered/failed-info. communicationLogs holder fortsatt fritt-format-
// loggen, men sms_log er den autoritative DLR-kilden for SMS-flows-rapporten.
export const smsLog = pgTable("sms_log", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  providerSid: text("provider_sid").notNull().unique(),
  fromNumber: text("from_number"),
  toNumber: text("to_number").notNull(),
  // Speilet fra communicationLogs.type — driver per-flow-aggregering.
  type: text("type"),
  body: text("body"),
  // 'queued' | 'sending' | 'sent' | 'delivered' | 'undelivered' | 'failed'
  dlrStatus: text("dlr_status").notNull().default("queued"),
  errorCode: text("error_code"),
  failedReason: text("failed_reason"),
  segmentCount: integer("segment_count"),
  priceAmount: real("price_amount"),
  priceCurrency: text("price_currency"),
  sentAt: timestamp("sent_at"),
  deliveredAt: timestamp("delivered_at"),
  failedAt: timestamp("failed_at"),
  relatedEntityType: text("related_entity_type"),
  relatedEntityId: text("related_entity_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("sms_log_to_idx").on(table.toNumber),
  index("sms_log_from_idx").on(table.fromNumber),
  index("sms_log_status_idx").on(table.dlrStatus),
  index("sms_log_created_idx").on(table.createdAt),
  index("sms_log_type_idx").on(table.type),
]);

export const insertSmsLogSchema = createInsertSchema(smsLog).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertSmsLog = z.infer<typeof insertSmsLogSchema>;
export type SmsLog = typeof smsLog.$inferSelect;

// sms_outbox — Task #629. Speiler email_outbox sin idempotens-modell for
// SMS-utsendinger som er bundet til en ordre (f.eks. shipping_label_ready_sms
// og return_label_ready_sms). Dispatcheren reserverer en rad med UNIQUE
// (related_order_id, kind) før Twilio-kallet, slik at en re-POST av samme
// shipping-label-endepunkt ikke fører til duplikat-SMS. providerSid og status
// oppdateres etter Twilio-svar; sms_log er fortsatt autoritativ DLR-kilde.
export const smsOutbox = pgTable("sms_outbox", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  frontId: varchar("front_id"),
  toNumber: text("to_number").notNull(),
  fromNumber: text("from_number"),
  body: text("body").notNull(),
  // 'queued' | 'sending' | 'sent' | 'failed' | 'skipped'
  status: text("status").notNull().default("queued"),
  // Mal-/flowtype, f.eks. 'shipping_label_ready_sms'.
  kind: text("kind").notNull(),
  // Idempotens-nøkler.
  relatedOrderId: varchar("related_order_id"),
  relatedCustomerId: varchar("related_customer_id"),
  // Twilio MessageSid når sendt.
  providerSid: text("provider_sid"),
  segmentCount: integer("segment_count"),
  attemptCount: integer("attempt_count").notNull().default(0),
  lastError: text("last_error"),
  metadata: jsonb("metadata").default(sql`'{}'::jsonb`),
  sentAt: timestamp("sent_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("sms_outbox_status_idx").on(table.status),
  index("sms_outbox_to_idx").on(table.toNumber),
  index("sms_outbox_related_order_idx").on(table.relatedOrderId),
  index("sms_outbox_provider_sid_idx").on(table.providerSid),
  // Idempotens — én ordre + ett kind = maks én rad. Brukes av
  // sms-dispatcher for å hindre dupliserte SMS-utsendinger.
  uniqueIndex("sms_outbox_order_kind_uq")
    .on(table.relatedOrderId, table.kind)
    .where(sql`${table.relatedOrderId} IS NOT NULL`),
]);

export const insertSmsOutboxSchema = createInsertSchema(smsOutbox).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  attemptCount: true,
  sentAt: true,
});
export type InsertSmsOutbox = z.infer<typeof insertSmsOutboxSchema>;
export type SmsOutbox = typeof smsOutbox.$inferSelect;

// sms_suppressions — Task #634. Single source of truth for "this MSISDN is
// opted out of SMS". Keyed by E.164-formatert telefonnummer. Når Twilio
// rapporterer at kunden har svart STOP (ErrorCode 21610 på neste send, eller
// MessageStatus 'failed'/'undelivered' med samme kode) legger DLR-handleren
// til en rad her. Dispatcheren konsulterer tabellen før Twilio-kall og
// hopper over (skipped, reason=recipient_opted_out) hvis nummeret er listet.
//
// Vi bruker phone som primærnøkkel slik at gjentatte STOP-events blir en
// no-op (idempotent). reason holder en menneskelesbar beskrivelse av hvor
// suppressionen kom fra (f.eks. 'twilio_stop_21610', 'manual').
export const smsSuppressions = pgTable("sms_suppressions", {
  phone: text("phone").primaryKey(),
  reason: text("reason").notNull(),
  source: text("source").notNull().default("twilio_dlr"),
  providerSid: text("provider_sid"),
  metadata: jsonb("metadata").default(sql`'{}'::jsonb`),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("sms_suppressions_created_idx").on(table.createdAt),
]);

export const insertSmsSuppressionSchema = createInsertSchema(smsSuppressions).omit({
  createdAt: true,
  updatedAt: true,
});
export type InsertSmsSuppression = z.infer<typeof insertSmsSuppressionSchema>;
export type SmsSuppression = typeof smsSuppressions.$inferSelect;

// gsc_metrics — daglig GSC-pull per side (+ valgfri query). Når pageUrl
// matcher en publisert artikkel sin URL, fylles articleId så SEO-radar
// kan vise CTR/posisjon per artikkel uten å hente live fra Google.
export const gscMetrics = pgTable("gsc_metrics", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  date: timestamp("date").notNull(),
  articleId: varchar("article_id"),
  pageUrl: text("page_url").notNull(),
  query: text("query"),
  clicks: integer("clicks").notNull().default(0),
  impressions: integer("impressions").notNull().default(0),
  ctr: real("ctr").notNull().default(0),
  position: real("position").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("gsc_metrics_date_idx").on(table.date),
  index("gsc_metrics_article_idx").on(table.articleId),
  index("gsc_metrics_page_idx").on(table.pageUrl),
  uniqueIndex("gsc_metrics_dedup_uq").on(table.date, table.pageUrl, table.query),
]);

export const insertGscMetricSchema = createInsertSchema(gscMetrics).omit({
  id: true,
  createdAt: true,
});
export type InsertGscMetric = z.infer<typeof insertGscMetricSchema>;
export type GscMetric = typeof gscMetrics.$inferSelect;

// ga4_metrics — daglig GA4-pull per dimensjon (channel|page|source|device).
// Brukes av Rapport-bygger for å sammenligne kanaler/sider over tid uten
// å spørre GA4 live for hver rapport. Total-tall fra ga4_daily_cache er
// rask oppslag på dashbord; ga4_metrics gir bredere drilldown.
export const ga4Metrics = pgTable("ga4_metrics", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  propertyId: text("property_id").notNull(),
  date: timestamp("date").notNull(),
  // 'channel' | 'page' | 'source' | 'device' | 'country'
  dimension: text("dimension").notNull(),
  dimensionValue: text("dimension_value").notNull(),
  sessions: integer("sessions").notNull().default(0),
  users: integer("users").notNull().default(0),
  pageViews: integer("page_views").notNull().default(0),
  conversions: integer("conversions").notNull().default(0),
  revenue: real("revenue").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("ga4_metrics_property_date_idx").on(table.propertyId, table.date),
  index("ga4_metrics_dimension_idx").on(table.dimension, table.dimensionValue),
  uniqueIndex("ga4_metrics_dedup_uq")
    .on(table.propertyId, table.date, table.dimension, table.dimensionValue),
]);

export const insertGa4MetricSchema = createInsertSchema(ga4Metrics).omit({
  id: true,
  createdAt: true,
});
export type InsertGa4Metric = z.infer<typeof insertGa4MetricSchema>;
export type Ga4Metric = typeof ga4Metrics.$inferSelect;

// ---------------------------------------------------------------------
// Task #484 — Visuell workflow-builder (iPaaS-motor).
//
// `workflows` holder den aktive grafen (siste lagrede versjon). Hver
// gang admin trykker «Lagre» i bygger-en bumper vi `version` og kopierer
// grafen til `workflow_versions`. Vi støtter foreløpig kun siste-versjon-
// aktiv (rollback til vilkårlig versjon ligger i out-of-scope per task).
//
// `workflow_runs` logger én rad per kjøring (test eller produksjon),
// `workflow_node_runs` én rad per node-kjøring i en run for full
// drilldown av in/out, varighet og feilmelding.
// ---------------------------------------------------------------------
export const workflows = pgTable("workflows", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  frontId: varchar("front_id"),
  name: text("name").notNull(),
  description: text("description"),
  version: integer("version").notNull().default(1),
  isActive: boolean("is_active").notNull().default(false),
  // Hele node-graf-en: { nodes: [...], edges: [...] }.
  graph: jsonb("graph").notNull().$type<{
    nodes: Array<{
      id: string;
      type: string;
      position: { x: number; y: number };
      data: Record<string, unknown>;
    }>;
    edges: Array<{
      id: string;
      source: string;
      target: string;
      sourceHandle?: string | null;
      label?: string | null;
    }>;
  }>(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("workflows_front_idx").on(table.frontId),
  index("workflows_active_idx").on(table.isActive),
]);

export const insertWorkflowSchema = createInsertSchema(workflows).omit({
  id: true,
  version: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertWorkflow = z.infer<typeof insertWorkflowSchema>;
export type Workflow = typeof workflows.$inferSelect;

export const workflowVersions = pgTable("workflow_versions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  workflowId: varchar("workflow_id").references(() => workflows.id, { onDelete: "cascade" }).notNull(),
  version: integer("version").notNull(),
  graph: jsonb("graph").notNull(),
  publishedAt: timestamp("published_at").defaultNow().notNull(),
  publishedBy: varchar("published_by"),
}, (table) => [
  uniqueIndex("workflow_versions_uq").on(table.workflowId, table.version),
]);
export type WorkflowVersion = typeof workflowVersions.$inferSelect;

export const WORKFLOW_RUN_STATUS = ["queued", "running", "succeeded", "failed", "cancelled"] as const;
export type WorkflowRunStatus = typeof WORKFLOW_RUN_STATUS[number];

export const workflowRuns = pgTable("workflow_runs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  workflowId: varchar("workflow_id").references(() => workflows.id, { onDelete: "cascade" }).notNull(),
  workflowVersion: integer("workflow_version").notNull(),
  status: text("status").notNull().default("queued"),
  // 'webhook' | 'schedule' | 'manual' | 'test'
  triggerSource: text("trigger_source").notNull(),
  triggerPayload: jsonb("trigger_payload"),
  durationMs: integer("duration_ms"),
  errorMessage: text("error_message"),
  // Antall noder utført (success + failed) — rask kolonne for liste-visning.
  nodeCount: integer("node_count").notNull().default(0),
  startedAt: timestamp("started_at").defaultNow().notNull(),
  finishedAt: timestamp("finished_at"),
}, (table) => [
  index("workflow_runs_workflow_idx").on(table.workflowId, table.startedAt),
  index("workflow_runs_status_idx").on(table.status),
]);
export type WorkflowRun = typeof workflowRuns.$inferSelect;

export const workflowNodeRuns = pgTable("workflow_node_runs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  runId: varchar("run_id").references(() => workflowRuns.id, { onDelete: "cascade" }).notNull(),
  nodeId: text("node_id").notNull(),
  nodeType: text("node_type").notNull(),
  nodeLabel: text("node_label"),
  status: text("status").notNull(), // succeeded | failed | skipped
  input: jsonb("input"),
  output: jsonb("output"),
  durationMs: integer("duration_ms"),
  error: text("error"),
  startedAt: timestamp("started_at").defaultNow().notNull(),
}, (table) => [
  index("workflow_node_runs_run_idx").on(table.runId),
  index("workflow_node_runs_status_idx").on(table.status),
]);
export type WorkflowNodeRun = typeof workflowNodeRuns.$inferSelect;

// Task #1963 — Re-eksport av rabatt-kode-skjema fra det dedikerte
// `discounts`-modulet, så eksisterende `from "@shared/schema/system"`-
// imports fortsatt kompilerer etter omflyttingen.
export {
  discountCodes,
  discountCodeUses,
  insertDiscountCodeSchema,
  insertDiscountCodeUseSchema,
  type DiscountCode,
  type InsertDiscountCode,
  type DiscountCodeUse,
  type InsertDiscountCodeUse,
} from "./discounts";
