// Datamodell-fundamentet for portabel fraud-/atferds-motor.
//
// Spesifikasjonen ligger i `docs/architecture/13-behavioral-fraud-and-pattern-engine.md`.
// F1 (Task #300) eier hovedstrukturen og oppretter ni-tabells-fundamentet
// (tenant_registry, signal_event_buffer, behavioral_session_metrics,
// behavioral_profiles, behavioral_signatures, pattern_definitions,
// analyst_labels, model_runs, signature_lookups). Alle tabeller er
// tenant-merket fra dag én slik at samme motor kan kjøre matrixCORE,
// Invoyo og senere eksterne tenants uten omskriving.
//
// F2/F3 (Task #301) la til feltene som motor-kjernen i
// `server/services/behavior-engine/*` og `server/scheduler/behavior-jobs.ts`
// leser/skriver i runtime — bl.a. `processedAt` på buffer-rader,
// `submitAttemptCount`/`eventCount`/`firstEventAt`/`lastEventAt` på
// sesjonsmetrikker, `lastScoreBreakdown`/`labelReason`/`labeledBy` på
// profiler, `notes` på signaturer og en `analyst_labels_labeled_at_idx`
// for raskest mulig admin-lookup.
//
// F5 (Task #302) utvider `tenant_registry`, `behavioral_signatures` og
// `signature_lookups` med feltene som det eksterne sjekk-API-et trenger,
// og legger til `engine_feedback` + felles motor-konstanter (RISK_BANDS,
// ENGINE_VERSION, m.fl.).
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
// `id` er stabil tekstnøkkel (f.eks. "matrixcore", "invoyo"). API-nøkkelen
// lagres KUN som sha256-hash; rå-nøkkelen forlater aldri tenanten og
// returneres bare ved opprettelse/rotering. `scoring_weights` holder
// per-tenant vekter for composite-scoring (se §4.3 i rapporten).
// `allowed_origins` låser publishable-nøkkelen til konkrete browser-
// origins (publishable-key-modellen i §11.1).
//
// Task #603 — `apiKeyHash` har fått en eksplisitt sentinel-default
// ("0000…00"-hashen som `seed-tenant-registry.ts` bruker for tenants
// uten ekstern API-tilgang). Drizzle-kit push krasjet historisk på en
// urelatert NOT NULL-feil her når kolonnen ble forsøkt lagt til i en
// eksisterende `tenant_registry`-tabell uten default. Defaulten gjør
// push idempotent uavhengig av om DB-en er fersk eller har gamle rader.
// =====================================================================
export const tenantRegistry = pgTable("tenant_registry", {
  id: varchar("id").primaryKey(), // f.eks. "matrixcore", "invoyo"
  displayName: text("display_name").notNull(),
  apiKeyHash: text("api_key_hash")
    .notNull()
    .default("0000000000000000000000000000000000000000000000000000000000000000"), // sha256(hex) av råverdi; default = "no API access"-sentinel
  apiKeyHint: text("api_key_hint"),            // siste 4 tegn (for admin-UI)
  // Vekter for composite_score per tenant. Default 0.40/0.35/0.10/0.15.
  scoringWeights: jsonb("scoring_weights").default(sql`'{}'::jsonb`),
  // Cross-tenant signatur-deling.
  shareSignaturesIn: boolean("share_signatures_in").default(true),
  shareSignaturesOut: boolean("share_signatures_out").default(true),
  // Per-tenant rate-limit på engine-API. Default 120 req/min.
  rateLimitPerMin: integer("rate_limit_per_min").default(120),
  // TTL for delte signaturer (dager).
  retentionDays: integer("retention_days").default(180),
  // Valgfri webhook tilbake til tenant ved signature_promoted-events.
  webhookUrl: text("webhook_url"),
  // Samtykke-tekst som tenant viser i checkout (kun for audit + onboarding).
  consentNotice: text("consent_notice"),
  // Origin allow-list for publishable API-nøkkel (browser-bruk). Tom/null
  // = aksepter alle origins; satt = lås nøkkelen til konkrete domener
  // (publishable-key-modellen i §11.1).
  allowedOrigins: text("allowed_origins").array(),
  isActive: boolean("is_active").default(true),
  rotatedAt: timestamp("rotated_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("tenant_registry_active_idx").on(table.isActive),
]);

export const insertTenantRegistrySchema = createInsertSchema(tenantRegistry).omit({
  createdAt: true,
  updatedAt: true,
  rotatedAt: true,
});
export type InsertTenantRegistry = z.infer<typeof insertTenantRegistrySchema>;
export type TenantRegistry = typeof tenantRegistry.$inferSelect;
// Alias brukt av engine-API/middleware (F5).
export type TenantRegistryRow = TenantRegistry;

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
// behavioral_signatures — gjenkjennelsestegn (canonical hash-bundle)
// per tenant. `tenantId='shared'` indikerer cross-tenant signatur.
// Status går 'candidate' → 'active' → 'retired' (se §10 i rapporten).
// F5 trenger tabellen for at signature-matching og `GET /v1/signature/:id`
// skal returnere ekte data; F3/F4 utvider promotion-flyt og treningskobling.
// =====================================================================
export const SIGNATURE_STATUSES = ["candidate", "active", "retired"] as const;
export type SignatureStatus = typeof SIGNATURE_STATUSES[number];

export const behavioralSignatures = pgTable("behavioral_signatures", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().default(DEFAULT_TENANT_ID), // 'shared' for cross-tenant
  signatureHash: text("signature_hash").notNull(),                     // sha256(canonical_json(shareable))
  schemaVersion: text("schema_version").default("1.0").notNull(),
  // Bundle-felter — alle hashet/bøtte-diskretisert (se §10.1/§10.2).
  fingerprintHashes: text("fingerprint_hashes").array().default(sql`'{}'::text[]`),
  ipPrefixes: text("ip_prefixes").array().default(sql`'{}'::text[]`), // sha256 av /24
  contactHashes: text("contact_hashes").array().default(sql`'{}'::text[]`),
  behaviorBucket: jsonb("behavior_bucket").default(sql`'{}'::jsonb`),
  // Lifecycle.
  status: text("status").default("candidate").notNull(),
  observationCount: integer("observation_count").default(0),
  fraudHitCount: integer("fraud_hit_count").default(0),
  precision: integer("precision"),                  // 0–100
  firstObservedAt: timestamp("first_observed_at").defaultNow().notNull(),
  lastObservedAt: timestamp("last_observed_at").defaultNow().notNull(),
  promotedAt: timestamp("promoted_at"),
  retiredAt: timestamp("retired_at"),
  // Cross-tenant deling.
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
  index("behav_signatures_tenant_status_idx").on(table.tenantId, table.status),
]);

export const insertBehavioralSignatureSchema = createInsertSchema(behavioralSignatures).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  firstObservedAt: true,
  lastObservedAt: true,
  promotedAt: true,
  retiredAt: true,
  sharedAt: true,
});
export type InsertBehavioralSignature = z.infer<typeof insertBehavioralSignatureSchema>;
export type BehavioralSignature = typeof behavioralSignatures.$inferSelect;
// Alias brukt av engine-API/middleware (F5).
export type BehavioralSignatureRow = BehavioralSignature;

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

// =====================================================================
// Task #1758 — fraud_decisions: audit-logg over admin-beslutninger på
// fraud_held / pending_review-ordre. Mater også behavioral_label-feedback
// for ML-retraining (via analyst_labels-speilet i POST-endepunktet).
// =====================================================================
export const FRAUD_DECISION_ACTIONS = ["approve", "reject", "escalate"] as const;
export type FraudDecisionAction = typeof FRAUD_DECISION_ACTIONS[number];

export const fraudDecisions = pgTable("fraud_decisions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().default(DEFAULT_TENANT_ID),
  orderId: varchar("order_id").notNull(),
  adminId: text("admin_id").notNull(),
  action: text("action").notNull(),
  oldStatus: text("old_status"),
  newStatus: text("new_status"),
  reason: text("reason"),
  scoreAtTime: integer("score_at_time"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("fraud_decisions_order_idx").on(table.orderId),
  index("fraud_decisions_action_idx").on(table.action),
  index("fraud_decisions_created_idx").on(table.createdAt),
]);

export const insertFraudDecisionSchema = createInsertSchema(fraudDecisions).omit({
  id: true,
  createdAt: true,
});
export type InsertFraudDecision = z.infer<typeof insertFraudDecisionSchema>;
export type FraudDecision = typeof fraudDecisions.$inferSelect;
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
// signature_lookups — audit-spor av hver `/v1/check`-respons og av
// hver match som returneres til en tenant. Brukes til
//   * recall/precision-måling per signatur,
//   * billing/throttling-rapport per tenant,
//   * GDPR-saksmappe (hvilke signaturer en visitor traff).
// Én rad per (request, signature_match). Ved 0 treff lagres én rad
// med `signature_id = '__no_match__'` slik at vi har full request-
// historikk per tenant.
// =====================================================================
export const SIGNATURE_MATCH_KINDS = [
  "exact_hash",
  "fuzzy_fingerprint",
  "contact_hash",
  "ip_overlap",
  "behavioral_bucket",
  "no_match",
] as const;
export type SignatureMatchKind = typeof SIGNATURE_MATCH_KINDS[number];

export const RISK_BANDS = ["approved", "pending_review", "rejected"] as const;
export type RiskBand = typeof RISK_BANDS[number];

export const signatureLookups = pgTable("signature_lookups", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),         // tenanten som spurte
  requestId: varchar("request_id").notNull(),       // korrelasjon mellom flere matches
  signatureId: varchar("signature_id").notNull(),   // '__no_match__' hvis ingen treff
  matchKind: text("match_kind").notNull(),
  matchScore: integer("match_score"),               // 0–100 styrke
  visitorId: text("visitor_id"),
  sessionId: varchar("session_id"),
  ip: text("ip"),
  resultedInRiskBand: text("resulted_in_risk_band"),
  compositeScore: integer("composite_score"),
  endpoint: text("endpoint").notNull().default("check"), // 'check' | 'feedback' | 'signature_get'
  details: jsonb("details").default(sql`'{}'::jsonb`),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("signature_lookups_tenant_idx").on(table.tenantId),
  index("signature_lookups_signature_idx").on(table.signatureId),
  index("signature_lookups_request_idx").on(table.requestId),
  index("signature_lookups_visitor_idx").on(table.visitorId),
  index("signature_lookups_created_idx").on(table.createdAt),
]);

export const insertSignatureLookupSchema = createInsertSchema(signatureLookups).omit({
  id: true,
  createdAt: true,
});
export type InsertSignatureLookup = z.infer<typeof insertSignatureLookupSchema>;
export type SignatureLookup = typeof signatureLookups.$inferSelect;
// Alias brukt av engine-API/middleware (F5).
export type SignatureLookupRow = SignatureLookup;

// =====================================================================
// engine_feedback — eksterne tenants sin tilbakemelding på en
// tidligere `/v1/check` (refusjon, chargeback, bekreftet svindel/
// trygg). F4 vil bruke disse radene som ground truth for retrening.
// =====================================================================
export const FEEDBACK_LABELS = [
  "confirmed_fraud",
  "confirmed_safe",
  "refunded",
  "chargeback",
  "cancelled",
] as const;
export type FeedbackLabel = typeof FEEDBACK_LABELS[number];

export const engineFeedback = pgTable("engine_feedback", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  referenceId: varchar("reference_id").notNull(), // tenant-egen ordre-id
  label: text("label").notNull(),
  reason: text("reason"),
  labeledAt: timestamp("labeled_at").notNull(),
  labeledBy: text("labeled_by").notNull(),
  requestIdHint: varchar("request_id_hint"),       // valgfritt — link til check
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("engine_feedback_tenant_ref_uq").on(table.tenantId, table.referenceId),
  index("engine_feedback_label_idx").on(table.label),
  index("engine_feedback_request_hint_idx").on(table.requestIdHint),
]);

export const insertEngineFeedbackSchema = createInsertSchema(engineFeedback).omit({
  id: true,
  createdAt: true,
});
export type InsertEngineFeedback = z.infer<typeof insertEngineFeedbackSchema>;
export type EngineFeedbackRow = typeof engineFeedback.$inferSelect;

// =====================================================================
// engine_one_time_keys — Task #403. Persisterer rå API-nøkler vi har
// auto-generert ved oppstart eller manuell rotering, slik at superadmin
// kan plukke nøkkelen opp via /api/admin/engine/onetime-key/:tenantId
// på tvers av server-restarts og horisontal skalering. Tidligere lå
// dette kun i prosess-minne (Map<string, …>) med 5 min TTL, så en
// re-deploy mistet nøkkelen før admin-UI rakk å vise den.
//
// Modellen: én rad per tenant. `apiKey` er klartekst og NULLES når
// nøkkelen er konsumert (vist eller annulert) — vi vil aldri lekke den
// igjen. `consumedAt` markerer når raden ble brent; raden beholdes i 60
// minutter etter konsum slik at endepunktet kan returnere 410 Gone i
// stedet for 404 når superadmin lukker modalen og prøver igjen.
// Ryddejobben sletter rader hvor (consumed_at + 60 min < now()) ELLER
// (consumed_at IS NULL AND expires_at + 60 min < now()).
// =====================================================================
export const engineOneTimeKeys = pgTable("engine_one_time_keys", {
  tenantId: varchar("tenant_id").primaryKey(),
  apiKey: text("api_key"),                         // null etter konsum
  expiresAt: timestamp("expires_at").notNull(),    // når pickup utløper
  consumedAt: timestamp("consumed_at"),            // null = pending
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("engine_one_time_keys_consumed_idx").on(table.consumedAt),
  index("engine_one_time_keys_expires_idx").on(table.expiresAt),
]);

export type EngineOneTimeKeyRow = typeof engineOneTimeKeys.$inferSelect;

// =====================================================================
// Konstanter brukt av engine-API + middleware (F5).
// =====================================================================
export const SHARED_TENANT_ID = "shared" as const;
export const ENGINE_SCHEMA_VERSION = "1.0" as const;
export const ENGINE_VERSION = "2026.04.0" as const;
export const DEFAULT_RATE_LIMIT_PER_MIN = 120 as const;

// Score-bånd (matchet med tracking-firewall §3.3 i 13-doc'en).
export const RISK_BAND_THRESHOLDS = {
  approvedMax: 60,         // 0–60 = approved
  pendingReviewMax: 90,    // 61–90 = pending_review
                           // 91+   = rejected
} as const;

export function bandFromScore(score: number): RiskBand {
  if (score <= RISK_BAND_THRESHOLDS.approvedMax) return "approved";
  if (score <= RISK_BAND_THRESHOLDS.pendingReviewMax) return "pending_review";
  return "rejected";
}
