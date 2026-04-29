// Task #300 — Datamodell-fundamentet for portabel fraud-/atferds-motor (F1)
// + Task #301 — Runtime-utvidelser for å aktivere motor-kjernen (F2 + F3).
//
// F1-spesifikasjonen ligger i `docs/architecture/13-behavioral-fraud-and-pattern-engine.md`
// (§5). F1 oppretter tabellene/typene for ni-tabells-fundamentet (tenant_registry,
// signal_event_buffer, behavioral_session_metrics, behavioral_profiles,
// behavioral_signatures, pattern_definitions, analyst_labels, model_runs,
// signature_lookups). Alle tabeller er tenant-merket fra dag én slik at samme
// motor kan kjøre matrixCORE, Invoyo og senere eksterne tenants uten omskriving.
//
// F2/F3 (Task #301) la til feltene som motor-kjernen i `server/services/behavior-engine/*`
// og `server/scheduler/behavior-jobs.ts` faktisk leser/skriver i runtime —
// bl.a. `processedAt` på buffer-rader, `submitAttemptCount`/`eventCount`/
// `firstEventAt`/`lastEventAt` på sesjonsmetrikker, `lastScoreBreakdown`/
// `labelReason`/`labeledBy` på profiler, `notes` på signaturer og en
// `analyst_labels_labeled_at_idx` for raskest mulig admin-lookup.
//
// Stilen følger `shared/schema/checkout.ts`: pgTable + index/uniqueIndex i
// (table)-callback, drizzle-zod insert-schema og inferred select-type.
import { sql } from "drizzle-orm";
import { pgTable, text, varchar, timestamp, boolean, integer, index, jsonb, uniqueIndex } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

// =====================================================================
// Sentral konstant — default tenant for matrixCORE-eide ordrer/sesjoner.
// Brukes både ved seeding av tenant_registry og som default-verdi på alle
// eksisterende tabeller som får `tenantId` i denne migrasjonen.
// =====================================================================
export const DEFAULT_TENANT_ID = "matrixcore" as const;

// =====================================================================
// tenant_registry — én rad per eiendom som motoren betjener.
// `id` er stabil tekstnøkkel (f.eks. "matrixcore", "invoyo"). API-nøkkel
// lagres som sha256-hash; rå-nøkkel forlater aldri tenanten. `scoring_weights`
// holder per-tenant vekter for composite-scoring (se §4.3 i rapporten).
// =====================================================================
export const tenantRegistry = pgTable("tenant_registry", {
  id: varchar("id").primaryKey(),
  displayName: text("display_name").notNull(),
  apiKeyHash: text("api_key_hash"),
  scoringWeights: jsonb("scoring_weights").default(sql`'{}'::jsonb`),
  shareSignaturesIn: boolean("share_signatures_in").default(true),
  shareSignaturesOut: boolean("share_signatures_out").default(true),
  rateLimitPerMin: integer("rate_limit_per_min").default(120),
  retentionDays: integer("retention_days").default(180),
  isActive: boolean("is_active").default(true),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("tenant_registry_active_idx").on(table.isActive),
]);

export const insertTenantRegistrySchema = createInsertSchema(tenantRegistry).omit({
  createdAt: true,
  updatedAt: true,
});
export type InsertTenantRegistry = z.infer<typeof insertTenantRegistrySchema>;
export type TenantRegistry = typeof tenantRegistry.$inferSelect;

// =====================================================================
// signal_event_buffer — ring-buffer for rå adferds-events før de
// aggregeres til behavioral_session_metrics. Aggregeringsjobben markerer
// `processedAt` på rader som er overført, og rader > 7 dager slettes (se
// §5.1 i rapporten).
// =====================================================================
export const signalEventBuffer = pgTable("signal_event_buffer", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().default(DEFAULT_TENANT_ID),
  visitorId: text("visitor_id").notNull(),
  sessionId: varchar("session_id"),
  eventKind: text("event_kind").notNull(),
  context: jsonb("context").default(sql`'{}'::jsonb`),
  metrics: jsonb("metrics").default(sql`'{}'::jsonb`),
  occurredAt: timestamp("occurred_at").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  // Task #301 — settes av processBehavioralSessionAggregation når raden er
  // sluset inn i behavioral_session_metrics.
  processedAt: timestamp("processed_at"),
}, (table) => [
  index("signal_event_buffer_tenant_visitor_idx").on(table.tenantId, table.visitorId),
  index("signal_event_buffer_session_idx").on(table.sessionId),
  index("signal_event_buffer_kind_idx").on(table.eventKind),
  index("signal_event_buffer_occurred_idx").on(table.occurredAt),
  index("signal_event_buffer_processed_idx").on(table.processedAt),
]);

export const insertSignalEventBufferSchema = createInsertSchema(signalEventBuffer).omit({
  id: true,
  createdAt: true,
  processedAt: true,
});
export type InsertSignalEventBuffer = z.infer<typeof insertSignalEventBufferSchema>;
export type SignalEventBufferRow = typeof signalEventBuffer.$inferSelect;

// =====================================================================
// behavioral_session_metrics — én rad per sesjon, oppdateres ved batch-
// inntak fra signal_event_buffer. Holder hastighet, adferd, form-signaler
// og bot-flagg per sesjon.
// =====================================================================
export const behavioralSessionMetrics = pgTable("behavioral_session_metrics", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().default(DEFAULT_TENANT_ID),
  sessionId: varchar("session_id").notNull(),
  visitorId: text("visitor_id").notNull(),
  // Hastighet
  totalDurationMs: integer("total_duration_ms").default(0),
  pageViewCount: integer("page_view_count").default(0),
  productPageCount: integer("product_page_count"),
  timeToCheckoutMs: integer("time_to_checkout_ms"),
  // Adferd
  avgDwellTimeMs: integer("avg_dwell_time_ms"),
  avgFlightTimeMs: integer("avg_flight_time_ms"),
  pasteEventCount: integer("paste_event_count").default(0),
  fieldCorrectionCount: integer("field_correction_count").default(0),
  scrollEventCount: integer("scroll_event_count").default(0),
  scrollDepthMaxPct: integer("scroll_depth_max_pct"),
  mouseMovePoints: integer("mouse_move_points").default(0),
  mouseLinearityScore: integer("mouse_linearity_score"),
  // Form
  formFocusOrderHash: text("form_focus_order_hash"),
  formAbandonCount: integer("form_abandon_count").default(0),
  honeypotFilled: boolean("honeypot_filled").default(false),
  submitTimeMs: integer("submit_time_ms"),
  submitAttemptCount: integer("submit_attempt_count").default(0),
  // Botness
  webdriverDetected: boolean("webdriver_detected").default(false),
  headlessSignals: text("headless_signals").array().default(sql`'{}'::text[]`),
  // Outcome
  resultedInOrderId: varchar("resulted_in_order_id"),
  // Task #301 — aggregat-tellere fra processBehavioralSessionAggregation
  eventCount: integer("event_count").default(0),
  firstEventAt: timestamp("first_event_at"),
  lastEventAt: timestamp("last_event_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("behav_session_metrics_tenant_session_uq").on(table.tenantId, table.sessionId),
  index("behav_session_metrics_visitor_idx").on(table.tenantId, table.visitorId),
  index("behav_session_metrics_updated_idx").on(table.updatedAt),
]);

export const insertBehavioralSessionMetricsSchema = createInsertSchema(behavioralSessionMetrics).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertBehavioralSessionMetrics = z.infer<typeof insertBehavioralSessionMetricsSchema>;
export type BehavioralSessionMetrics = typeof behavioralSessionMetrics.$inferSelect;

// =====================================================================
// behavioral_profiles — én rad per (tenant, visitor). Aggregert adferd
// over tid + score-snapshot + manuell etikett. Kobler til eksisterende
// identitets-graf via `identityNodeIds`.
// =====================================================================
export const behavioralProfiles = pgTable("behavioral_profiles", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().default(DEFAULT_TENANT_ID),
  visitorId: text("visitor_id").notNull(),
  customerId: varchar("customer_id"),
  firstSeenAt: timestamp("first_seen_at").defaultNow().notNull(),
  lastSeenAt: timestamp("last_seen_at").defaultNow().notNull(),
  sessionCount: integer("session_count").default(0),
  orderCount: integer("order_count").default(0),
  // Aggregerte adferdstrekk
  medianDwellMs: integer("median_dwell_ms"),
  medianFlightMs: integer("median_flight_ms"),
  pasteRatio: integer("paste_ratio"),
  correctionRatio: integer("correction_ratio"),
  mouseLinearityMedian: integer("mouse_linearity_median"),
  preferredFingerprintIds: text("preferred_fingerprint_ids").array().default(sql`'{}'::text[]`),
  preferredIps: text("preferred_ips").array().default(sql`'{}'::text[]`),
  // Score-snapshot
  lastCompositeScore: integer("last_composite_score"),
  // Task #301 — explainability for siste evaluering (vekter, regel-treff,
  // signature-matches) — leses av FraudProfiles-admin-UI.
  lastScoreBreakdown: jsonb("last_score_breakdown").default(sql`'{}'::jsonb`),
  lastScoreAt: timestamp("last_score_at"),
  // Identitet
  identityNodeIds: text("identity_node_ids").array().default(sql`'{}'::text[]`),
  // Etiketter
  manualLabel: text("manual_label"),
  labelSource: text("label_source"),
  // Task #301 — admin-merking metadata
  labelReason: text("label_reason"),
  labeledBy: text("labeled_by"),
  labeledAt: timestamp("labeled_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("behav_profiles_tenant_visitor_uq").on(table.tenantId, table.visitorId),
  index("behav_profiles_customer_idx").on(table.tenantId, table.customerId),
  index("behav_profiles_label_idx").on(table.manualLabel),
  // Task #301 — FraudProfiles sorterer/filtrerer på score + last_seen
  index("behav_profiles_score_idx").on(table.lastCompositeScore),
  index("behav_profiles_last_seen_idx").on(table.lastSeenAt),
]);

export const insertBehavioralProfileSchema = createInsertSchema(behavioralProfiles).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertBehavioralProfile = z.infer<typeof insertBehavioralProfileSchema>;
export type BehavioralProfile = typeof behavioralProfiles.$inferSelect;

// =====================================================================
// behavioral_signatures — gjenkjennelsestegn (bundle av hash-er + adferd-
// bøtter). `tenantId='shared'` indikerer cross-tenant signatur. Status
// går 'candidate' → 'active' → 'retired' (se §10 i rapporten).
// =====================================================================
export const SIGNATURE_STATUSES = ["candidate", "active", "retired"] as const;
export type SignatureStatus = typeof SIGNATURE_STATUSES[number];

export const behavioralSignatures = pgTable("behavioral_signatures", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().default(DEFAULT_TENANT_ID),
  signatureHash: text("signature_hash").notNull(),
  schemaVersion: text("schema_version").default("1.0").notNull(),
  // Bundle-felter
  fingerprintHashes: text("fingerprint_hashes").array().default(sql`'{}'::text[]`),
  ipPrefixes: text("ip_prefixes").array().default(sql`'{}'::text[]`),
  contactHashes: text("contact_hashes").array().default(sql`'{}'::text[]`),
  behaviorBucket: jsonb("behavior_bucket").default(sql`'{}'::jsonb`),
  // Status / kvalitet
  status: text("status").default("candidate").notNull(),
  observationCount: integer("observation_count").default(0),
  fraudHitCount: integer("fraud_hit_count").default(0),
  precision: integer("precision"),
  promotedAt: timestamp("promoted_at"),
  retiredAt: timestamp("retired_at"),
  // Sharing
  isShareable: boolean("is_shareable").default(false),
  sharedAt: timestamp("shared_at"),
  // Task #301 — admin-notater (markert "[safe] …" når en signatur retires)
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("behav_signatures_tenant_hash_uq").on(table.tenantId, table.signatureHash),
  index("behav_signatures_status_idx").on(table.status),
  index("behav_signatures_shareable_idx").on(table.isShareable),
]);

export const insertBehavioralSignatureSchema = createInsertSchema(behavioralSignatures).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertBehavioralSignature = z.infer<typeof insertBehavioralSignatureSchema>;
export type BehavioralSignature = typeof behavioralSignatures.$inferSelect;

// =====================================================================
// pattern_definitions — DSL-baserte regel-mønstre som regel-evaluatoren
// leser. `tenantId='shared'` tillater cross-tenant felles regler.
// =====================================================================
export const patternDefinitions = pgTable("pattern_definitions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  patternKey: text("pattern_key").notNull(),
  description: text("description").notNull(),
  ruleDsl: jsonb("rule_dsl").notNull(),
  weight: integer("weight").notNull(),
  isActive: boolean("is_active").default(true),
  createdBy: text("created_by"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("pattern_def_tenant_key_uq").on(table.tenantId, table.patternKey),
  index("pattern_def_active_idx").on(table.isActive),
]);

export const insertPatternDefinitionSchema = createInsertSchema(patternDefinitions).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertPatternDefinition = z.infer<typeof insertPatternDefinitionSchema>;
export type PatternDefinition = typeof patternDefinitions.$inferSelect;

// =====================================================================
// analyst_labels — én rad per merke-event mot ordre, profil eller signatur.
// Mater både treningsdata og rask oppslag av siste label per profil.
// =====================================================================
export const ANALYST_LABEL_REFERENCE_KINDS = ["order", "profile", "signature"] as const;
export type AnalystLabelReferenceKind = typeof ANALYST_LABEL_REFERENCE_KINDS[number];

export const ANALYST_LABEL_VALUES = [
  "confirmed_fraud",
  "confirmed_safe",
  "refunded",
  "chargeback",
  "cancelled",
  "auto_safe",
] as const;
export type AnalystLabelValue = typeof ANALYST_LABEL_VALUES[number];

export const analystLabels = pgTable("analyst_labels", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().default(DEFAULT_TENANT_ID),
  referenceKind: text("reference_kind").notNull(),
  referenceId: varchar("reference_id").notNull(),
  label: text("label").notNull(),
  reason: text("reason"),
  labeledBy: text("labeled_by").notNull(),
  labeledAt: timestamp("labeled_at").defaultNow().notNull(),
}, (table) => [
  index("analyst_labels_tenant_ref_idx").on(table.tenantId, table.referenceKind, table.referenceId),
  index("analyst_labels_label_idx").on(table.label),
  // Task #301 — admin-UI henter siste merker over tid
  index("analyst_labels_labeled_at_idx").on(table.labeledAt),
]);

export const insertAnalystLabelSchema = createInsertSchema(analystLabels).omit({
  id: true,
  labeledAt: true,
});
export type InsertAnalystLabel = z.infer<typeof insertAnalystLabelSchema>;
export type AnalystLabel = typeof analystLabels.$inferSelect;

// =====================================================================
// model_runs — versjonering av trente modeller (XGBoost / isolation
// forest). Holder treningsvindu, metrikker og artefakt-sti. Status går
// 'training' → 'active' → 'rolled_back' (se §8.5 i rapporten).
// =====================================================================
export const MODEL_RUN_STATUSES = ["training", "active", "rolled_back", "failed"] as const;
export type ModelRunStatus = typeof MODEL_RUN_STATUSES[number];

export const modelRuns = pgTable("model_runs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  modelKind: text("model_kind").notNull(),
  version: integer("version").notNull(),
  trainedOnFrom: timestamp("trained_on_from"),
  trainedOnTo: timestamp("trained_on_to"),
  rowCount: integer("row_count"),
  positiveCount: integer("positive_count"),
  metrics: jsonb("metrics").default(sql`'{}'::jsonb`),
  artifactPath: text("artifact_path"),
  status: text("status").default("training").notNull(),
  promotedAt: timestamp("promoted_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("model_runs_tenant_kind_version_uq").on(table.tenantId, table.modelKind, table.version),
  index("model_runs_status_idx").on(table.status),
]);

export const insertModelRunSchema = createInsertSchema(modelRuns).omit({
  id: true,
  createdAt: true,
});
export type InsertModelRun = z.infer<typeof insertModelRunSchema>;
export type ModelRun = typeof modelRuns.$inferSelect;

// =====================================================================
// signature_lookups — audit-spor av hver gang en signatur ble matchet
// av sjekk-API. Brukes for å beregne presisjon når feedback kommer inn.
// =====================================================================
export const SIGNATURE_MATCH_KINDS = [
  "exact_hash",
  "fuzzy_fingerprint",
  "contact_hash",
  "ip_overlap",
] as const;
export type SignatureMatchKind = typeof SIGNATURE_MATCH_KINDS[number];

export const signatureLookups = pgTable("signature_lookups", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  signatureId: varchar("signature_id").notNull(),
  matchKind: text("match_kind").notNull(),
  matchScore: integer("match_score"),
  visitorId: text("visitor_id"),
  resultedInRiskBand: text("resulted_in_risk_band"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("signature_lookups_tenant_idx").on(table.tenantId),
  index("signature_lookups_signature_idx").on(table.signatureId),
  index("signature_lookups_created_idx").on(table.createdAt),
]);

export const insertSignatureLookupSchema = createInsertSchema(signatureLookups).omit({
  id: true,
  createdAt: true,
});
export type InsertSignatureLookup = z.infer<typeof insertSignatureLookupSchema>;
export type SignatureLookup = typeof signatureLookups.$inferSelect;
