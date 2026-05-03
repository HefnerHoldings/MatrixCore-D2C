// Task #783 — Funksjons-bryter 2.0.
//
// Enhetlig bryter-system som dekker storefront, admin-hubs og admin-sider.
// Eksisterende `front_feature_flags` (Task #487) lever videre uendret for
// bakoverkompatibilitet — denne tabellen er additivt, ny "scope=front"-
// toggling vil leve i `feature_toggles` mens gamle storefront-rader
// fortsatt leses av `services/front-features.ts`.
//
// Modes:
//   - on       → alltid på
//   - off      → alltid av
//   - rollout  → deterministisk hash(visitorId/userId) % 100 < rolloutPercent
//   - test     → kun for testbrukere (sjekk session.user.id ∈ testUserIds)
//
// "requires_setup_keys" lar vi UI-laget vise "krever oppsett"-warning og
// blokkere on/rollout/test inntil setup-stegene er gjort.
import { sql } from "drizzle-orm";
import { pgTable, text, varchar, timestamp, integer, index, uniqueIndex } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

export const FEATURE_TOGGLE_SCOPES = ["platform", "front", "admin_module", "admin_page"] as const;
export type FeatureToggleScope = typeof FEATURE_TOGGLE_SCOPES[number];

export const FEATURE_TOGGLE_MODES = ["on", "off", "rollout", "test"] as const;
export type FeatureToggleMode = typeof FEATURE_TOGGLE_MODES[number];

export const featureToggles = pgTable("feature_toggles", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  scope: text("scope").notNull(),
  // null for scope=platform; ellers front-id / hub-id / side-id
  targetId: varchar("target_id"),
  key: text("key").notNull(),
  mode: text("mode").notNull().default("off"),
  rolloutPercent: integer("rollout_percent").notNull().default(0),
  targetSegments: text("target_segments").array().notNull().default(sql`ARRAY[]::text[]`),
  testUserIds: text("test_user_ids").array().notNull().default(sql`ARRAY[]::text[]`),
  testCustomerIds: text("test_customer_ids").array().notNull().default(sql`ARRAY[]::text[]`),
  requiresSetupKeys: text("requires_setup_keys").array().notNull().default(sql`ARRAY[]::text[]`),
  disabledMessage: text("disabled_message"),
  updatedBy: varchar("updated_by"),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("feature_toggles_scope_target_key_uq").on(table.scope, table.targetId, table.key),
  index("feature_toggles_scope_idx").on(table.scope),
  index("feature_toggles_key_idx").on(table.key),
]);

export const insertFeatureToggleSchema = createInsertSchema(featureToggles).omit({
  id: true,
  updatedAt: true,
});
export type InsertFeatureToggle = z.infer<typeof insertFeatureToggleSchema>;
export type FeatureToggle = typeof featureToggles.$inferSelect;

// Audit-strøm — én rad per endring (samme mønster som
// `front_feature_flag_events` fra Task #708).
export const featureToggleEvents = pgTable("feature_toggle_events", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  scope: text("scope").notNull(),
  targetId: varchar("target_id"),
  key: text("key").notNull(),
  fromMode: text("from_mode").notNull(),
  toMode: text("to_mode").notNull(),
  fromRolloutPercent: integer("from_rollout_percent"),
  toRolloutPercent: integer("to_rollout_percent"),
  presetId: text("preset_id"),
  actorId: varchar("actor_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("feature_toggle_events_scope_key_idx").on(table.scope, table.key),
  index("feature_toggle_events_target_idx").on(table.targetId),
  index("feature_toggle_events_created_idx").on(table.createdAt),
]);

export const insertFeatureToggleEventSchema = createInsertSchema(featureToggleEvents).omit({
  id: true,
  createdAt: true,
});
export type InsertFeatureToggleEvent = z.infer<typeof insertFeatureToggleEventSchema>;
export type FeatureToggleEvent = typeof featureToggleEvents.$inferSelect;
