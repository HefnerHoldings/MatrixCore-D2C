// Task #1891 — Innboks P1: Tråd- og sak-modell.
//
// `support_threads` — én rad per sak (kunde + emne + kanal-kontekst).
// `support_messages` — meldinger i tråden (in/out, knyttet til
// `communication_logs.id` for utgående utsendinger).
// `support_thread_notes` — interne notater (kun synlig for agenter).
//
// Bootstrap-migrasjonen i `support-threads-bootstrap.ts` leser de siste
// 90 dager med `communication_logs` og oppretter én tråd per
// (recipientAddress + kalender-dag + relatedEntityId). Den er idempotent
// via `automation_runs` (kind='support_threads_bootstrap').

import { sql } from "drizzle-orm";
import { pgTable, text, varchar, timestamp, index, jsonb, primaryKey } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import { customers } from "./orders";
import { communicationLogs } from "./system";
import { users } from "./core";

// ---------------------------------------------------------------------
// support_threads — én sak per kunde + emne + kanal-kontekst.
// ---------------------------------------------------------------------
export const supportThreads = pgTable("support_threads", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  frontId: varchar("front_id"),
  // Kobling til kunde — nullable + ON DELETE SET NULL fordi vi støtter
  // saker fra ukjente avsendere; sletting av kunde skal ikke ta tråden.
  customerId: varchar("customer_id").references(() => customers.id, { onDelete: "set null" }),
  channel: text("channel").notNull(),
  subject: text("subject"),
  // 'open' | 'pending' | 'resolved' | 'closed'
  status: text("status").notNull().default("open"),
  // 'low' | 'normal' | 'high' | 'urgent'
  priority: text("priority").notNull().default("normal"),
  // Matcher inbox_sla_configs.category (default, frakt, refusjon, ...)
  slaCategory: text("sla_category").notNull().default("default"),
  firstResponseAt: timestamp("first_response_at"),
  resolvedAt: timestamp("resolved_at"),
  lastCustomerMessageAt: timestamp("last_customer_message_at"),
  lastAgentMessageAt: timestamp("last_agent_message_at"),
  assignedTo: varchar("assigned_to").references(() => users.id, { onDelete: "set null" }),
  // Frittstående metadata: csat-token + expiresAt (lagres for idempotens
  // ved re-close), bootstrap-flag, AI-kategori (P2).
  metadata: jsonb("metadata").default(sql`'{}'::jsonb`).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("support_threads_status_front_idx").on(table.status, table.frontId),
  index("support_threads_customer_idx").on(table.customerId),
  index("support_threads_assigned_status_idx").on(table.assignedTo, table.status),
  index("support_threads_last_customer_msg_idx").on(table.lastCustomerMessageAt),
  index("support_threads_sla_cat_idx").on(table.slaCategory),
]);

export const insertSupportThreadSchema = createInsertSchema(supportThreads).omit({
  id: true,
  createdAt: true,
});
export type InsertSupportThread = z.infer<typeof insertSupportThreadSchema>;
export type SupportThread = typeof supportThreads.$inferSelect;

// ---------------------------------------------------------------------
// support_messages — meldinger (in/out) i en tråd.
// ---------------------------------------------------------------------
export const supportMessages = pgTable("support_messages", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  // CASCADE: når tråden slettes, slett meldingene med.
  threadId: varchar("thread_id").notNull().references(() => supportThreads.id, { onDelete: "cascade" }),
  // 'in' = fra kunde, 'out' = fra agent / system.
  direction: text("direction").notNull(),
  channel: text("channel").notNull(),
  body: text("body").notNull(),
  sender: text("sender"),
  // Kobling til den utgående utsendingen i communication_logs. SET NULL
  // ved sletting så historisk kontekst ikke tar tråden med seg.
  communicationLogId: varchar("communication_log_id").references(() => communicationLogs.id, { onDelete: "set null" }),
  metadata: jsonb("metadata").default(sql`'{}'::jsonb`).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("support_messages_thread_idx").on(table.threadId, table.createdAt),
  index("support_messages_log_idx").on(table.communicationLogId),
]);

export const insertSupportMessageSchema = createInsertSchema(supportMessages).omit({
  id: true,
  createdAt: true,
});
export type InsertSupportMessage = z.infer<typeof insertSupportMessageSchema>;
export type SupportMessage = typeof supportMessages.$inferSelect;

// ---------------------------------------------------------------------
// support_thread_notes — interne notater (kun synlig for agenter).
// ---------------------------------------------------------------------
export const supportThreadNotes = pgTable("support_thread_notes", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  threadId: varchar("thread_id").notNull().references(() => supportThreads.id, { onDelete: "cascade" }),
  authorId: varchar("author_id"),
  authorName: text("author_name"),
  body: text("body").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("support_thread_notes_thread_idx").on(table.threadId, table.createdAt),
]);

export const insertSupportThreadNoteSchema = createInsertSchema(supportThreadNotes).omit({
  id: true,
  createdAt: true,
});
export type InsertSupportThreadNote = z.infer<typeof insertSupportThreadNoteSchema>;
export type SupportThreadNote = typeof supportThreadNotes.$inferSelect;

// ---------------------------------------------------------------------
// Task #1893 — support_thread_presence:
// Hvilke admin-brukere har tråden åpen akkurat nå (heartbeat <= 60s).
// Brukes til kollisjons-deteksjon i SakDetaljDrawer ("Kari ser også på
// denne saken"). PK = (threadId, userId) for naturlig upsert.
// ---------------------------------------------------------------------
export const supportThreadPresence = pgTable("support_thread_presence", {
  threadId: varchar("thread_id").notNull().references(() => supportThreads.id, { onDelete: "cascade" }),
  userId: varchar("user_id").notNull(),
  userName: text("user_name"),
  lastSeenAt: timestamp("last_seen_at").defaultNow().notNull(),
  // Task #1893 — Typing-indikator: agenten har en aktiv compose i input.
  // Refreshes via heartbeat med body {typing:true}; klient skal nullstille
  // til false når input mister fokus eller blir tomt.
  typing: text("typing").notNull().default("false"),
  typingUpdatedAt: timestamp("typing_updated_at"),
}, (table) => [
  primaryKey({ columns: [table.threadId, table.userId], name: "support_thread_presence_pk" }),
  index("support_thread_presence_seen_idx").on(table.lastSeenAt),
]);

export type SupportThreadPresence = typeof supportThreadPresence.$inferSelect;

// ---------------------------------------------------------------------
// Task #1915 — support_thread_reads:
// Per-bruker "lest"-markør for tråder. Brukes til å skille mellom
// «agent har sett tråden» (markøren her) og «agent har svart»
// (lastAgentMessageAt). Innboks-listas unread-heuristikk slutter å
// høyligghere når kalleren har en lastReadAt nyere enn
// lastCustomerMessageAt. Setter status er IKKE en bivirkning av å
// markere lest — kun denne tabellen oppdateres.
// PK = (threadId, userId) for naturlig upsert.
// ---------------------------------------------------------------------
export const supportThreadReads = pgTable("support_thread_reads", {
  threadId: varchar("thread_id").notNull().references(() => supportThreads.id, { onDelete: "cascade" }),
  userId: varchar("user_id").notNull(),
  lastReadAt: timestamp("last_read_at").defaultNow().notNull(),
}, (table) => [
  primaryKey({ columns: [table.threadId, table.userId], name: "support_thread_reads_pk" }),
  index("support_thread_reads_user_idx").on(table.userId, table.lastReadAt),
]);

export type SupportThreadRead = typeof supportThreadReads.$inferSelect;
