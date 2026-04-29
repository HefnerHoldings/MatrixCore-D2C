// Admin "mock-page → real data" tables — Task #337.
//
// Hver av de syv admin-sidene som tidligere bare renderte hardkodede
// arrays får nå en faktisk DB-modell og CRUD-endepunkt. Tabellene er
// scoped på `front_id` slik resten av plattformen er bygget — null
// betyr global / system-default.
import { sql } from "drizzle-orm";
import { pgTable, text, varchar, timestamp, boolean, integer, index, jsonb } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

// ---------------------------------------------------------------------
// 1. Lojalitetsprogram — programmer + belønninger + medlems-saldoer.
// ---------------------------------------------------------------------
export const loyaltyPrograms = pgTable("loyalty_programs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  frontId: varchar("front_id"),
  name: text("name").notNull(),
  description: text("description"),
  pointsPerNok: integer("points_per_nok").notNull().default(10),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("loyalty_programs_front_idx").on(table.frontId),
]);

export const insertLoyaltyProgramSchema = createInsertSchema(loyaltyPrograms).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertLoyaltyProgram = z.infer<typeof insertLoyaltyProgramSchema>;
export type LoyaltyProgram = typeof loyaltyPrograms.$inferSelect;

export const loyaltyRewards = pgTable("loyalty_rewards", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  programId: varchar("program_id").notNull(),
  name: text("name").notNull(),
  kind: text("kind").notNull().default("coupon"),
  pointsCost: integer("points_cost").notNull().default(0),
  valueText: text("value_text"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("loyalty_rewards_program_idx").on(table.programId),
]);

export const insertLoyaltyRewardSchema = createInsertSchema(loyaltyRewards).omit({
  id: true,
  createdAt: true,
});
export type InsertLoyaltyReward = z.infer<typeof insertLoyaltyRewardSchema>;
export type LoyaltyReward = typeof loyaltyRewards.$inferSelect;

export const loyaltyMemberBalances = pgTable("loyalty_member_balances", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  programId: varchar("program_id").notNull(),
  customerId: varchar("customer_id").notNull(),
  pointsBalance: integer("points_balance").notNull().default(0),
  lifetimePoints: integer("lifetime_points").notNull().default(0),
  tier: text("tier"),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("loyalty_balances_program_customer_idx").on(table.programId, table.customerId),
]);

export const insertLoyaltyMemberBalanceSchema = createInsertSchema(loyaltyMemberBalances).omit({
  id: true,
  updatedAt: true,
});
export type InsertLoyaltyMemberBalance = z.infer<typeof insertLoyaltyMemberBalanceSchema>;
export type LoyaltyMemberBalance = typeof loyaltyMemberBalances.$inferSelect;

// ---------------------------------------------------------------------
// 2. InnholdsAutomatikk — content_pipelines.
// ---------------------------------------------------------------------
export const contentPipelines = pgTable("content_pipelines", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  frontId: varchar("front_id"),
  name: text("name").notNull(),
  trigger: text("trigger").notNull(),
  model: text("model").notNull().default("Sonnet"),
  autoPublish: boolean("auto_publish").notNull().default(false),
  status: text("status").notNull().default("active"),
  settings: jsonb("settings").notNull().default(sql`'{}'::jsonb`),
  runCount7d: integer("run_count_7d").notNull().default(0),
  approvalRate: integer("approval_rate").notNull().default(0),
  lastRunAt: timestamp("last_run_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("content_pipelines_front_idx").on(table.frontId),
  index("content_pipelines_status_idx").on(table.status),
]);

export const insertContentPipelineSchema = createInsertSchema(contentPipelines).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  lastRunAt: true,
});
export type InsertContentPipeline = z.infer<typeof insertContentPipelineSchema>;
export type ContentPipeline = typeof contentPipelines.$inferSelect;

// ---------------------------------------------------------------------
// 3. SMS-flows — sms_flows + sms_flow_steps.
// ---------------------------------------------------------------------
export const smsFlows = pgTable("sms_flows", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  frontId: varchar("front_id"),
  name: text("name").notNull(),
  trigger: text("trigger").notNull(),
  description: text("description"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("sms_flows_front_idx").on(table.frontId),
]);

export const insertSmsFlowSchema = createInsertSchema(smsFlows).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertSmsFlow = z.infer<typeof insertSmsFlowSchema>;
export type SmsFlow = typeof smsFlows.$inferSelect;

export const smsFlowSteps = pgTable("sms_flow_steps", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  flowId: varchar("flow_id").notNull(),
  stepOrder: integer("step_order").notNull().default(0),
  delayMinutes: integer("delay_minutes").notNull().default(0),
  message: text("message").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("sms_flow_steps_flow_idx").on(table.flowId, table.stepOrder),
]);

export const insertSmsFlowStepSchema = createInsertSchema(smsFlowSteps).omit({
  id: true,
  createdAt: true,
});
export type InsertSmsFlowStep = z.infer<typeof insertSmsFlowStepSchema>;
export type SmsFlowStep = typeof smsFlowSteps.$inferSelect;

// ---------------------------------------------------------------------
// 4. RapportBygger — report_definitions (separate fra AI-genererte
//    `reports`-tabellen i routes/reports.ts).
// ---------------------------------------------------------------------
export const reportDefinitions = pgTable("report_definitions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  frontId: varchar("front_id"),
  name: text("name").notNull(),
  dataSource: text("data_source").notNull().default("orders"),
  visualization: text("visualization").notNull().default("line"),
  filters: jsonb("filters").notNull().default(sql`'{}'::jsonb`),
  schedule: text("schedule"),
  recipients: text("recipients").array().notNull().default(sql`ARRAY[]::text[]`),
  format: text("format").notNull().default("pdf"),
  lastSentAt: timestamp("last_sent_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("report_definitions_front_idx").on(table.frontId),
]);

export const insertReportDefinitionSchema = createInsertSchema(reportDefinitions).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  lastSentAt: true,
});
export type InsertReportDefinition = z.infer<typeof insertReportDefinitionSchema>;
export type ReportDefinition = typeof reportDefinitions.$inferSelect;

// ---------------------------------------------------------------------
// 5. Gavekort — gift_card_designs (selve gift_cards-tabellen er ute av
//    scope, men design-malene + verdier kan administreres her).
// ---------------------------------------------------------------------
export const giftCardDesigns = pgTable("gift_card_designs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  frontId: varchar("front_id"),
  name: text("name").notNull(),
  gradient: text("gradient").notNull(),
  isDefault: boolean("is_default").notNull().default(false),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("gift_card_designs_front_idx").on(table.frontId),
]);

export const insertGiftCardDesignSchema = createInsertSchema(giftCardDesigns).omit({
  id: true,
  createdAt: true,
});
export type InsertGiftCardDesign = z.infer<typeof insertGiftCardDesignSchema>;
export type GiftCardDesign = typeof giftCardDesigns.$inferSelect;

// ---------------------------------------------------------------------
// 6. RabattSkaper — discount_definitions.
// ---------------------------------------------------------------------
export const discountDefinitions = pgTable("discount_definitions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  frontId: varchar("front_id"),
  code: text("code").notNull(),
  kind: text("kind").notNull().default("percent"),
  value: text("value").notNull(),
  minPurchase: integer("min_purchase"),
  maxUsesTotal: integer("max_uses_total"),
  maxUsesPerCustomer: integer("max_uses_per_customer"),
  validFrom: timestamp("valid_from"),
  validUntil: timestamp("valid_until"),
  audience: text("audience").notNull().default("all"),
  channels: text("channels").array().notNull().default(sql`ARRAY[]::text[]`),
  stackable: boolean("stackable").notNull().default(false),
  isActive: boolean("is_active").notNull().default(true),
  usageCount: integer("usage_count").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("discount_definitions_front_idx").on(table.frontId),
  index("discount_definitions_code_idx").on(table.code),
]);

export const insertDiscountDefinitionSchema = createInsertSchema(discountDefinitions).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  usageCount: true,
});
export type InsertDiscountDefinition = z.infer<typeof insertDiscountDefinitionSchema>;
export type DiscountDefinition = typeof discountDefinitions.$inferSelect;

// ---------------------------------------------------------------------
// 7. KildeDetalj — source_health_checks (per ekstern kilde / kobling).
// ---------------------------------------------------------------------
export const sourceHealthChecks = pgTable("source_health_checks", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  sourceId: varchar("source_id").notNull(),
  label: text("label").notNull(),
  status: text("status").notNull().default("ok"),
  note: text("note"),
  lastRunAt: timestamp("last_run_at").defaultNow().notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("source_health_checks_source_idx").on(table.sourceId),
]);

export const insertSourceHealthCheckSchema = createInsertSchema(sourceHealthChecks).omit({
  id: true,
  createdAt: true,
});
export type InsertSourceHealthCheck = z.infer<typeof insertSourceHealthCheckSchema>;
export type SourceHealthCheck = typeof sourceHealthChecks.$inferSelect;

// ---------------------------------------------------------------------
// 8. Sporings-snippets — snippet_definitions (Task #394).
// Tredjeparts-piksler / tag-koder som injiseres på frontend basert på
// host. `front_id` null = global / alle fronter.
// ---------------------------------------------------------------------
export const snippetDefinitions = pgTable("snippet_definitions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  frontId: varchar("front_id"),
  name: text("name").notNull(),
  provider: text("provider").notNull().default("custom"),
  location: text("location").notNull().default("head_end"),
  payload: text("payload").notNull(),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("snippet_definitions_front_idx").on(table.frontId),
  index("snippet_definitions_active_idx").on(table.isActive),
]);

export const SNIPPET_PROVIDERS = ["meta", "ga4", "gtm", "tiktok", "linkedin", "pinterest", "snapchat", "klaviyo", "custom"] as const;
export const SNIPPET_LOCATIONS = ["head_start", "head_end", "body_start", "body_end"] as const;

export const insertSnippetDefinitionSchema = createInsertSchema(snippetDefinitions, {
  provider: z.enum(SNIPPET_PROVIDERS),
  location: z.enum(SNIPPET_LOCATIONS),
  name: z.string().min(1, "Navn må fylles ut"),
  payload: z.string().min(1, "Payload må fylles ut"),
}).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertSnippetDefinition = z.infer<typeof insertSnippetDefinitionSchema>;
export type SnippetDefinition = typeof snippetDefinitions.$inferSelect;
