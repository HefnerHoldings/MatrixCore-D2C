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
}, (table) => [
  index("customer_notes_customer_idx").on(table.customerId, table.pinned, table.createdAt),
]);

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
