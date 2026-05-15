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
  published: boolean("published").notNull().default(false),
  usageCount: integer("usage_count").notNull().default(0),
  createdBy: varchar("created_by"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("helpdesk_kb_articles_tenant_slug_uq").on(t.tenantId, t.slug),
  index("helpdesk_kb_articles_tenant_pub_idx").on(t.tenantId, t.published),
]);

export const insertHelpdeskKbArticleSchema = createInsertSchema(helpdeskKbArticles).omit({
  id: true, createdAt: true, updatedAt: true, usageCount: true,
});
export type InsertHelpdeskKbArticle = z.infer<typeof insertHelpdeskKbArticleSchema>;
export type HelpdeskKbArticle = typeof helpdeskKbArticles.$inferSelect;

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
}, (t) => [
  uniqueIndex("helpdesk_ticket_csat_ticket_uq").on(t.ticketId),
  index("helpdesk_ticket_csat_tenant_idx").on(t.tenantId, t.answeredAt),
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
export const HELPDESK_TICKET_CHANNELS = ["email","sms","web_chat","instagram_dm","tiktok_dm"] as const;
export const HELPDESK_HANDOFF_REASONS = ["low_confidence","frustration","explicit","manual"] as const;
