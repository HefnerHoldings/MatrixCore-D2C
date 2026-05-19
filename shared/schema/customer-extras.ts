// Task #1983 — Kunder K-1: Datamodell-fundament for kundenotater, kunde-
// oppgaver og health-score-historikk. Disse tabellene brukes av admin-UI
// (Kunde360 + ny tab "Notater & Oppgaver") og av daglig scheduler-jobb
// `server/scheduler/customer-health-daily.ts` som tar daglige snapshots
// av health_score-komponentene for trend-grafer.
//
// Tabellene refererer til `customers` (orders.ts) og `support_threads`
// (support-threads.ts). FK-er er nullable + ON DELETE SET NULL/CASCADE
// så sletting i hovedtabellene ikke kaster feil.
import { sql } from "drizzle-orm";
import {
  pgTable,
  text,
  varchar,
  timestamp,
  boolean,
  integer,
  jsonb,
  date,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import { customers } from "./orders";
import { supportThreads } from "./support-threads";

// =====================================================================
// customer_notes — fri-form notater knyttet til en kunde. Pinned-noter
// vises øverst i Kunde360. `adminId` peker (lat) til users.id, men FK
// er ikke deklarert for å unngå skjema-cycle med core.ts.
// =====================================================================
export const customerNotes = pgTable("customer_notes", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  customerId: varchar("customer_id")
    .notNull()
    .references(() => customers.id, { onDelete: "cascade" }),
  adminId: varchar("admin_id"),
  body: text("body").notNull(),
  pinned: boolean("pinned").notNull().default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  // Task #2386 — sporing av siste redigering: hvilken admin og når.
  // Begge nullable: gamle rader har ingen edit-historikk, og første
  // versjon (POST) lar dem være null inntil noen faktisk redigerer.
  updatedAt: timestamp("updated_at"),
  updatedBy: varchar("updated_by"),
}, (table) => [
  index("customer_notes_customer_idx").on(table.customerId, table.pinned, table.createdAt),
]);

// =====================================================================
// Task #2386 — Inline kommentarer på kundens aktivitets-tidslinje.
// En admin kan kommentere på en spesifikk timeline-rad ved å referere
// `eventKey` (stable id som klienten bygger fra kind+ts+visitorId/orderId).
// Brukes til intern koordinering ("ringt opp ang. denne ordren") uten
// å forurense customer_notes som er fri-form.
// =====================================================================
// Task #2420 — `parentCommentId` peker til en annen rad i samme tabell
// for å gi tråding (svar under en kommentar). NULL = topp-nivå-kommentar.
// `onDelete: "cascade"` så hele tråden slettes hvis foreldre slettes.
export const customerActivityComments = pgTable("customer_activity_comments", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  customerId: varchar("customer_id")
    .notNull()
    .references(() => customers.id, { onDelete: "cascade" }),
  // Stable nøkkel for timeline-eventet (klient-generert). Kort streng.
  eventKey: text("event_key").notNull(),
  adminId: varchar("admin_id"),
  body: text("body").notNull(),
  parentCommentId: varchar("parent_comment_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  // Task #2429 — Edit-spor: hvis kommentaren har blitt redigert, lagrer
  // vi tidspunkt + redaktør så UI kan vise "redigert av X" og
  // konflikt-banneren kan vise hvem som overstyrte.
  updatedAt: timestamp("updated_at"),
  updatedBy: varchar("updated_by"),
}, (table) => [
  index("customer_activity_comments_customer_idx").on(table.customerId, table.createdAt),
  index("customer_activity_comments_event_idx").on(table.customerId, table.eventKey),
  index("customer_activity_comments_parent_idx").on(table.parentCommentId),
]);

export type CustomerActivityComment = typeof customerActivityComments.$inferSelect;

// =====================================================================
// Task #2436 — Full redigeringshistorikk for kommentarer og notater.
// Hver redigering snapshotter den FORRIGE tilstanden av raden (body,
// forrige editor/forfatter, tidsstempel for forrige versjon) før
// PATCH overskriver den. Slik kan UI vise en komplett tidslinje av
// alle tidligere versjoner pluss den nåværende.
//
// Vi bruker en delt tabell med (entity_type, entity_id) diskriminator
// så både `customer_notes` og `customer_activity_comments` kan dele
// samme tilgangs- og hente-mønster uten å duplisere skjemaet.
// =====================================================================
export const CUSTOMER_COMMENT_REVISION_ENTITY_TYPES = [
  "note",
  "activity_comment",
] as const;
export type CustomerCommentRevisionEntityType =
  typeof CUSTOMER_COMMENT_REVISION_ENTITY_TYPES[number];

export const customerCommentRevisions = pgTable("customer_comment_revisions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  entityType: text("entity_type").notNull(),
  entityId: varchar("entity_id").notNull(),
  customerId: varchar("customer_id")
    .notNull()
    .references(() => customers.id, { onDelete: "cascade" }),
  // Snapshot av kropp og editor for versjonen som blir erstattet.
  body: text("body").notNull(),
  editorId: varchar("editor_id"),
  editedAt: timestamp("edited_at").defaultNow().notNull(),
}, (table) => [
  index("customer_comment_revisions_entity_idx")
    .on(table.entityType, table.entityId, table.editedAt),
  index("customer_comment_revisions_customer_idx")
    .on(table.customerId, table.editedAt),
]);

export type CustomerCommentRevision = typeof customerCommentRevisions.$inferSelect;

export const insertCustomerNoteSchema = createInsertSchema(customerNotes).omit({
  id: true,
  createdAt: true,
});
export type InsertCustomerNote = z.infer<typeof insertCustomerNoteSchema>;
export type CustomerNote = typeof customerNotes.$inferSelect;

// =====================================================================
// customer_tasks — manuelle oppgaver/follow-ups som admin oppretter på en
// kunde. Kan kobles til en støtte-tråd (related_thread_id) slik at K-2
// kan vise "task fra tråd #123". Status-enum er stringly-typed for å gi
// rom for fremtidige verdier uten Drizzle-migrasjon.
// =====================================================================
export const CUSTOMER_TASK_STATUSES = ["open", "done", "cancelled"] as const;
export type CustomerTaskStatus = typeof CUSTOMER_TASK_STATUSES[number];

export const customerTasks = pgTable("customer_tasks", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  customerId: varchar("customer_id")
    .notNull()
    .references(() => customers.id, { onDelete: "cascade" }),
  // Tildelt admin-bruker (users.id). Lazy-FK utelatt for å unngå cycle.
  assignee: varchar("assignee"),
  title: text("title").notNull(),
  // Detaljer / fri tekst (markdown tillatt — UI rendres trygt).
  body: text("body"),
  dueAt: timestamp("due_at"),
  status: text("status").notNull().default("open"),
  relatedThreadId: varchar("related_thread_id")
    .references(() => supportThreads.id, { onDelete: "set null" }),
  completedAt: timestamp("completed_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("customer_tasks_customer_idx").on(table.customerId, table.status),
  index("customer_tasks_assignee_status_idx").on(table.assignee, table.status, table.dueAt),
  index("customer_tasks_due_idx").on(table.status, table.dueAt),
]);

export const insertCustomerTaskSchema = createInsertSchema(customerTasks).omit({
  id: true,
  completedAt: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertCustomerTask = z.infer<typeof insertCustomerTaskSchema>;
export type CustomerTask = typeof customerTasks.$inferSelect;

// =====================================================================
// customer_health_history — daglig snapshot av health_score + komponenter
// per kunde. Brukes av Kunde360 til trend-graf (siste 90 dager).
// UNIQUE(customer_id, snapshot_date) gjør at både scheduler og backfill-
// scriptet kan kjøre idempotent (UPSERT på konflikt).
// =====================================================================
export const customerHealthHistory = pgTable("customer_health_history", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  customerId: varchar("customer_id")
    .notNull()
    .references(() => customers.id, { onDelete: "cascade" }),
  snapshotDate: date("snapshot_date").notNull(),
  healthScore: integer("health_score").notNull(),
  // { rfm: number, churn: number, nps: number, support: number,
  //   weights: { rfm, churn, nps, support } }
  components: jsonb("components").notNull().default(sql`'{}'::jsonb`),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("customer_health_history_customer_date_uq")
    .on(table.customerId, table.snapshotDate),
  index("customer_health_history_date_idx").on(table.snapshotDate),
]);

export const insertCustomerHealthHistorySchema = createInsertSchema(customerHealthHistory).omit({
  id: true,
  createdAt: true,
});
export type InsertCustomerHealthHistory = z.infer<typeof insertCustomerHealthHistorySchema>;
export type CustomerHealthHistory = typeof customerHealthHistory.$inferSelect;

// =====================================================================
// Health-score-vekter (lagres i system_settings.customer_health_weights).
// Sum bør = 1.0 men service'n re-normaliserer for sikkerhets skyld.
// =====================================================================
export const customerHealthWeightsSchema = z.object({
  rfm: z.number().min(0).max(1).default(0.40),
  churn: z.number().min(0).max(1).default(0.30),
  nps: z.number().min(0).max(1).default(0.20),
  support: z.number().min(0).max(1).default(0.10),
  updatedAt: z.string().optional(),
  updatedBy: z.string().optional(),
});
export type CustomerHealthWeights = z.infer<typeof customerHealthWeightsSchema>;

export const DEFAULT_CUSTOMER_HEALTH_WEIGHTS: CustomerHealthWeights = {
  rfm: 0.40,
  churn: 0.30,
  nps: 0.20,
  support: 0.10,
};

// =====================================================================
// Task #1986 — Kunder K-4: B2B-kontaktpersoner.
// `customer_contacts` knytter person-rader til en bedrifts-kunde
// (`customerType='b2b'`). En kontakt har egen rolle (innkjøper /
// godkjenner / observatør), egen e-post/telefon, og en flagg for
// portal-tilgang. `parentCustomerId` peker til samme `customers`-tabell
// (firma-raden), mens `linkedCustomerId` valgfritt peker til en
// _separat_ B2C-rad for samme person hvis vi har match (identity-graph).
// =====================================================================
export const CONTACT_PORTAL_ROLES = [
  "buyer",       // Innkjøper — kan legge ordre, ikke godkjenne kreditt
  "approver",    // Godkjenner — må godkjenne ordre over grense
  "viewer",      // Observatør — kun se ordre/faktura
  "admin",       // Bedrifts-admin — kan invitere/fjerne andre kontakter
] as const;
export type ContactPortalRole = typeof CONTACT_PORTAL_ROLES[number];

export const customerContacts = pgTable("customer_contacts", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  parentCustomerId: varchar("parent_customer_id")
    .notNull()
    .references(() => customers.id, { onDelete: "cascade" }),
  // Lat-FK (utelater Drizzle-FK pga cycle: en kontakt kan også være en
  // egen `customers`-rad om vi har full match via identity-graph).
  linkedCustomerId: varchar("linked_customer_id"),
  firstName: text("first_name"),
  lastName: text("last_name"),
  email: text("email"),
  phone: text("phone"),
  title: text("title"),
  portalRole: text("portal_role").notNull().default("viewer"),
  // Bestillings-grense pr. ordre i øre. NULL = arve fra firma.
  orderApprovalLimitOre: integer("order_approval_limit_ore"),
  isPrimary: boolean("is_primary").notNull().default(false),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("customer_contacts_parent_idx").on(table.parentCustomerId, table.isActive),
  index("customer_contacts_email_idx").on(table.email),
  uniqueIndex("customer_contacts_parent_email_uq")
    .on(table.parentCustomerId, table.email)
    .where(sql`email IS NOT NULL`),
]);

export const insertCustomerContactSchema = createInsertSchema(customerContacts, {
  portalRole: z.enum(CONTACT_PORTAL_ROLES),
}).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertCustomerContact = z.infer<typeof insertCustomerContactSchema>;
export type CustomerContact = typeof customerContacts.$inferSelect;

// =====================================================================
// Task #1986 — Kunder K-4: AI-genererte kvalitative kunde-profiler.
// Cachet pr kunde slik at vi ikke kaller LLM ved hvert drawer-åpne.
// Regenereres ukentlig (eller manuelt fra UI) og gir 3-5 setninger om
// kunden ("kjøper helst i januar, foretrekker e-post, …") + 2-3
// anbefalte neste-handlinger.
// =====================================================================
export const customerAiInsights = pgTable("customer_ai_insights", {
  customerId: varchar("customer_id")
    .primaryKey()
    .references(() => customers.id, { onDelete: "cascade" }),
  // Fri-tekst (markdown tillatt). 3-5 setninger.
  summary: text("summary").notNull(),
  // Strukturert breakdown for UI: {persona, channelPreference, topProducts,
  //   buyingMonths, riskFactors, opportunities}
  facets: jsonb("facets").notNull().default(sql`'{}'::jsonb`),
  // Anbefalte neste-handlinger: [{title, body, kind}].
  nextActions: jsonb("next_actions").notNull().default(sql`'[]'::jsonb`),
  model: text("model").notNull().default("gpt-4o-mini"),
  inputTokens: integer("input_tokens"),
  outputTokens: integer("output_tokens"),
  generatedAt: timestamp("generated_at").defaultNow().notNull(),
  // Hash av input-features — lar oss skip-regenerere når lite har endret seg.
  inputHash: text("input_hash"),
}, (table) => [
  index("customer_ai_insights_generated_idx").on(table.generatedAt),
]);

export const customerAiInsightsFacetsSchema = z.object({
  persona: z.string().optional(),
  channelPreference: z.string().optional(),
  topProducts: z.array(z.string()).optional(),
  buyingMonths: z.array(z.string()).optional(),
  riskFactors: z.array(z.string()).optional(),
  opportunities: z.array(z.string()).optional(),
});
export const customerAiNextActionSchema = z.object({
  title: z.string(),
  body: z.string(),
  kind: z.enum(["winback", "upsell", "checkin", "warning", "info"]).default("info"),
});
export type CustomerAiInsight = typeof customerAiInsights.$inferSelect;
export type CustomerAiInsightFacets = z.infer<typeof customerAiInsightsFacetsSchema>;
export type CustomerAiNextAction = z.infer<typeof customerAiNextActionSchema>;

// =====================================================================
// Task #1986 — Konfig for prediktiv churn-alert (system_settings nøkkel
// `customer_churn_alert_config`). Triggrer inbox-signal når en kundes
// health-score har falt mer enn `dropPoints` over `windowDays` dager.
// =====================================================================
export const customerChurnAlertConfigSchema = z.object({
  dropPoints: z.number().min(1).max(100).default(15),
  windowDays: z.number().min(1).max(90).default(7),
  // Ikke alarmer for kunder under denne CLV (i øre) — for å unngå støy
  // for engangs-kunder.
  minClv12mOre: z.number().nonnegative().default(0),
  // Maksimalt antall alerts pr. kjøring så vi ikke spammer inboks.
  maxAlertsPerRun: z.number().min(1).max(500).default(50),
  enabled: z.boolean().default(true),
  updatedAt: z.string().optional(),
  updatedBy: z.string().optional(),
});
export type CustomerChurnAlertConfig = z.infer<typeof customerChurnAlertConfigSchema>;
export const DEFAULT_CUSTOMER_CHURN_ALERT_CONFIG: CustomerChurnAlertConfig = {
  dropPoints: 15,
  windowDays: 7,
  minClv12mOre: 0,
  maxAlertsPerRun: 50,
  enabled: true,
};
