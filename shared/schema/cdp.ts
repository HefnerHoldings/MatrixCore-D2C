// Task #2300 — Customer Data Platform (CDP) MVP.
//
// Datamodell for:
//   - unified_profiles: én rad pr. resolved kunde-identitet (kan dekke
//     flere customers-rader frem til vi merger inn igjen).
//   - identity_links: alle observerte identifiers (e-post, telefon,
//     anonymous_id, customer_id) lenket til en profil.
//   - identity_merge_log: audit av deterministisk + manuell merge.
//   - events: alle track/identify/page-events. MVP er ikke partisjonert
//     (Postgres holder volumet — V2 vurderer ClickHouse).
//   - event_schemas: registry pr. event_type + tenant.
//   - segments: lagrede definisjoner med JSONB-regler.
//   - segment_memberships: materialisert medlemskap.
//
// FK til `customers` og `tenants` er bevisst lazy (varchar uten
// references()) for å unngå schema-cycle med orders.ts/multi-tenant.ts.
import { sql } from "drizzle-orm";
import {
  pgTable,
  text,
  varchar,
  timestamp,
  integer,
  jsonb,
  boolean,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

// =====================================================================
// unified_profiles — kjerne-tabellen. Én rad pr. unik kunde-identitet
// på tvers av kilder (anonymous browsing, login, ordre, manuell merge).
// =====================================================================
export const unifiedProfiles = pgTable("unified_profiles", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id"),
  // Lat-FK til customers.id (om profilen er knyttet til en eksisterende
  // kunde-rad). NULL for rene anonyme profiler.
  customerId: varchar("customer_id"),
  primaryEmail: text("primary_email"),
  primaryPhone: text("primary_phone"),
  firstName: text("first_name"),
  lastName: text("last_name"),
  // Frie traits (UTM, language, kampanje-attribusjon, custom keys).
  traits: jsonb("traits").$type<Record<string, unknown>>().default(sql`'{}'::jsonb`).notNull(),
  // Beregnede attributter (RFM-segment, total_orders, etc.) — speilet
  // fra customers via backfill-jobb.
  computedAttributes: jsonb("computed_attributes").$type<Record<string, unknown>>().default(sql`'{}'::jsonb`).notNull(),
  firstSeenAt: timestamp("first_seen_at").defaultNow().notNull(),
  lastSeenAt: timestamp("last_seen_at").defaultNow().notNull(),
  // Inkrementeres på hver merge for optimistic concurrency.
  version: integer("version").default(0).notNull(),
  // Når profilen er merget inn i en annen, peker dette feltet på
  // overlevende profil-id. Lese-lag følger pekeren transparent.
  mergedIntoId: varchar("merged_into_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  index("unified_profiles_tenant_idx").on(t.tenantId),
  index("unified_profiles_email_idx").on(t.primaryEmail),
  index("unified_profiles_phone_idx").on(t.primaryPhone),
  index("unified_profiles_customer_idx").on(t.customerId),
  index("unified_profiles_merged_idx").on(t.mergedIntoId),
]);

export const insertUnifiedProfileSchema = createInsertSchema(unifiedProfiles).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  version: true,
});
export type InsertUnifiedProfile = z.infer<typeof insertUnifiedProfileSchema>;
export type UnifiedProfile = typeof unifiedProfiles.$inferSelect;

// =====================================================================
// identity_links — én rad pr. (profil, identifier_type, value).
// identifier_type: "email" | "phone" | "anonymous_id" | "customer_id"
// confidence: 1.0 for deterministisk match (e-post/tlf), <1.0 for
// probabilistisk (kun V2).
// =====================================================================
export const IDENTITY_LINK_TYPES = ["email", "phone", "anonymous_id", "customer_id"] as const;
export type IdentityLinkType = typeof IDENTITY_LINK_TYPES[number];

export const identityLinks = pgTable("identity_links", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  // Task #2300 (security fix): tenant_id MÅ være med i unique-indexen,
  // ellers vil to ulike tenanter med samme e-post få sine profiler
  // merget sammen ved første ingest. Defaulter til '__null__' for å
  // tillate NOT NULL i Postgres-unique-semantikken (NULL-er regnes
  // ikke som like i unique-indekser).
  tenantId: varchar("tenant_id").notNull().default("__null__"),
  profileId: varchar("profile_id").notNull(),
  identifierType: text("identifier_type").notNull(),
  identifierValue: text("identifier_value").notNull(),
  confidence: integer("confidence").default(100).notNull(),
  linkedAt: timestamp("linked_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("identity_links_tenant_unique_idx").on(t.tenantId, t.identifierType, t.identifierValue),
  index("identity_links_profile_idx").on(t.profileId),
  index("identity_links_tenant_idx").on(t.tenantId),
]);

export const insertIdentityLinkSchema = createInsertSchema(identityLinks).omit({
  id: true,
  linkedAt: true,
});
export type InsertIdentityLink = z.infer<typeof insertIdentityLinkSchema>;
export type IdentityLink = typeof identityLinks.$inferSelect;

// =====================================================================
// identity_merge_log — audit pr. merge (deterministisk eller manuell).
// =====================================================================
export const identityMergeLog = pgTable("identity_merge_log", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  survivingProfileId: varchar("surviving_profile_id").notNull(),
  mergedProfileId: varchar("merged_profile_id").notNull(),
  reason: text("reason").notNull(),
  // "auto:email" | "auto:phone" | "manual" | "split"
  source: text("source").notNull().default("auto"),
  mergedByUserId: varchar("merged_by_user_id"),
  // Snapshot av merget profil (for split/rollback).
  snapshot: jsonb("snapshot").$type<Record<string, unknown>>(),
  mergedAt: timestamp("merged_at").defaultNow().notNull(),
}, (t) => [
  index("identity_merge_log_surviving_idx").on(t.survivingProfileId),
  index("identity_merge_log_merged_idx").on(t.mergedProfileId),
]);

export type IdentityMergeLog = typeof identityMergeLog.$inferSelect;

// =====================================================================
// cdp_events — event-stream. MVP-storage i Postgres (ikke partisjonert).
// Migrasjons-vennlig schema (occurred_at + tenant_id muliggjør senere
// månedlig partisjonering eller flytting til ClickHouse).
// =====================================================================
export const CDP_EVENT_TYPES = ["track", "identify", "page", "screen", "group"] as const;
export type CdpEventType = typeof CDP_EVENT_TYPES[number];

export const cdpEvents = pgTable("cdp_events", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id"),
  profileId: varchar("profile_id"),
  anonymousId: varchar("anonymous_id"),
  // "track" | "identify" | "page" | "screen" | "group"
  type: text("type").notNull().default("track"),
  // Spesifikt event-navn (page_viewed, product_viewed, order_placed, …)
  eventName: text("event_name").notNull(),
  properties: jsonb("properties").$type<Record<string, unknown>>().default(sql`'{}'::jsonb`).notNull(),
  // Context: { ip, userAgent, page: { url, title, referrer }, library }
  context: jsonb("context").$type<Record<string, unknown>>().default(sql`'{}'::jsonb`).notNull(),
  frontId: varchar("front_id"),
  occurredAt: timestamp("occurred_at").defaultNow().notNull(),
  receivedAt: timestamp("received_at").defaultNow().notNull(),
}, (t) => [
  index("cdp_events_tenant_occurred_idx").on(t.tenantId, t.occurredAt),
  index("cdp_events_profile_occurred_idx").on(t.profileId, t.occurredAt),
  index("cdp_events_event_name_idx").on(t.eventName, t.occurredAt),
  index("cdp_events_anonymous_idx").on(t.anonymousId),
]);

export const insertCdpEventSchema = createInsertSchema(cdpEvents).omit({
  id: true,
  receivedAt: true,
});
export type InsertCdpEvent = z.infer<typeof insertCdpEventSchema>;
export type CdpEvent = typeof cdpEvents.$inferSelect;

// =====================================================================
// event_schemas — Zod-schema-registry pr. (tenant, event_name).
// MVP lagrer schema som JSON; håndhevelse er soft (logges, ikke avvises).
// =====================================================================
export const cdpEventSchemas = pgTable("cdp_event_schemas", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id"),
  eventName: text("event_name").notNull(),
  schemaJson: jsonb("schema_json").$type<Record<string, unknown>>().default(sql`'{}'::jsonb`).notNull(),
  version: integer("version").default(1).notNull(),
  status: text("status").default("active").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("cdp_event_schemas_unique_idx").on(t.tenantId, t.eventName, t.version),
]);

export type CdpEventSchema = typeof cdpEventSchemas.$inferSelect;

// =====================================================================
// cdp_segments — lagrede segment-definisjoner.
//
// `definition` er en boolean-tre med filter:
//   {
//     op: "and" | "or",
//     filters: [
//       { kind: "trait", key: "primaryEmail", op: "exists" },
//       { kind: "event", eventName: "order_placed", op: "count_gte",
//         value: 3, withinDays: 90 },
//       { kind: "computed", key: "rfmSegment", op: "eq", value: "champions" },
//     ]
//   }
// =====================================================================
export const cdpSegments = pgTable("cdp_segments", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id"),
  name: text("name").notNull(),
  description: text("description"),
  definition: jsonb("definition").$type<Record<string, unknown>>().default(sql`'{}'::jsonb`).notNull(),
  memberCount: integer("member_count").default(0).notNull(),
  lastBuiltAt: timestamp("last_built_at"),
  status: text("status").default("active").notNull(),
  createdByUserId: varchar("created_by_user_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  index("cdp_segments_tenant_idx").on(t.tenantId),
  index("cdp_segments_status_idx").on(t.status),
]);

export const insertCdpSegmentSchema = createInsertSchema(cdpSegments).omit({
  id: true,
  memberCount: true,
  lastBuiltAt: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertCdpSegment = z.infer<typeof insertCdpSegmentSchema>;
export type CdpSegment = typeof cdpSegments.$inferSelect;

// =====================================================================
// cdp_segment_memberships — materialisert medlemskap. Bygges av cron-
// jobb (re-segmenting hver time). Live count er ikke materialisert
// før første build.
// =====================================================================
export const cdpSegmentMemberships = pgTable("cdp_segment_memberships", {
  segmentId: varchar("segment_id").notNull(),
  profileId: varchar("profile_id").notNull(),
  addedAt: timestamp("added_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("cdp_segment_memberships_unique_idx").on(t.segmentId, t.profileId),
  index("cdp_segment_memberships_profile_idx").on(t.profileId),
]);

export type CdpSegmentMembership = typeof cdpSegmentMemberships.$inferSelect;

// =====================================================================
// Task #2305 — CDP V2: Reverse ETL + Predictions.
//
// cdp_destinations — kobling til en ekstern audience-mottaker (Meta
// Custom Audiences, Google Customer Match, TikTok, Klaviyo, Mailchimp,
// Brevo, generisk webhook). Credentials lagres som `credentialsRef`
// (peker inn i SecretStore) eller direkte i `credentials` (kryptert i
// V3 — MVP lagrer vi det som JSON med tydelig advarsel).
// =====================================================================
export const CDP_DESTINATION_TYPES = [
  "meta_audiences",
  "google_customer_match",
  "tiktok_audiences",
  "klaviyo",
  "mailchimp",
  "brevo",
  "webhook",
] as const;
export type CdpDestinationType = typeof CDP_DESTINATION_TYPES[number];

export const CDP_SYNC_FREQUENCIES = ["realtime", "hourly", "daily", "manual"] as const;
export type CdpSyncFrequency = typeof CDP_SYNC_FREQUENCIES[number];

export const cdpDestinations = pgTable("cdp_destinations", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id"),
  type: text("type").notNull(),
  name: text("name").notNull(),
  // Konfigurasjon (audience-id, list-id, account-id, webhook-url …).
  // Hemmeligheter (access tokens, API keys) lagres helst via SecretStore-
  // referanse i `credentialsRef`; direkte `credentials` JSON er tillatt
  // for MVP men logger en advarsel. Aldri returnert ut av admin-API-et.
  settings: jsonb("settings").$type<Record<string, unknown>>().default(sql`'{}'::jsonb`).notNull(),
  credentials: jsonb("credentials").$type<Record<string, unknown>>().default(sql`'{}'::jsonb`).notNull(),
  credentialsRef: text("credentials_ref"),
  // "realtime" | "hourly" | "daily" | "manual"
  syncFrequency: text("sync_frequency").notNull().default("daily"),
  // "active" | "paused" | "error"
  status: text("status").notNull().default("active"),
  // Default-segment som skal syncs (én destinasjon = ett segment i MVP).
  segmentId: varchar("segment_id"),
  // Honor suppression-lister automatisk (e-post unsub + sms_suppressions).
  respectSuppression: boolean("respect_suppression").notNull().default(true),
  lastSyncAt: timestamp("last_sync_at"),
  lastSyncStatus: text("last_sync_status"),
  // Task #2325 — sist realtime-delta-event mot denne destinasjonen.
  lastRealtimeAt: timestamp("last_realtime_at"),
  lastRealtimeStatus: text("last_realtime_status"),
  createdByUserId: varchar("created_by_user_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  index("cdp_destinations_tenant_idx").on(t.tenantId),
  index("cdp_destinations_segment_idx").on(t.segmentId),
  index("cdp_destinations_status_idx").on(t.status),
]);

export const insertCdpDestinationSchema = createInsertSchema(cdpDestinations).omit({
  id: true,
  lastSyncAt: true,
  lastSyncStatus: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertCdpDestination = z.infer<typeof insertCdpDestinationSchema>;
export type CdpDestination = typeof cdpDestinations.$inferSelect;

// =====================================================================
// cdp_destination_syncs — historikk for hver sync-kjøring (segment ×
// destinasjon). Audit pr. (segment, destinasjon).
// =====================================================================
export const cdpDestinationSyncs = pgTable("cdp_destination_syncs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  destinationId: varchar("destination_id").notNull(),
  segmentId: varchar("segment_id"),
  // "scheduled" | "manual" | "realtime"
  trigger: text("trigger").notNull().default("scheduled"),
  // "running" | "success" | "partial" | "failed" | "skipped"
  status: text("status").notNull().default("running"),
  membersTotal: integer("members_total").default(0).notNull(),
  membersSent: integer("members_sent").default(0).notNull(),
  membersSuppressed: integer("members_suppressed").default(0).notNull(),
  membersFailed: integer("members_failed").default(0).notNull(),
  errorMessage: text("error_message"),
  errors: jsonb("errors").$type<Array<Record<string, unknown>>>().default(sql`'[]'::jsonb`).notNull(),
  startedAt: timestamp("started_at").defaultNow().notNull(),
  finishedAt: timestamp("finished_at"),
}, (t) => [
  index("cdp_destination_syncs_dest_idx").on(t.destinationId, t.startedAt),
  index("cdp_destination_syncs_segment_idx").on(t.segmentId),
  index("cdp_destination_syncs_status_idx").on(t.status),
]);

export type CdpDestinationSync = typeof cdpDestinationSyncs.$inferSelect;

// =====================================================================
// cdp_predictions — én rad pr. (profil, modell). UPSERT på (profileId,
// model). Lagres som denormalisert tabell for lav-latency lookup fra
// /api/v1/customers/:id/predict.
// =====================================================================
export const CDP_PREDICTION_MODELS = [
  "churn",
  "clv",
  "next_purchase",
  "best_channel",
  "best_send_time",
] as const;
export type CdpPredictionModel = typeof CDP_PREDICTION_MODELS[number];

export const cdpPredictions = pgTable("cdp_predictions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id"),
  profileId: varchar("profile_id").notNull(),
  customerId: varchar("customer_id"),
  // "churn" | "clv" | "next_purchase" | "best_channel" | "best_send_time"
  model: text("model").notNull(),
  // For churn = sannsynlighet 0..1; for CLV = forventet beløp i øre;
  // for next_purchase = sannsynlighet for kjøp innen 30d; for best_*
  // ligger faktisk valgt verdi i `outcome`.
  score: integer("score").default(0).notNull(),
  // Strukturert utfall — { value, alternatives, confidence }.
  outcome: jsonb("outcome").$type<Record<string, unknown>>().default(sql`'{}'::jsonb`).notNull(),
  // Snapshot av features brukt til scoringen (for explainability).
  featureSnapshot: jsonb("feature_snapshot").$type<Record<string, unknown>>().default(sql`'{}'::jsonb`).notNull(),
  // Modell-versjon — bumpes når vi endrer scoring-formel slik at
  // accuracy-overvåking kan dele opp pr. versjon.
  modelVersion: text("model_version").notNull().default("v1"),
  computedAt: timestamp("computed_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("cdp_predictions_unique_idx").on(t.profileId, t.model),
  index("cdp_predictions_tenant_model_idx").on(t.tenantId, t.model),
  index("cdp_predictions_customer_idx").on(t.customerId),
  index("cdp_predictions_score_idx").on(t.model, t.score),
]);

export type CdpPrediction = typeof cdpPredictions.$inferSelect;

// =====================================================================
// cdp_model_runs — overvåking pr. modell-versjon (accuracy + drift).
// Skrives én rad pr. trenings-/scoring-kjøring slik at admin kan se
// modell-helsen over tid.
// =====================================================================
export const cdpModelRuns = pgTable("cdp_model_runs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id"),
  model: text("model").notNull(),
  modelVersion: text("model_version").notNull().default("v1"),
  scoredCount: integer("scored_count").default(0).notNull(),
  // Estimert kvalitet — for churn = brier score (0..10000 = 0..1, 4
  // desimaler), for CLV = MAPE i basis-punkter, for de andre = 0.
  accuracyBp: integer("accuracy_bp"),
  // PSI (population stability index) × 10000 mot forrige run. > 2500
  // (=0.25) regnes som drift.
  driftBp: integer("drift_bp"),
  durationMs: integer("duration_ms").default(0).notNull(),
  notes: text("notes"),
  startedAt: timestamp("started_at").defaultNow().notNull(),
  finishedAt: timestamp("finished_at"),
}, (t) => [
  index("cdp_model_runs_tenant_model_idx").on(t.tenantId, t.model, t.startedAt),
]);

export type CdpModelRun = typeof cdpModelRuns.$inferSelect;

// =====================================================================
// cdp_model_artifacts — Task #2326. Lagrer trente ML-modell-artefakter
// (TF.js logreg/linreg-vekter, k-means-sentroider, feature-normalisering)
// pr. (model, tenantId, version). En "active"-versjon brukes ved scoring;
// nye trenings-runs skriver nye versjoner og setter active=true via
// transaksjon. Hvis ingen aktiv artefakt finnes, faller scoreren tilbake
// til statistisk heuristikk.
// =====================================================================
export const cdpModelArtifacts = pgTable("cdp_model_artifacts", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id"),
  model: text("model").notNull(),
  // F.eks. "ml-v1", "ml-v2". Statistiske scorere bruker "stats-v1".
  version: text("version").notNull(),
  // "logreg" | "linreg" | "softmax" | "kmeans"
  algorithm: text("algorithm").notNull(),
  // Vektene/sentroider + feature-mean/std + label-mapping (alt JSON-baked).
  weights: jsonb("weights").$type<Record<string, unknown>>().notNull(),
  // Antall treningseksempler.
  trainedOn: integer("trained_on").default(0).notNull(),
  // Self-reported holdout-metrikk × 10000 (brier/MAPE/accuracy).
  metricBp: integer("metric_bp"),
  active: boolean("active").default(true).notNull(),
  trainedAt: timestamp("trained_at").defaultNow().notNull(),
}, (t) => [
  index("cdp_model_artifacts_active_idx").on(t.tenantId, t.model, t.active),
  index("cdp_model_artifacts_model_idx").on(t.model, t.trainedAt),
]);

export type CdpModelArtifact = typeof cdpModelArtifacts.$inferSelect;

// =====================================================================
// cdp_model_accuracy_history — Task #2338. Lagrer drift-evalueringer
// (`evaluateMlAccuracy`) pr. (model, tenantId) over tid slik at admin
// kan se om modellene faktisk treffer. Skrives av nattlig
// `processCdpModelTraining`-job. Én rad pr. (tenant, model, evaluert
// tidspunkt). `metricBp` kan være NULL hvis ingen samples var
// modne (≥30 d gamle prediksjoner).
// =====================================================================
export const cdpModelAccuracyHistory = pgTable("cdp_model_accuracy_history", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id"),
  model: text("model").notNull(),
  modelVersion: text("model_version"),
  metricBp: integer("metric_bp"),
  sampleSize: integer("sample_size").default(0).notNull(),
  evaluatedAt: timestamp("evaluated_at").defaultNow().notNull(),
}, (t) => [
  index("cdp_model_accuracy_history_model_idx").on(t.model, t.evaluatedAt),
  index("cdp_model_accuracy_history_tenant_idx").on(t.tenantId, t.model, t.evaluatedAt),
]);

export type CdpModelAccuracyHistory = typeof cdpModelAccuracyHistory.$inferSelect;
