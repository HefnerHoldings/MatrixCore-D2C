import { pgTable, varchar, text, integer, timestamp, jsonb, index } from "drizzle-orm/pg-core";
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

export type LexiProactiveAlert = typeof lexiProactiveAlerts.$inferSelect;
export type LexiAlertMute = typeof lexiAlertMute.$inferSelect;
