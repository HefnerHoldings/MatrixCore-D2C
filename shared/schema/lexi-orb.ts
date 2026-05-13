import { pgTable, varchar, text, integer, timestamp, jsonb, index, uniqueIndex, boolean, date } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export const lexiProactiveAlerts = pgTable("lexi_proactive_alerts", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull(),
  eventType: varchar("event_type", { length: 80 }).notNull(),
  title: text("title").notNull(),
  body: text("body").notNull(),
  priority: integer("priority").notNull().default(3),
  severity: varchar("severity", { length: 16 }).notNull().default("info"),
  entityType: varchar("entity_type", { length: 64 }),
  entityId: varchar("entity_id"),
  navigatePath: text("navigate_path"),
  payload: jsonb("payload").default({}).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  dismissedAt: timestamp("dismissed_at"),
}, (table) => [
  index("lexi_alerts_user_idx").on(table.userId),
  index("lexi_alerts_created_idx").on(table.createdAt),
]);

export const lexiAlertMute = pgTable("lexi_alert_mute", {
  userId: varchar("user_id").primaryKey(),
  mutedUntil: timestamp("muted_until").notNull(),
});

// Task #2184 — audit-tabell for alle Lexi-skill-kall.
// Lifecycle: pending (preparert, venter på "bekreft") → confirmed (utført OK)
//            | rejected (avbrutt av bruker) | failed (feilet ved utførelse)
//            | expired (token utløpt uten bekreftelse, ryddet av cron/lazy).
// `beforeState` og `afterState` lagres som JSONB-snapshots så vi kan
// rulle tilbake/forklare hva som faktisk endret seg.
export const lexiSkillInvocations = pgTable("lexi_skill_invocations", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull(),
  skillId: varchar("skill_id", { length: 80 }).notNull(),
  status: varchar("status", { length: 20 }).notNull().default("pending"),
  dangerLevel: varchar("danger_level", { length: 16 }).notNull().default("safe"),
  params: jsonb("params").default({}).notNull(),
  beforeState: jsonb("before_state"),
  afterState: jsonb("after_state"),
  result: jsonb("result"),
  errorMessage: text("error_message"),
  confirmationToken: varchar("confirmation_token", { length: 64 }),
  expiresAt: timestamp("expires_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  executedAt: timestamp("executed_at"),
}, (table) => [
  index("lexi_skill_user_idx").on(table.userId),
  index("lexi_skill_created_idx").on(table.createdAt),
  index("lexi_skill_token_idx").on(table.confirmationToken),
]);

// Task #2184 fase 9 — per-bruker, per-skill, per-time bucket.
// Maks N kall per skill per time. Egen bucket per "hour-key" (YYYYMMDDHH).
export const lexiSkillRateLimits = pgTable("lexi_skill_rate_limits", {
  userId: varchar("user_id").notNull(),
  skillId: varchar("skill_id", { length: 80 }).notNull(),
  hourBucket: varchar("hour_bucket", { length: 12 }).notNull(),
  count: integer("count").notNull().default(0),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("lexi_rl_pk_idx").on(table.userId, table.skillId, table.hourBucket),
]);

// Task #2184 fase 9 — cost-meter for OpenAI-kall (chat + tts + transkribering).
// En rad per dag per bruker. Beløp i øre (NOK x100).
export const lexiAiCosts = pgTable("lexi_ai_costs", {
  userId: varchar("user_id").notNull(),
  day: date("day").notNull(),
  model: varchar("model", { length: 64 }).notNull().default("gpt-4o-mini"),
  inputTokens: integer("input_tokens").notNull().default(0),
  outputTokens: integer("output_tokens").notNull().default(0),
  audioSeconds: integer("audio_seconds").notNull().default(0),
  costOre: integer("cost_ore").notNull().default(0),
  callCount: integer("call_count").notNull().default(0),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("lexi_cost_pk_idx").on(table.userId, table.day, table.model),
]);

export type LexiProactiveAlert = typeof lexiProactiveAlerts.$inferSelect;
export type LexiAlertMute = typeof lexiAlertMute.$inferSelect;
export type LexiSkillInvocation = typeof lexiSkillInvocations.$inferSelect;
export type LexiSkillRateLimit = typeof lexiSkillRateLimits.$inferSelect;
export type LexiAiCost = typeof lexiAiCosts.$inferSelect;
