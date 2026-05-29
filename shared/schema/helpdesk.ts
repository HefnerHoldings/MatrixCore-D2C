// Task #2445 — Helpdesk MVP-1: helpdeskTickets, messages, channels, macros, SLA,
// business hours, holidays, idempotency. Multi-tenant scoped.
import { sql } from "drizzle-orm";
import {
  pgTable, text, varchar, timestamp, integer, boolean, jsonb, index,
  uniqueIndex, real,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import { tenants, organizations, brands } from "./multi-tenant";

export const helpdeskTickets = pgTable("helpdesk_tickets", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  organizationId: varchar("organization_id").references(() => organizations.id, { onDelete: "set null" }),
  brandId: varchar("brand_id").references(() => brands.id, { onDelete: "set null" }),
  frontId: varchar("front_id"),
  ticketNumber: integer("ticket_number").notNull(),
  subject: text("subject").notNull(),
  status: text("status").notNull().default("new"),
  priority: text("priority").notNull().default("normal"),
  channel: text("channel").notNull(),
  channelExternalId: text("channel_external_id"),
  customerId: varchar("customer_id"),
  contactEmail: text("contact_email"),
  contactPhone: text("contact_phone"),
  contactHandle: text("contact_handle"),
  contactName: text("contact_name"),
  assigneeUserId: varchar("assignee_user_id"),
  assignedAt: timestamp("assigned_at"),
  tags: text("tags").array().default(sql`'{}'::text[]`),
  intent: text("intent"),
  handoffReason: text("handoff_reason"),
  orbConfidence: real("orb_confidence"),
  frustrationScore: real("frustration_score"),
  slaPolicyId: varchar("sla_policy_id"),
  firstResponseDueAt: timestamp("first_response_due_at"),
  firstResponseAt: timestamp("first_response_at"),
  resolutionDueAt: timestamp("resolution_due_at"),
  resolvedAt: timestamp("resolved_at"),
  slaPausedAccumulatedMs: integer("sla_paused_accumulated_ms").notNull().default(0),
  slaPausedSince: timestamp("sla_paused_since"),
  metadata: jsonb("metadata").default(sql`'{}'::jsonb`),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("helpdesk_tickets_tenant_number_uq").on(t.tenantId, t.ticketNumber),
  index("helpdesk_tickets_tenant_status_idx").on(t.tenantId, t.status),
  index("helpdesk_tickets_assignee_idx").on(t.assigneeUserId, t.status),
  index("helpdesk_tickets_customer_idx").on(t.customerId),
  index("helpdesk_tickets_channel_external_idx").on(t.channel, t.channelExternalId),
  index("helpdesk_tickets_first_resp_due_idx").on(t.firstResponseDueAt),
]);

export const helpdeskTicketMessages = pgTable("helpdesk_ticket_messages", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  ticketId: varchar("ticket_id").notNull().references(() => helpdeskTickets.id, { onDelete: "cascade" }),
  authorKind: text("author_kind").notNull(), // customer|agent|orb|system
  authorUserId: varchar("author_user_id"),
  bodyText: text("body_text").notNull(),
  bodyHtml: text("body_html"),
  attachments: jsonb("attachments").default(sql`'[]'::jsonb`),
  channelMessageId: text("channel_message_id"),
  isInternalNote: boolean("is_internal_note").notNull().default(false),
  orbMeta: jsonb("orb_meta"),
  // Task #2828 — Resultat fra outbound dispatch (DM/email): { ok, dryRun,
  // externalMessageId, error }. Settes for agent-meldinger som sendes
  // gjennom en ekstern kanal. `dryRun: true` betyr at credentialen står i
  // test-modus og payloaden ikke ble levert til kunden.
  dispatchMeta: jsonb("dispatch_meta"),
  sentAt: timestamp("sent_at").defaultNow().notNull(),
}, (t) => [
  index("helpdesk_ticket_messages_ticket_idx").on(t.ticketId, t.sentAt),
  index("helpdesk_ticket_messages_tenant_idx").on(t.tenantId),
]);

export const helpdeskTicketChannels = pgTable("helpdesk_ticket_channels", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  brandId: varchar("brand_id").references(() => brands.id, { onDelete: "set null" }),
  kind: text("kind").notNull(),
  name: text("name").notNull(),
  isActive: boolean("is_active").notNull().default(true),
  inboundAddress: text("inbound_address"),
  config: jsonb("config").default(sql`'{}'::jsonb`),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("helpdesk_ticket_channels_tenant_kind_addr_uq").on(t.tenantId, t.kind, t.inboundAddress),
  index("helpdesk_ticket_channels_tenant_idx").on(t.tenantId),
]);

export const helpdeskTicketMacros = pgTable("helpdesk_ticket_macros", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  description: text("description"),
  bodyTemplate: text("body_template").notNull(),
  actions: jsonb("actions").default(sql`'[]'::jsonb`),
  isActive: boolean("is_active").notNull().default(true),
  createdBy: varchar("created_by"),
  usageCount: integer("usage_count").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  index("helpdesk_ticket_macros_tenant_idx").on(t.tenantId, t.isActive),
]);

export const helpdeskSlaPolicies = pgTable("helpdesk_sla_policies", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  brandId: varchar("brand_id").references(() => brands.id, { onDelete: "set null" }),
  name: text("name").notNull(),
  isDefault: boolean("is_default").notNull().default(false),
  targets: jsonb("targets").notNull(),
  pauseOutsideBusinessHours: boolean("pause_outside_business_hours").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  index("helpdesk_sla_policies_tenant_idx").on(t.tenantId),
]);

export const businessHours = pgTable("helpdesk_business_hours", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  timezone: text("timezone").notNull().default("Europe/Oslo"),
  weekly: jsonb("weekly").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("helpdesk_business_hours_tenant_uq").on(t.tenantId),
]);

export const businessHolidays = pgTable("helpdesk_business_holidays", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  date: text("date").notNull(),
  label: text("label"),
}, (t) => [
  uniqueIndex("helpdesk_business_holidays_tenant_date_uq").on(t.tenantId, t.date),
]);

export const helpdeskInboundIdempotency = pgTable("helpdesk_inbound_idempotency", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  channel: text("channel").notNull(),
  externalId: text("external_id").notNull(),
  ticketMessageId: varchar("ticket_message_id"),
  receivedAt: timestamp("received_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("helpdesk_inbound_idem_uq").on(t.tenantId, t.channel, t.externalId),
]);

// Web-chat sessions for storefront chat widget. Stores transient session
// + visitor identity; promoted to a ticket on Orb handoff.
export const helpdeskChatSessions = pgTable("helpdesk_chat_sessions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  frontId: varchar("front_id"),
  visitorId: varchar("visitor_id"),
  customerId: varchar("customer_id"),
  contactName: text("contact_name"),
  contactEmail: text("contact_email"),
  ticketId: varchar("ticket_id").references(() => helpdeskTickets.id, { onDelete: "set null" }),
  status: text("status").notNull().default("orb"), // orb|awaiting_agent|with_agent|closed
  lastActivityAt: timestamp("last_activity_at").defaultNow().notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  index("helpdesk_chat_sessions_tenant_idx").on(t.tenantId, t.status),
  index("helpdesk_chat_sessions_visitor_idx").on(t.visitorId),
]);

// Task #2466 — Helpdesk knowledge-base. Interne artikler (FAQ, retur,
// frakt) som Orb kan sitere i førstelinje-svar og som agenter kan sette
// inn i ticket-replies med ett klikk. Tenant-scoped, slug er unik per
// tenant slik at samme tenant kan ha flere språk seinere.
export const helpdeskKbArticles = pgTable("helpdesk_kb_articles", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  brandId: varchar("brand_id").references(() => brands.id, { onDelete: "set null" }),
  title: text("title").notNull(),
  slug: text("slug").notNull(),
  bodyMd: text("body_md").notNull(),
  summary: text("summary"),
  tags: text("tags").array().default(sql`'{}'::text[]`),
  // Task #3016 — front-/språk-scope. NULL = global.
  frontId: varchar("front_id"),
  language: text("language"),
  published: boolean("published").notNull().default(false),
  usageCount: integer("usage_count").notNull().default(0),
  // Task #3023 — Embedding-metadata for semantisk søk. Selve vektoren
  // ligger i `helpdesk_kb_article_embeddings` slik at vi kan bytte
  // modell uten å migrere artikkel-raden.
  embeddingComputedAt: timestamp("embedding_computed_at"),
  embeddingSourceHash: text("embedding_source_hash"),
  createdBy: varchar("created_by"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("helpdesk_kb_articles_tenant_slug_uq").on(t.tenantId, t.slug),
  index("helpdesk_kb_articles_tenant_pub_idx").on(t.tenantId, t.published),
]);

export const insertHelpdeskKbArticleSchema = createInsertSchema(helpdeskKbArticles).omit({
  id: true, createdAt: true, updatedAt: true, usageCount: true,
  embeddingComputedAt: true, embeddingSourceHash: true,
});
export type InsertHelpdeskKbArticle = z.infer<typeof insertHelpdeskKbArticleSchema>;
export type HelpdeskKbArticle = typeof helpdeskKbArticles.$inferSelect;

// Task #3023 — Versjons-historikk for KB-artikler. Hver lagring av
// title/body/summary/tags snapshottes som en ny versjon slik at admin
// kan se hva som er endret over tid og rulle tilbake ved behov.
export const helpdeskKbArticleVersions = pgTable("helpdesk_kb_article_versions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  articleId: varchar("article_id").notNull().references(() => helpdeskKbArticles.id, { onDelete: "cascade" }),
  versionNumber: integer("version_number").notNull(),
  title: text("title").notNull(),
  slug: text("slug").notNull(),
  bodyMd: text("body_md").notNull(),
  summary: text("summary"),
  tags: text("tags").array().default(sql`'{}'::text[]`),
  frontId: varchar("front_id"),
  language: text("language"),
  published: boolean("published").notNull().default(false),
  changedBy: varchar("changed_by"),
  changeNote: text("change_note"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("helpdesk_kb_article_versions_article_ver_uq").on(t.articleId, t.versionNumber),
  index("helpdesk_kb_article_versions_tenant_idx").on(t.tenantId, t.articleId, t.createdAt),
]);
export type HelpdeskKbArticleVersion = typeof helpdeskKbArticleVersions.$inferSelect;

// Task #2465 — CSAT pr. helpdesk-sak. Én rad pr. ticket (unique). sentAt
// settes når invitasjonen sendes; score/comment/answeredAt populeres når
// kunden svarer via /csat/<token>.
export const helpdeskTicketCsat = pgTable("helpdesk_ticket_csat", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  ticketId: varchar("ticket_id").notNull().references(() => helpdeskTickets.id, { onDelete: "cascade" }),
  channel: text("channel").notNull(), // email|sms|web_chat ...
  recipient: text("recipient"),       // e-postadressen / telefonnr. invitasjonen ble sendt til
  score: integer("score"),            // 1..5, null inntil besvart
  comment: text("comment"),
  sentAt: timestamp("sent_at").defaultNow().notNull(),
  answeredAt: timestamp("answered_at"),
  // Task #2471 — påminnelse 3–5 dager etter første invitasjon hvis
  // kunden ikke har svart. Settes av `helpdesk-csat-reminder`-jobben
  // og hindrer dobbel-påminnelse via `IS NULL`-filter i scheduler.
  remindedAt: timestamp("reminded_at"),
  // Task #2485 — markeres når agenten har fulgt opp en lav-CSAT-sak
  // (≤ 2). Settes automatisk når agenten sender et nytt ikke-internt
  // svar etter at CSAT er besvart, eller manuelt via
  // `POST /api/admin/helpdesk/tickets/:id/csat-followup`. `followUpBy`
  // peker til user-id som gjorde oppfølgingen.
  followUpAt: timestamp("follow_up_at"),
  followUpBy: varchar("follow_up_by"),
}, (t) => [
  uniqueIndex("helpdesk_ticket_csat_ticket_uq").on(t.ticketId),
  index("helpdesk_ticket_csat_tenant_idx").on(t.tenantId, t.answeredAt),
  // Task #2485 — støtter lav-CSAT-widget som filtrerer åpne saker med
  // score ≤ 2 og ingen oppfølging. `followUpAt`-først i indeksen for
  // `IS NULL`-filter (delvis indeks ville vært finest, men ensure*
  // her er begrenset til drizzle-skjemaet).
  index("helpdesk_ticket_csat_tenant_score_followup_idx").on(t.tenantId, t.score, t.followUpAt),
]);

export type HelpdeskTicketCsat = typeof helpdeskTicketCsat.$inferSelect;

export const insertHelpdeskTicketSchema = createInsertSchema(helpdeskTickets).omit({
  id: true, createdAt: true, updatedAt: true, ticketNumber: true,
});
export type InsertHelpdeskTicket = z.infer<typeof insertHelpdeskTicketSchema>;
export type HelpdeskTicket = typeof helpdeskTickets.$inferSelect;
export type HelpdeskTicketMessage = typeof helpdeskTicketMessages.$inferSelect;
export type HelpdeskTicketMacro = typeof helpdeskTicketMacros.$inferSelect;
export type HelpdeskSlaPolicy = typeof helpdeskSlaPolicies.$inferSelect;
export type BusinessHours = typeof businessHours.$inferSelect;
export type BusinessHoliday = typeof businessHolidays.$inferSelect;
export type HelpdeskTicketChannel = typeof helpdeskTicketChannels.$inferSelect;
export type HelpdeskChatSession = typeof helpdeskChatSessions.$inferSelect;

export const HELPDESK_TICKET_STATUSES = ["new","open","pending","awaiting_agent","solved","closed","spam"] as const;
export const HELPDESK_TICKET_PRIORITIES = ["low","normal","high","urgent"] as const;
export const HELPDESK_TICKET_CHANNELS = ["email","sms","web_chat","instagram_dm","facebook_dm","tiktok_dm"] as const;
export const HELPDESK_HANDOFF_REASONS = ["low_confidence","frustration","explicit","manual"] as const;

// Task #2501 — eskalerings-regler. Trigger-typene matcher hva
// `escalation-engine` evaluerer per pass. Actions er en liste av
// `{ type, value }`-objekter (samme stil som macros).
export const HELPDESK_ESCALATION_TRIGGERS = [
  "sla_breach",          // first-response eller resolution due passert
  "negative_csat",       // ≥N CSAT-svar ≤ score-threshold siste X dager
  "high_clv_priority",   // kunde-CLV ≥ threshold → løft prioritet
] as const;

export const helpdeskEscalationRules = pgTable("helpdesk_escalation_rules", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  trigger: text("trigger").notNull(), // se HELPDESK_ESCALATION_TRIGGERS
  config: jsonb("config").notNull().default(sql`'{}'::jsonb`),
  // actions: [{type:"reassign", value:<userId>}, {type:"set_priority", value:"high"}, {type:"notify_email", value:"a@b"}]
  actions: jsonb("actions").notNull().default(sql`'[]'::jsonb`),
  isActive: boolean("is_active").notNull().default(true),
  cooldownMinutes: integer("cooldown_minutes").notNull().default(60),
  lastRunAt: timestamp("last_run_at"),
  createdBy: varchar("created_by"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  index("helpdesk_escalation_rules_tenant_idx").on(t.tenantId, t.isActive),
]);

// Audit-rad pr. utført eskalerings-handling (per ticket × rule). Brukes
// av cooldown-sjekken og som visning i ticket-historikken.
export const helpdeskEscalationEvents = pgTable("helpdesk_escalation_events", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  ruleId: varchar("rule_id").notNull().references(() => helpdeskEscalationRules.id, { onDelete: "cascade" }),
  ticketId: varchar("ticket_id").references(() => helpdeskTickets.id, { onDelete: "cascade" }),
  customerId: varchar("customer_id"),
  trigger: text("trigger").notNull(),
  details: jsonb("details").default(sql`'{}'::jsonb`),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  index("helpdesk_escalation_events_tenant_idx").on(t.tenantId, t.createdAt),
  index("helpdesk_escalation_events_rule_ticket_idx").on(t.ruleId, t.ticketId),
]);

// Task #2501 — chat-widget konfig pr. front (farger, posisjon,
// åpningstider, GDPR-tekster). Hentes uautentisert av widget-loaderen.
export const helpdeskChatWidgetConfigs = pgTable("helpdesk_chat_widget_configs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  frontId: varchar("front_id").notNull(),
  enabled: boolean("enabled").notNull().default(true),
  primaryColor: text("primary_color").notNull().default("#111111"),
  position: text("position").notNull().default("bottom-right"),
  greeting: text("greeting"),
  offlineMessage: text("offline_message"),
  consentText: text("consent_text"),
  showOutsideHours: boolean("show_outside_hours").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("helpdesk_chat_widget_configs_front_uq").on(t.frontId),
  index("helpdesk_chat_widget_configs_tenant_idx").on(t.tenantId),
]);

// Task #2501 — credentials for sosiale DM-kanaler (IG/TikTok). OAuth-
// tokens lagres her. På sikt bør hemmelighetene flyttes til
// `connector_secrets`; for første iterasjon holder vi tabellen lokal
// og enkel slik at onboardings-flyten er én enhet.
export const HELPDESK_SOCIAL_PROVIDERS = ["instagram_dm","facebook_dm","tiktok_dm"] as const;

export const helpdeskChannelCredentials = pgTable("helpdesk_channel_credentials", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  provider: text("provider").notNull(), // se HELPDESK_SOCIAL_PROVIDERS
  externalAccountId: text("external_account_id").notNull(),
  displayName: text("display_name"),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  tokenExpiresAt: timestamp("token_expires_at"),
  webhookVerifyToken: text("webhook_verify_token"),
  config: jsonb("config").default(sql`'{}'::jsonb`),
  isActive: boolean("is_active").notNull().default(true),
  // Task #2805 — `test_mode` lar agenter trene/QA-teste DM-svar uten å
  // ramme ekte kunder: outbound dispatch hopper over Graph/TikTok-kallet
  // og logger payload + svar-objekt i stedet.
  testMode: boolean("test_mode").notNull().default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("helpdesk_channel_credentials_tenant_provider_acct_uq").on(t.tenantId, t.provider, t.externalAccountId),
  index("helpdesk_channel_credentials_provider_idx").on(t.provider),
]);

// Task #2501 — abonnementer for ukentlig kundeservice-rapport pr. e-post.
export const helpdeskReportSubscriptions = pgTable("helpdesk_report_subscriptions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  email: text("email").notNull(),
  enabled: boolean("enabled").notNull().default(true),
  lastSentWeekKey: text("last_sent_week_key"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("helpdesk_report_subs_tenant_email_uq").on(t.tenantId, t.email),
]);

export const insertHelpdeskEscalationRuleSchema = createInsertSchema(helpdeskEscalationRules).omit({
  id: true, createdAt: true, updatedAt: true, lastRunAt: true,
});
export type InsertHelpdeskEscalationRule = z.infer<typeof insertHelpdeskEscalationRuleSchema>;
export type HelpdeskEscalationRule = typeof helpdeskEscalationRules.$inferSelect;
export type HelpdeskEscalationEvent = typeof helpdeskEscalationEvents.$inferSelect;
export type HelpdeskChatWidgetConfig = typeof helpdeskChatWidgetConfigs.$inferSelect;
export type HelpdeskChannelCredential = typeof helpdeskChannelCredentials.$inferSelect;
export type HelpdeskReportSubscription = typeof helpdeskReportSubscriptions.$inferSelect;

// Task #3016 — AI-helpdesk-agent. En rad pr. agent-kjøring på en ticket
// med beslutning, tokens, kost og om saken ble deflekted (lukket uten
// menneske).
export const HELPDESK_AGENT_DECISIONS = [
  "replied",         // Agenten svarte direkte og lukket / pending lukke
  "tool_only",       // Verktøy kjørte men ingen kunde-svar — eskaleres
  "hitl_pending",    // Destruktivt verktøy lagt i godkjennings-kø
  "escalated",       // Sentiment, lav konfidens, KB-gap → menneske
  "skipped",         // Flag av, safe-mode, eller annet kunde-svar er fortsatt menneske
  "error",
] as const;
export type HelpdeskAgentDecision = typeof HELPDESK_AGENT_DECISIONS[number];

export const helpdeskAgentRuns = pgTable("helpdesk_agent_runs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  ticketId: varchar("ticket_id").notNull().references(() => helpdeskTickets.id, { onDelete: "cascade" }),
  decision: text("decision").notNull(), // se HELPDESK_AGENT_DECISIONS
  intent: text("intent"),
  confidence: real("confidence"),
  sentimentBucket: text("sentiment_bucket"), // negativ|noytral|positiv|krever_oppfolging
  toolsInvoked: jsonb("tools_invoked").default(sql`'[]'::jsonb`), // [{tool, ok, hitl}]
  kbHits: integer("kb_hits").notNull().default(0),
  inputTokens: integer("input_tokens").notNull().default(0),
  outputTokens: integer("output_tokens").notNull().default(0),
  costOre: integer("cost_ore").notNull().default(0),
  latencyMs: integer("latency_ms").notNull().default(0),
  deflected: boolean("deflected").notNull().default(false),
  errorMessage: text("error_message"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  index("helpdesk_agent_runs_tenant_idx").on(t.tenantId, t.createdAt),
  index("helpdesk_agent_runs_ticket_idx").on(t.ticketId),
  index("helpdesk_agent_runs_tenant_decision_idx").on(t.tenantId, t.decision, t.createdAt),
]);
export type HelpdeskAgentRun = typeof helpdeskAgentRuns.$inferSelect;

// HITL-kø: destruktive verktøy som venter på menneskelig godkjenning.
export const HELPDESK_AGENT_ACTION_STATUSES = ["pending","approved","rejected","expired","executed"] as const;

export const helpdeskAgentActionsPending = pgTable("helpdesk_agent_actions_pending", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  ticketId: varchar("ticket_id").notNull().references(() => helpdeskTickets.id, { onDelete: "cascade" }),
  runId: varchar("run_id").references(() => helpdeskAgentRuns.id, { onDelete: "set null" }),
  tool: text("tool").notNull(),       // verktøyets registry-key
  reason: text("reason"),              // hvorfor agenten foreslår dette
  input: jsonb("input").notNull(),     // validert tool-input
  preview: text("preview"),            // menneskelig sammendrag til UI
  status: text("status").notNull().default("pending"),
  expiresAt: timestamp("expires_at").notNull(),
  reviewedBy: varchar("reviewed_by"),
  reviewedAt: timestamp("reviewed_at"),
  reviewerComment: text("reviewer_comment"),
  executionResult: jsonb("execution_result"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  index("helpdesk_agent_actions_tenant_status_idx").on(t.tenantId, t.status, t.createdAt),
  index("helpdesk_agent_actions_ticket_idx").on(t.ticketId),
  index("helpdesk_agent_actions_expires_idx").on(t.expiresAt),
]);
export type HelpdeskAgentActionPending = typeof helpdeskAgentActionsPending.$inferSelect;

// KB-gap: loggføres når agenten har søkt og ikke fant noe brukbart.
// Lar admin se hva som mangler i kunnskapsbasen.
// Task #3085 — resolvedAt/resolvedArticleId setter hullet som lukket når admin
// lager en KB-artikkel direkte fra gap-raden.
export const helpdeskKbGaps = pgTable("helpdesk_kb_gaps", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  ticketId: varchar("ticket_id").references(() => helpdeskTickets.id, { onDelete: "set null" }),
  query: text("query").notNull(),
  intent: text("intent"),
  occurrences: integer("occurrences").notNull().default(1),
  lastSeenAt: timestamp("last_seen_at").defaultNow().notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  resolvedAt: timestamp("resolved_at"),
  resolvedArticleId: varchar("resolved_article_id").references(() => helpdeskKbArticles.id, { onDelete: "set null" }),
}, (t) => [
  uniqueIndex("helpdesk_kb_gaps_tenant_query_uq").on(t.tenantId, t.query),
  index("helpdesk_kb_gaps_tenant_last_seen_idx").on(t.tenantId, t.lastSeenAt),
  index("helpdesk_kb_gaps_resolved_idx").on(t.tenantId, t.resolvedAt),
]);
export type HelpdeskKbGap = typeof helpdeskKbGaps.$inferSelect;

// Task #3024 — Budsjett-terskel pr. tenant for kost-per-ticket fra
// AI-helpdesk-agenten. Når aggregert kost / ticket over `windowDays`
// overstiger `costPerTicketThresholdOre`, sender `driftsko-alerts`-
// skanneren et "helpdesk_agent_cost_per_ticket_high"-varsel.
//
// Tabellen er bevisst enkel (én rad pr. tenant) — terskelen styres av
// tenant-admin, mens varslings-kanalene arver fra globale driftsko-
// innstillinger (samme mottakerlister som andre varsler).
export const helpdeskAgentBudgets = pgTable("helpdesk_agent_budgets", {
  tenantId: varchar("tenant_id").primaryKey().references(() => tenants.id, { onDelete: "cascade" }),
  enabled: boolean("enabled").notNull().default(true),
  costPerTicketThresholdOre: integer("cost_per_ticket_threshold_ore").notNull().default(500),
  windowDays: integer("window_days").notNull().default(7),
  minTicketsForAlert: integer("min_tickets_for_alert").notNull().default(20),
  updatedBy: varchar("updated_by"),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});
export type HelpdeskAgentBudget = typeof helpdeskAgentBudgets.$inferSelect;
export const insertHelpdeskAgentBudgetSchema = createInsertSchema(helpdeskAgentBudgets).omit({
  createdAt: true, updatedAt: true,
});
export type InsertHelpdeskAgentBudget = z.infer<typeof insertHelpdeskAgentBudgetSchema>;

// Task #3073 — Tenant-admin-definerte mottakere for budsjett-alarmer fra
// AI-helpdesk-agenten. Én rad pr. adresse (e-post eller SMS). Alarmen
// `helpdesk_agent_cost_per_ticket_high` sender til disse i tillegg til
// globale driftsko-mottakere. `enabled=false` er soft opt-out uten å
// slette raden. `quiet_hours_start`/`quiet_hours_end` er HH:MM-strenger
// (f.eks. "22:00"/"07:00"); alarm hoppes over for denne mottakeren i
// stilletiden. NULL = ingen stilletid.
export const helpdeskAgentAlertRecipients = pgTable("helpdesk_agent_alert_recipients", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  channel: text("channel").notNull(), // 'email' | 'sms'
  address: text("address").notNull(),
  enabled: boolean("enabled").notNull().default(true),
  quietHoursStart: text("quiet_hours_start"),
  quietHoursEnd: text("quiet_hours_end"),
  createdBy: varchar("created_by"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  index("helpdesk_agent_alert_recipients_tenant_idx").on(t.tenantId, t.channel),
]);
export type HelpdeskAgentAlertRecipient = typeof helpdeskAgentAlertRecipients.$inferSelect;
export const insertHelpdeskAgentAlertRecipientSchema = createInsertSchema(helpdeskAgentAlertRecipients).omit({
  id: true, createdAt: true,
});
export type InsertHelpdeskAgentAlertRecipient = z.infer<typeof insertHelpdeskAgentAlertRecipientSchema>;
