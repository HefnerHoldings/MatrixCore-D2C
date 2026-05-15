// Task #454 — Drift-konsoll: feature flags, status-page, jobber,
// backup, innboks-makroer/SLA, CSAT og kunnskapsbase.
//
// Disse tabellene driver de seks nye admin-sidene under matrixcore-huben
// pluss den offentlige /status-siden. Hver ressurs er scoped på `frontId`
// der det gir mening — null = global / system-default.
import { sql } from "drizzle-orm";
import { pgTable, text, varchar, timestamp, boolean, integer, index, uniqueIndex, jsonb, primaryKey } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

// ---------------------------------------------------------------------
// 1. feature_flags — gradvis utrulling per front og segment.
//
// Oppslag: `isEnabled(key, ctx)` velger den mest spesifikke regelen
// (front+segment > front > global) og bruker `rolloutPercent` med
// deterministisk hash av `ctx.subjectId` så samme bruker får stabilt svar.
// ---------------------------------------------------------------------
export const featureFlags = pgTable("feature_flags", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  key: text("key").notNull(),
  frontId: varchar("front_id"),       // null = global
  segment: text("segment"),           // null = alle kunder
  rolloutPercent: integer("rollout_percent").notNull().default(0), // 0..100
  enabled: boolean("enabled").notNull().default(false),
  description: text("description"),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  // Én regel per (key, front, segment)-kombinasjon. NULL i Postgres telles
  // som distinct, så vi bruker COALESCE-trikset i unique-uttrykket.
  uniqueIndex("feature_flags_key_scope_idx").on(table.key, table.frontId, table.segment),
  index("feature_flags_key_idx").on(table.key),
]);

export const insertFeatureFlagSchema = createInsertSchema(featureFlags).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertFeatureFlag = z.infer<typeof insertFeatureFlagSchema>;
export type FeatureFlag = typeof featureFlags.$inferSelect;

// ---------------------------------------------------------------------
// 2. status_components + incidents + incident_updates.
//
// `status_components` er det offentlige settet drift styrer ("web",
// "ordre", "betaling", "mail", "sms"). `incidents` er hendelser som
// vises på /status. `incident_updates` er en append-only tråd.
// ---------------------------------------------------------------------
export const STATUS_COMPONENT_LEVELS = ["operational", "degraded", "partial", "major"] as const;
export type StatusComponentLevel = typeof STATUS_COMPONENT_LEVELS[number];

export const statusComponents = pgTable("status_components", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  key: text("key").notNull().unique(),
  name: text("name").notNull(),
  description: text("description"),
  currentStatus: text("current_status").notNull().default("operational"),
  sortOrder: integer("sort_order").notNull().default(0),
  isActive: boolean("is_active").notNull().default(true),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const insertStatusComponentSchema = createInsertSchema(statusComponents).omit({
  id: true,
  updatedAt: true,
});
export type InsertStatusComponent = z.infer<typeof insertStatusComponentSchema>;
export type StatusComponent = typeof statusComponents.$inferSelect;

export const INCIDENT_STATUSES = ["investigating", "identified", "monitoring", "resolved"] as const;
export type IncidentStatus = typeof INCIDENT_STATUSES[number];

export const INCIDENT_SEVERITIES = ["minor", "major", "critical", "maintenance"] as const;
export type IncidentSeverity = typeof INCIDENT_SEVERITIES[number];

export const incidents = pgTable("incidents", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  title: text("title").notNull(),
  status: text("status").notNull().default("investigating"),
  severity: text("severity").notNull().default("minor"),
  componentKeys: text("component_keys").array().default(sql`'{}'::text[]`),
  affectedFronts: text("affected_fronts").array().default(sql`'{}'::text[]`),
  body: text("body"),
  startedAt: timestamp("started_at").defaultNow().notNull(),
  resolvedAt: timestamp("resolved_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("incidents_status_idx").on(table.status),
  index("incidents_started_idx").on(table.startedAt),
]);

export const insertIncidentSchema = createInsertSchema(incidents).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertIncident = z.infer<typeof insertIncidentSchema>;
export type Incident = typeof incidents.$inferSelect;

export const incidentUpdates = pgTable("incident_updates", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  incidentId: varchar("incident_id").notNull().references(() => incidents.id, { onDelete: "cascade" }),
  status: text("status").notNull(),
  message: text("message").notNull(),
  postedBy: text("posted_by"),
  postedAt: timestamp("posted_at").defaultNow().notNull(),
}, (table) => [
  index("incident_updates_incident_idx").on(table.incidentId, table.postedAt),
]);

export const insertIncidentUpdateSchema = createInsertSchema(incidentUpdates).omit({
  id: true,
  postedAt: true,
});
export type InsertIncidentUpdate = z.infer<typeof insertIncidentUpdateSchema>;
export type IncidentUpdate = typeof incidentUpdates.$inferSelect;

// ---------------------------------------------------------------------
// 3. drift_jobs + drift_job_runs — manuell-trigger og siste-kjøring.
//
// `drift_jobs` er en registry-tabell over jobber drift kan trigge fra
// UI. Selve runner-funksjonene bor i kode (server/services/drift-job-
// registry.ts). Tabellen brukes til å persistere siste-status og til å
// slå av/på en jobb uten kode-endring.
// ---------------------------------------------------------------------
export const DRIFT_JOB_STATUSES = ["idle", "running", "ok", "failed"] as const;
export type DriftJobLastStatus = typeof DRIFT_JOB_STATUSES[number];

export const driftJobs = pgTable("drift_jobs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  key: text("key").notNull().unique(),
  label: text("label").notNull(),
  description: text("description"),
  schedule: text("schedule"),       // menneskelig "Hver time", "Daglig 03:00"
  category: text("category").notNull().default("annet"),
  isEnabled: boolean("is_enabled").notNull().default(true),
  lastRunAt: timestamp("last_run_at"),
  lastStatus: text("last_status").notNull().default("idle"),
  lastDurationMs: integer("last_duration_ms"),
  lastError: text("last_error"),
  lastOutput: text("last_output"),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const insertDriftJobSchema = createInsertSchema(driftJobs).omit({
  id: true,
  updatedAt: true,
});
export type InsertDriftJob = z.infer<typeof insertDriftJobSchema>;
export type DriftJob = typeof driftJobs.$inferSelect;

export const driftJobRuns = pgTable("drift_job_runs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  jobKey: text("job_key").notNull(),
  status: text("status").notNull(), // running | ok | failed
  startedAt: timestamp("started_at").defaultNow().notNull(),
  endedAt: timestamp("ended_at"),
  durationMs: integer("duration_ms"),
  output: text("output"),
  error: text("error"),
  triggeredBy: text("triggered_by").notNull().default("manual"), // manual | schedule | api
  triggeredByUser: text("triggered_by_user"),
}, (table) => [
  index("drift_job_runs_key_idx").on(table.jobKey, table.startedAt),
]);

export const insertDriftJobRunSchema = createInsertSchema(driftJobRuns).omit({
  id: true,
  startedAt: true,
});
export type InsertDriftJobRun = z.infer<typeof insertDriftJobRunSchema>;
export type DriftJobRun = typeof driftJobRuns.$inferSelect;

// ---------------------------------------------------------------------
// 4. backup_jobs — eksport av kritiske tabeller (ordre, kunder,
// regnskap). Innholdet i selve filen lagres som tekst (CSV/JSON) i
// databasen for nedlastning. For større datasett ville objekt-storage
// vært naturlig — vi holder oss til DB her for å holde data på ett sted.
// ---------------------------------------------------------------------
export const BACKUP_KINDS = ["orders", "customers", "accounting"] as const;
export type BackupKind = typeof BACKUP_KINDS[number];

export const BACKUP_STATUSES = ["pending", "running", "ok", "failed"] as const;
export type BackupStatus = typeof BACKUP_STATUSES[number];

export const backupJobs = pgTable("backup_jobs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  kind: text("kind").notNull(),
  status: text("status").notNull().default("pending"),
  fileName: text("file_name"),
  // Selve eksport-innholdet (CSV) — null mens jobben kjører eller har feilet.
  content: text("content"),
  sizeBytes: integer("size_bytes"),
  rowCount: integer("row_count"),
  contentSha256: text("content_sha256"),
  error: text("error"),
  triggeredBy: text("triggered_by").notNull().default("manual"),
  startedAt: timestamp("started_at").defaultNow().notNull(),
  completedAt: timestamp("completed_at"),
}, (table) => [
  index("backup_jobs_kind_idx").on(table.kind, table.startedAt),
]);

export const insertBackupJobSchema = createInsertSchema(backupJobs).omit({
  id: true,
  startedAt: true,
  completedAt: true,
});
export type InsertBackupJob = z.infer<typeof insertBackupJobSchema>;
export type BackupJob = typeof backupJobs.$inferSelect;

// ---------------------------------------------------------------------
// 5. inbox_macros + inbox_sla_configs — svar-templater og SLA per
// kategori. Innboks-listen leser SLA-konfig for å regne ut nedtelling
// på hver sak; brudd kan eskalere via varslings-tjenesten.
// ---------------------------------------------------------------------
export const inboxMacros = pgTable("inbox_macros", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  frontId: varchar("front_id"),
  title: text("title").notNull(),
  category: text("category"),
  body: text("body").notNull(),
  shortcut: text("shortcut"),
  isActive: boolean("is_active").notNull().default(true),
  usageCount: integer("usage_count").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("inbox_macros_front_idx").on(table.frontId),
  index("inbox_macros_category_idx").on(table.category),
]);

export const insertInboxMacroSchema = createInsertSchema(inboxMacros).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  usageCount: true,
});
export type InsertInboxMacro = z.infer<typeof insertInboxMacroSchema>;
export type InboxMacro = typeof inboxMacros.$inferSelect;

export const inboxSlaConfigs = pgTable("inbox_sla_configs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  frontId: varchar("front_id"),
  category: text("category").notNull(),
  firstResponseMinutes: integer("first_response_minutes").notNull().default(60),
  resolutionMinutes: integer("resolution_minutes").notNull().default(1440),
  escalateOnBreach: boolean("escalate_on_breach").notNull().default(true),
  // Task #1893 — Mottakere som skal varsles ved SLA-brudd. Format:
  // { email: string[], sms: string[] }. Brukes av inbox-sla-monitor
  // i tillegg til admin_notifications-feeden.
  escalationRecipients: jsonb("escalation_recipients").default(sql`'{}'::jsonb`).notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("inbox_sla_scope_idx").on(table.frontId, table.category),
]);

export const insertInboxSlaConfigSchema = createInsertSchema(inboxSlaConfigs).omit({
  id: true,
  updatedAt: true,
});
export type InsertInboxSlaConfig = z.infer<typeof insertInboxSlaConfigSchema>;
export type InboxSlaConfig = typeof inboxSlaConfigs.$inferSelect;

// ---------------------------------------------------------------------
// 6. csat_responses + kb_articles — kundetilfredshet og kunnskapsbase.
//
// CSAT logges per "ticketRef" som typisk peker mot en communication_log
// eller fremtidig ticket-id. KB-artikler er markdown og brukes både av
// AI-assistenten i innboksen (fritekst-søk) og av agenten manuelt.
// ---------------------------------------------------------------------
export const csatResponses = pgTable("csat_responses", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  ticketRef: text("ticket_ref").notNull(),
  frontId: varchar("front_id"),
  channel: text("channel"),
  category: text("category"),
  agentId: text("agent_id"),
  score: integer("score").notNull(), // 1..5
  comment: text("comment"),
  submittedAt: timestamp("submitted_at").defaultNow().notNull(),
}, (table) => [
  index("csat_responses_submitted_idx").on(table.submittedAt),
  index("csat_responses_ticket_idx").on(table.ticketRef),
]);

export const insertCsatResponseSchema = createInsertSchema(csatResponses).omit({
  id: true,
  submittedAt: true,
});
export type InsertCsatResponse = z.infer<typeof insertCsatResponseSchema>;
export type CsatResponse = typeof csatResponses.$inferSelect;

export const kbArticles = pgTable("kb_articles", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  frontId: varchar("front_id"),
  slug: text("slug").notNull(),
  title: text("title").notNull(),
  body: text("body").notNull(),
  tags: text("tags").array().default(sql`'{}'::text[]`),
  isActive: boolean("is_active").notNull().default(true),
  usageCount: integer("usage_count").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("kb_articles_slug_idx").on(table.slug),
  index("kb_articles_front_idx").on(table.frontId),
  index("kb_articles_active_idx").on(table.isActive),
]);

export const insertKbArticleSchema = createInsertSchema(kbArticles).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  usageCount: true,
});
export type InsertKbArticle = z.infer<typeof insertKbArticleSchema>;
export type KbArticle = typeof kbArticles.$inferSelect;

// ---------------------------------------------------------------------
// Task #2381 — Driftsko alert-dispatch + snooze. Tabellene opprettes
// idempotent av `ensureDriftskoAlertTable` / `ensureDriftskoSnoozeTable`
// i `server/services/notifications/driftsko-alerts.ts`. De er likevel
// definert her i Drizzle-skjemaet slik at `drizzle-kit push` ikke
// dropper dem hver gang noen kjører `npm run db:push -- --force`.
// ---------------------------------------------------------------------
export const driftskoAlertDispatches = pgTable("driftsko_alert_dispatches", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  kind: text("kind").notNull(),
  entityKey: text("entity_key").notNull(),
  channels: text("channels").array().notNull().default(sql`'{}'::text[]`),
  status: text("status").notNull().default("sent"),
  title: text("title").notNull(),
  message: text("message").notNull(),
  errorMessage: text("error_message"),
  dispatchedAt: timestamp("dispatched_at").notNull().defaultNow(),
  // Task #2384 — Bekreftelse fra driftsansvarlig. Når en alarm er sett og
  // håndtert kan operatøren kvittere ut raden; UI viser hvem og når.
  acknowledgedAt: timestamp("acknowledged_at"),
  acknowledgedBy: text("acknowledged_by"),
  acknowledgmentNote: text("acknowledgment_note"),
}, (table) => [
  index("driftsko_alert_dispatches_lookup_idx").on(table.kind, table.entityKey, table.dispatchedAt.desc()),
]);
export type DriftskoAlertDispatch = typeof driftskoAlertDispatches.$inferSelect;

export const driftskoAlertSnoozes = pgTable("driftsko_alert_snoozes", {
  kind: text("kind").notNull(),
  entityKey: text("entity_key").notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  reason: text("reason"),
  snoozedBy: text("snoozed_by"),
  snoozedAt: timestamp("snoozed_at").notNull().defaultNow(),
}, (table) => [
  // Composite PK matcher PRIMARY KEY-deklarasjonen i ensure-skriptet.
  primaryKey({ columns: [table.kind, table.entityKey], name: "driftsko_alert_snoozes_pkey" }),
  index("driftsko_alert_snoozes_expires_idx").on(table.kind, table.expiresAt),
]);
export type DriftskoAlertSnooze = typeof driftskoAlertSnoozes.$inferSelect;

export const driftskoAlertSnoozeHistory = pgTable("driftsko_alert_snooze_history", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  kind: text("kind").notNull(),
  entityKey: text("entity_key").notNull(),
  action: text("action").notNull(),
  expiresAt: timestamp("expires_at"),
  reason: text("reason"),
  actor: text("actor"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (table) => [
  index("driftsko_alert_snooze_history_lookup_idx").on(table.kind, table.entityKey, table.createdAt.desc()),
  index("driftsko_alert_snooze_history_created_idx").on(table.createdAt),
]);
export type DriftskoAlertSnoozeHistory = typeof driftskoAlertSnoozeHistory.$inferSelect;
