// Admin "mock-page → real data" tables — Task #337.
//
// Hver av de syv admin-sidene som tidligere bare renderte hardkodede
// arrays får nå en faktisk DB-modell og CRUD-endepunkt. Tabellene er
// scoped på `front_id` slik resten av plattformen er bygget — null
// betyr global / system-default.
import { sql } from "drizzle-orm";
import { pgTable, text, varchar, timestamp, boolean, integer, index, uniqueIndex, jsonb, real } from "drizzle-orm/pg-core";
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
  pointsPerNok: integer("points_per_nok").notNull().default(1),
  // Task #749 — innløsning og opptjenings-defaults per program.
  // 100 poeng = 10 kr ⇒ 10 øre per poeng (1:10-forhold). Maks-trekk
  // begrenser hvor mye av ordreverdien (i prosent) som kan dekkes med
  // poeng, og expiryMonths styrer 24-måneders inaktivitets-jobben.
  redeemValueOrePerPoint: integer("redeem_value_ore_per_point").notNull().default(10),
  maxRedeemPct: integer("max_redeem_pct").notNull().default(50),
  expiryMonths: integer("expiry_months").notNull().default(24),
  reviewPoints: integer("review_points").notNull().default(50),
  videoReviewPoints: integer("video_review_points").notNull().default(200),
  referralPoints: integer("referral_points").notNull().default(500),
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
  // Task #2189 — dual-mode per pipeline: 'ai_first' lar Autopilot publisere
  // automatisk over kvalitets-terskelen og bare flagger avvik til menneske;
  // 'human_first' (default) sender alle utkast til review-køen.
  publishMode: text("publish_mode").notNull().default("human_first"),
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
  recipients: text("recipients").array().notNull().default(sql`'{}'::text[]`),
  format: text("format").notNull().default("pdf"),
  isActive: boolean("is_active").notNull().default(true),
  nextRunAt: timestamp("next_run_at"),
  lastSentAt: timestamp("last_sent_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("report_definitions_front_idx").on(table.frontId),
  index("report_definitions_next_run_idx").on(table.nextRunAt),
]);

export const insertReportDefinitionSchema = createInsertSchema(reportDefinitions).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  lastSentAt: true,
  nextRunAt: true,
});
export type InsertReportDefinition = z.infer<typeof insertReportDefinitionSchema>;
export type ReportDefinition = typeof reportDefinitions.$inferSelect;

// ---------------------------------------------------------------------
// 4b. Automation runs — kjøre-historikk for SMS-flows, content
//     pipelines, report definitions og automation flows. Brukes til å
//     bygge ærlige status-pills i admin-UI og varsle ved feil.
// ---------------------------------------------------------------------
export const automationRuns = pgTable("automation_runs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  // 'sms_flow' | 'content_pipeline' | 'report_definition' | 'automation_flow' | 'ai_pulse' | 'daily_night_report' | 'fulfillment_split_retry'
  kind: text("kind").notNull(),
  // Foreign id fra tilhørende tabell (smsFlows.id, contentPipelines.id osv.).
  referenceId: varchar("reference_id").notNull(),
  frontId: varchar("front_id"),
  // 'running' | 'pending' | 'completed' | 'failed' | 'skipped'
  status: text("status").notNull().default("running"),
  errorMessage: text("error_message"),
  details: jsonb("details").notNull().default(sql`'{}'::jsonb`),
  // Task #2986 — deduplikerings-nøkkel for intensjons-rader som blir plukket
  // opp av en kompenserende jobb (f.eks. utsatt fulfillment-splitt etter at
  // checkout-flyten valgte å committe ordren i stedet for å rulle den
  // tilbake). Partial unique på (kind, idempotency_key) sikrer at vi ikke
  // skriver duplikate intensjons-rader uavhengig av status. NULL = ikke i
  // bruk (eksisterende kjøre-historikk berøres ikke).
  idempotencyKey: text("idempotency_key"),
  startedAt: timestamp("started_at").defaultNow().notNull(),
  finishedAt: timestamp("finished_at"),
}, (table) => [
  index("automation_runs_kind_ref_idx").on(table.kind, table.referenceId, table.startedAt),
  index("automation_runs_front_idx").on(table.frontId),
  // Task #2986 — partiell unique så bare rader med en faktisk nøkkel deduppes.
  uniqueIndex("automation_runs_kind_idem_uq")
    .on(table.kind, table.idempotencyKey)
    .where(sql`idempotency_key IS NOT NULL`),
  // Task #2986 — jobben som plukker opp utsatte splitter må kunne finne
  // "pending"-rader raskt uten å lese hele tabellen.
  index("automation_runs_kind_status_idx").on(table.kind, table.status),
]);

export const insertAutomationRunSchema = createInsertSchema(automationRuns).omit({
  id: true,
  startedAt: true,
  finishedAt: true,
});
export type InsertAutomationRun = z.infer<typeof insertAutomationRunSchema>;
export type AutomationRun = typeof automationRuns.$inferSelect;

// ---------------------------------------------------------------------
// 4c. Automation flows — visuell flow-bygger (AutomatiseringsBygger).
//     Lagrer noder, kanter og triggere som JSON. Kjøres av
//     `automation-flows-runner` når trigger matcher.
// ---------------------------------------------------------------------
export const automationFlows = pgTable("automation_flows", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  frontId: varchar("front_id"),
  name: text("name").notNull(),
  description: text("description"),
  // Trigger-type: 'order_created' | 'cart_abandoned' | 'review_received' | 'manual'
  trigger: text("trigger").notNull().default("manual"),
  // Visuell flow-graf: { nodes: Array<{id,type,navn,...}>, edges: Array<{from,to,branch?}> }
  nodes: jsonb("nodes").notNull().default(sql`'[]'::jsonb`),
  edges: jsonb("edges").notNull().default(sql`'[]'::jsonb`),
  // Frittstående konfig: stats, ai-anbefalinger, kanaler-status osv.
  settings: jsonb("settings").notNull().default(sql`'{}'::jsonb`),
  isActive: boolean("is_active").notNull().default(false),
  lastRunAt: timestamp("last_run_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("automation_flows_front_idx").on(table.frontId),
  index("automation_flows_active_idx").on(table.isActive),
]);

export const insertAutomationFlowSchema = createInsertSchema(automationFlows).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  lastRunAt: true,
});
export type InsertAutomationFlow = z.infer<typeof insertAutomationFlowSchema>;
export type AutomationFlow = typeof automationFlows.$inferSelect;

// ---------------------------------------------------------------------
// 4d. Automation pending steps — Task #656.
//     Når en flow-graf treffer en `delay`-node persisterer runneren
//     hver downstream-edge som en separat "pending step" med en
//     `scheduledAt`-tidsstempel. En egen scheduler-jobb plukker rader
//     der scheduledAt <= now, sletter dem og resumerer traverseringen
//     fra `nextNodeId` med samme `context` + `entity` som ved
//     opprinnelig kjøring. Tabellen er bevisst slank — ingen status-
//     felt; en rad finnes så lenge steget er "due", og slettes når det
//     er prosessert (vellykket eller ikke). Eventuelle feil logges som
//     vanlig automation_run-rad.
// ---------------------------------------------------------------------
export const automationPendingSteps = pgTable("automation_pending_steps", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  flowId: varchar("flow_id").notNull(),
  frontId: varchar("front_id"),
  // ID-en til delay-noden vi sov på (kun for debug/tracing).
  delayNodeId: varchar("delay_node_id").notNull(),
  // Neste node som skal kjøres når steget vekkes.
  nextNodeId: varchar("next_node_id").notNull(),
  // Snapshot av context-objektet (orderId, firstName, …) slik det så ut
  // ved walk. Lagres som jsonb slik at vi kan resumere uten å re-spørre
  // ordre/cart-tabellene (entiteten kan ha endret seg i mellomtiden).
  context: jsonb("context").notNull().default(sql`'{}'::jsonb`),
  // Samme form som EntityContext i runner-en. Null for manuelle kjøringer.
  entity: jsonb("entity"),
  scheduledAt: timestamp("scheduled_at").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("automation_pending_steps_due_idx").on(table.scheduledAt),
  index("automation_pending_steps_flow_idx").on(table.flowId),
]);

export const insertAutomationPendingStepSchema = createInsertSchema(automationPendingSteps).omit({
  id: true,
  createdAt: true,
});
export type InsertAutomationPendingStep = z.infer<typeof insertAutomationPendingStepSchema>;
export type AutomationPendingStep = typeof automationPendingSteps.$inferSelect;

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
// Multi-front gavekort-saldo.
//
// `gift_cards` er bevisst IKKE scoped på `front_id` — koden skal kunne
// brukes på tvers av alle fronter (virena.no, vitapura.com, jerngryter.no).
// `issued_front_id` er bare opprinnelses-metadata (hvor ble den utstedt).
// Saldoen lagres i øre (heltall) og er sannhetskilden — `gift_card_transactions`
// er audit-trailen som skal summere til samme tall.
// ---------------------------------------------------------------------
// Statuser:
//   active    — kan brukes
//   exhausted — saldo nådde 0 via redeem (kan komme tilbake til active via refund)
//   expired   — passerte expiresAt
//   blocked   — sperret av admin midlertidig (kan reaktiveres)
//   voided    — permanent annullert av admin (saldo nullstilt, audit-spor beholdt)
export const GIFT_CARD_STATUSES = ["active", "exhausted", "expired", "blocked", "voided"] as const;
export type GiftCardStatus = (typeof GIFT_CARD_STATUSES)[number];

// Scope-modeller:
//   global  — kan brukes på alle fronter (default)
//   fronts  — kan kun brukes på frontIds-listen (f.eks. ["vitapura"])
export const GIFT_CARD_SCOPES = ["global", "fronts"] as const;
export type GiftCardScope = (typeof GIFT_CARD_SCOPES)[number];

export const giftCards = pgTable("gift_cards", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  code: text("code").notNull().unique(),
  initialBalanceOre: integer("initial_balance_ore").notNull(),
  currentBalanceOre: integer("current_balance_ore").notNull(),
  currency: text("currency").notNull().default("NOK"),
  status: text("status").notNull().default("active"),
  // Multi-front-scope. `global` = brukbar overalt; `fronts` = begrenset til
  // `frontIds`-listen (per-front-begrensede kort).
  frontScope: text("front_scope").notNull().default("global"),
  frontIds: text("front_ids").array().notNull().default(sql`'{}'::text[]`),
  // Hvilken front utstedte kortet (metadata, ikke en begrensning på bruk).
  issuedFrontId: varchar("issued_front_id"),
  // Kunden kortet ble utstedt til (eier i Min-side). Null = anonym/gave.
  customerId: varchar("customer_id"),
  recipientEmail: text("recipient_email"),
  recipientName: text("recipient_name"),
  designId: varchar("design_id"),
  // Hvilken ordre skapte kortet (kjøp-flyt). Null hvis manuell admin-utstedelse.
  purchaseOrderId: varchar("purchase_order_id"),
  // Idempotens-nøkkel: (issueSource, sourceId) garanterer at samme
  // utstedelses-trigger (purchase, refund, manual-import) bare kan
  // produsere ett kort. NULL betyr ingen idempotens-binding.
  issueSource: text("issue_source"),
  sourceId: text("source_id"),
  // Frittstående metadata (kortdesign-snapshot, kampanje-info, eksterne
  // referanser). Holdt som jsonb for fremtidige felt uten migrering.
  metadata: jsonb("metadata").notNull().default(sql`'{}'::jsonb`),
  note: text("note"),
  expiresAt: timestamp("expires_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("gift_cards_code_idx").on(table.code),
  index("gift_cards_customer_idx").on(table.customerId),
  index("gift_cards_issued_front_idx").on(table.issuedFrontId),
  index("gift_cards_status_idx").on(table.status),
  uniqueIndex("gift_cards_source_uq").on(table.issueSource, table.sourceId),
]);

export const insertGiftCardSchema = createInsertSchema(giftCards).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertGiftCard = z.infer<typeof insertGiftCardSchema>;
export type GiftCard = typeof giftCards.$inferSelect;

export const GIFT_CARD_TX_KINDS = ["issue", "redeem", "refund", "adjust", "expire", "void"] as const;
export type GiftCardTxKind = (typeof GIFT_CARD_TX_KINDS)[number];

export const giftCardTransactions = pgTable("gift_card_transactions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  giftCardId: varchar("gift_card_id").notNull(),
  kind: text("kind").notNull(),
  // Signed delta i øre. issue/refund/adjust(+) er positive,
  // redeem/adjust(-)/expire er negative.
  amountOre: integer("amount_ore").notNull(),
  balanceAfterOre: integer("balance_after_ore").notNull(),
  // Hvilken front transaksjonen skjedde på (cross-front sporing).
  frontId: varchar("front_id"),
  orderId: varchar("order_id"),
  customerId: varchar("customer_id"),
  performedBy: varchar("performed_by"),
  note: text("note"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("gift_card_tx_card_idx").on(table.giftCardId, table.createdAt),
  index("gift_card_tx_order_idx").on(table.orderId),
  index("gift_card_tx_front_idx").on(table.frontId),
  uniqueIndex("gift_card_tx_order_kind_uq").on(table.giftCardId, table.orderId, table.kind),
]);

export const insertGiftCardTransactionSchema = createInsertSchema(giftCardTransactions).omit({
  id: true,
  createdAt: true,
});
export type InsertGiftCardTransaction = z.infer<typeof insertGiftCardTransactionSchema>;
export type GiftCardTransaction = typeof giftCardTransactions.$inferSelect;

// Task #947 — Påminnelses-events for gavekort-utløp.
// Hver utsendt påminnelse logges med (giftCardId, thresholdDays, messageId)
// slik at vi kan koble Resend webhook-events (delivered/opened) til kortet,
// og deretter måle om kortet ble brukt før utløp. Gjør konvertering per
// terskel mulig (f.eks. droppe 30-dagers hvis bare 7-dagers gir effekt).
export const giftCardReminderEvents = pgTable("gift_card_reminder_events", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  giftCardId: varchar("gift_card_id").notNull(),
  thresholdDays: integer("threshold_days").notNull(),
  messageId: text("message_id"),
  // Snapshot ved sending — gjør rapporten uavhengig av senere endringer
  // på selve gavekort-raden (saldo trekkes ned, expiresAt kan justeres).
  frontId: varchar("front_id"),
  recipientEmail: text("recipient_email"),
  balanceAtSendOre: integer("balance_at_send_ore").notNull(),
  expiresAt: timestamp("expires_at"),
  sentAt: timestamp("sent_at").defaultNow().notNull(),
  deliveredAt: timestamp("delivered_at"),
  openedAt: timestamp("opened_at"),
  bouncedAt: timestamp("bounced_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("gift_card_reminder_events_card_idx").on(table.giftCardId),
  index("gift_card_reminder_events_message_idx").on(table.messageId),
  index("gift_card_reminder_events_front_idx").on(table.frontId),
  index("gift_card_reminder_events_threshold_idx").on(table.thresholdDays),
]);

export const insertGiftCardReminderEventSchema = createInsertSchema(giftCardReminderEvents).omit({
  id: true,
  createdAt: true,
});
export type InsertGiftCardReminderEvent = z.infer<typeof insertGiftCardReminderEventSchema>;
export type GiftCardReminderEvent = typeof giftCardReminderEvents.$inferSelect;

// ---------------------------------------------------------------------
// 5c. Gift card reminder settings — Task #946.
// Eier-styrt påminnelses-tekst og terskler per front. NULL frontId = global
// default. Templates støtter variabler {kortKode}, {saldo}, {utløpsdato},
// {dagerIgjen}. Hvis ingen rad finnes for en front (heller ikke global
// default), brukes DEFAULT_GIFT_CARD_REMINDER_* konstantene under.
// ---------------------------------------------------------------------
export const DEFAULT_GIFT_CARD_REMINDER_THRESHOLDS: number[] = [30, 7];
export const DEFAULT_GIFT_CARD_REMINDER_SUBJECT =
  "Påminnelse: Gavekortet ditt utløper om {dagerIgjen} dager";
export const DEFAULT_GIFT_CARD_REMINDER_HTML = `<div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#222;">
  <h1 style="margin:0 0 16px;font-size:24px;">Gavekortet ditt utløper om {dagerIgjen} dager</h1>
  <p>Vi vil minne deg om at gavekortet ditt snart utløper. Bruk gjenværende saldo før {utløpsdato}.</p>
  <div style="background:#f7f7f9;border:1px solid #e5e5ea;border-radius:8px;padding:20px;margin:20px 0;text-align:center;">
    <div style="font-size:13px;color:#666;letter-spacing:1px;text-transform:uppercase;">Gjenværende saldo</div>
    <div style="font-size:22px;font-weight:bold;margin-top:8px;">kr {saldo}</div>
    <div style="font-size:13px;color:#666;letter-spacing:1px;text-transform:uppercase;margin-top:16px;">Kode</div>
    <div style="font-size:20px;font-family:'Courier New',monospace;font-weight:bold;letter-spacing:3px;margin-top:8px;">{kortKode}</div>
  </div>
  <p>Bruk koden i kassen for å trekke fra beløpet på din neste bestilling.</p>
  <p style="color:#666;font-size:14px;">Gyldig til: <strong>{utløpsdato}</strong></p>
</div>`;
export const DEFAULT_GIFT_CARD_REMINDER_TEXT =
  `Gavekortet ditt utløper om {dagerIgjen} dager.\n\nGjenværende saldo: kr {saldo}\nKode: {kortKode}\nGyldig til: {utløpsdato}\n\nBruk koden i kassen for å trekke fra beløpet på din neste bestilling.`;

export const giftCardReminderSettings = pgTable("gift_card_reminder_settings", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  frontId: varchar("front_id"),
  thresholdsDays: integer("thresholds_days").array().notNull().default(sql`'{30,7}'::integer[]`),
  subjectTemplate: text("subject_template").notNull().default(DEFAULT_GIFT_CARD_REMINDER_SUBJECT),
  bodyHtmlTemplate: text("body_html_template").notNull().default(DEFAULT_GIFT_CARD_REMINDER_HTML),
  bodyTextTemplate: text("body_text_template").notNull().default(DEFAULT_GIFT_CARD_REMINDER_TEXT),
  isActive: boolean("is_active").notNull().default(true),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("gift_card_reminder_settings_front_uq").on(table.frontId),
]);

export const insertGiftCardReminderSettingsSchema = createInsertSchema(giftCardReminderSettings).omit({
  id: true,
  updatedAt: true,
});
export type InsertGiftCardReminderSettings = z.infer<typeof insertGiftCardReminderSettingsSchema>;
export type GiftCardReminderSettings = typeof giftCardReminderSettings.$inferSelect;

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
  channels: text("channels").array().notNull().default(sql`'{}'::text[]`),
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

// =====================================================================
// Task #453 — Lojalitet og partner-vekst (poeng, tier, refer-a-friend)
// =====================================================================
//
// Utvider lojalitets-modulen fra Task #337 (programs + rewards + balances)
// med fire nye dimensjoner:
//   - tier-konfigurasjon (poeng-baserte nivåer per program)
//   - poeng-ledger (audit-trail på all opptjening og innløsning)
//   - referrals (verv-en-venn med personlig kode)
//   - affiliate-kommisjoner + utbetalinger (partner-portal-speil)
//
// Alle tabellene er lese-trygge for eksisterende data: vi rører ikke
// `loyalty_programs`, `loyalty_rewards` eller `loyalty_member_balances`.

// 1. Tier-konfigurasjon — global poeng-stige per program. Adskilt fra
//    `loyalty_tiers` i `orders.ts` som er bundet til en abonnementsplan
//    og teller fornyelses-sykluser; dette teller akkumulerte poeng.
export const loyaltyTierConfigs = pgTable("loyalty_tier_configs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  programId: varchar("program_id").notNull(),
  sequence: integer("sequence").notNull(),
  name: text("name").notNull(),
  threshold: integer("threshold").notNull().default(0),
  discountMode: text("discount_mode").notNull().default("percent"),
  discountValue: integer("discount_value").notNull().default(0),
  perkText: text("perk_text"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("loyalty_tier_configs_program_idx").on(table.programId, table.sequence),
]);

export const LOYALTY_TIER_DISCOUNT_MODES = ["percent", "fixed_ore", "free_shipping"] as const;
export const insertLoyaltyTierConfigSchema = createInsertSchema(loyaltyTierConfigs, {
  name: z.string().min(1, "Navn må fylles ut").max(80),
  discountMode: z.enum(LOYALTY_TIER_DISCOUNT_MODES),
  threshold: z.number().int().min(0),
  sequence: z.number().int().min(0),
  discountValue: z.number().int().min(0),
}).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertLoyaltyTierConfig = z.infer<typeof insertLoyaltyTierConfigSchema>;
export type LoyaltyTierConfig = typeof loyaltyTierConfigs.$inferSelect;

// 2. Poeng-ledger — én rad per opptjenings/innløsnings-event. Vi behandler
//    `loyalty_member_balances.pointsBalance` som denormalisert snapshot for
//    rask oppslag, men ledger er sannhets-kilden.
export const LOYALTY_POINT_EVENT_KINDS = [
  "purchase",
  "review",
  "referral_signup",
  "referral_completed",
  "redeem",
  "manual_adjust",
  "expire",
] as const;
export const loyaltyPointsLedger = pgTable("loyalty_points_ledger", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  programId: varchar("program_id").notNull(),
  customerId: varchar("customer_id").notNull(),
  eventKind: text("event_kind").notNull(),
  points: integer("points").notNull(),
  balanceAfter: integer("balance_after").notNull(),
  orderId: varchar("order_id"),
  referralId: varchar("referral_id"),
  rewardId: varchar("reward_id"),
  note: text("note"),
  // Task #1080 — for `manual_adjust`-events lagrer vi hvilken admin-bruker
  // som utførte justeringen, så ledger-visningen kan vise "Justert av <navn>"
  // i stedet for å suffikse note-strengen med "(admin:<id>)".
  adminUserId: varchar("admin_user_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("loyalty_points_customer_idx").on(table.customerId, table.createdAt),
  index("loyalty_points_program_idx").on(table.programId, table.createdAt),
  index("loyalty_points_order_idx").on(table.orderId),
]);

export const insertLoyaltyPointsLedgerSchema = createInsertSchema(loyaltyPointsLedger, {
  eventKind: z.enum(LOYALTY_POINT_EVENT_KINDS),
  points: z.number().int(),
  balanceAfter: z.number().int().min(0),
}).omit({ id: true, createdAt: true });
export type InsertLoyaltyPointsLedger = z.infer<typeof insertLoyaltyPointsLedgerSchema>;
export type LoyaltyPointsLedger = typeof loyaltyPointsLedger.$inferSelect;

// 3. Verv-en-venn — referrer får en personlig kode. Når referee gjør sin
//    første ordre konverterer vi referralen og deler ut "dobbel belønning"
//    (poeng til begge parter).
export const REFERRAL_STATUSES = ["pending", "converted", "expired", "blocked"] as const;
export const referrals = pgTable("referrals", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  referrerCustomerId: varchar("referrer_customer_id").notNull(),
  code: text("code").notNull().unique(),
  refereeCustomerId: varchar("referee_customer_id"),
  refereePhone: text("referee_phone"),
  refereeEmail: text("referee_email"),
  status: text("status").notNull().default("pending"),
  rewardPointsReferrer: integer("reward_points_referrer").notNull().default(0),
  rewardPointsReferee: integer("reward_points_referee").notNull().default(0),
  convertedOrderId: varchar("converted_order_id"),
  convertedAt: timestamp("converted_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("referrals_referrer_idx").on(table.referrerCustomerId),
  index("referrals_status_idx").on(table.status),
  index("referrals_code_idx").on(table.code),
]);

export const insertReferralSchema = createInsertSchema(referrals, {
  status: z.enum(REFERRAL_STATUSES),
  code: z.string().min(4).max(32),
}).omit({ id: true, createdAt: true });
export type InsertReferral = z.infer<typeof insertReferralSchema>;
export type Referral = typeof referrals.$inferSelect;

// Task #806 — Spore deling og konvertering fra verve-kort.
// Hver rad er én klient-rapportert hendelse: enten "share_clicked" (når
// kunden trykker en delings-knapp på verve-kortet, evt. via native share-
// sheet) eller "link_visited" (når noen lander på storefront med ?ref=).
// Vi lagrer kanal (native|copy|whatsapp|sms|email|instagram|unknown) slik
// at admin-rapporten kan splitte delinger per medium og dermed se hvilke
// kanaler som faktisk konverterer.
export const REFERRAL_TRACKING_EVENT_NAMES = [
  "referral_share_clicked",
  "referral_link_visited",
] as const;
export type ReferralTrackingEventName = typeof REFERRAL_TRACKING_EVENT_NAMES[number];

export const REFERRAL_TRACKING_CHANNELS = [
  "native",
  "copy",
  "whatsapp",
  "sms",
  "email",
  "instagram",
  "unknown",
] as const;
export type ReferralTrackingChannel = typeof REFERRAL_TRACKING_CHANNELS[number];

export const referralTrackingEvents = pgTable("referral_tracking_events", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  frontId: varchar("front_id"),
  code: text("code").notNull(),
  eventName: text("event_name").notNull(),
  channel: text("channel").notNull().default("unknown"),
  visitorHash: text("visitor_hash"),
  customerId: varchar("customer_id"),
  url: text("url"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("referral_tracking_events_front_idx").on(table.frontId),
  index("referral_tracking_events_code_idx").on(table.code),
  index("referral_tracking_events_event_idx").on(table.eventName),
  index("referral_tracking_events_created_idx").on(table.createdAt),
]);

export const insertReferralTrackingEventSchema = createInsertSchema(referralTrackingEvents, {
  eventName: z.enum(REFERRAL_TRACKING_EVENT_NAMES),
  channel: z.enum(REFERRAL_TRACKING_CHANNELS),
  code: z.string().min(1).max(64),
}).omit({ id: true, createdAt: true });
export type InsertReferralTrackingEvent = z.infer<typeof insertReferralTrackingEventSchema>;
export type ReferralTrackingEvent = typeof referralTrackingEvents.$inferSelect;

// 4. Affiliate-konfigurasjon per partner — kommisjonsrate, fakturadata,
//    utbetalingsdag. Adskilt fra `partners`-tabellen så vi ikke trenger å
//    migrere den.
export const affiliatePartnerConfigs = pgTable("affiliate_partner_configs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  partnerId: varchar("partner_id").notNull().unique(),
  commissionRateBps: integer("commission_rate_bps").notNull().default(1000),
  orgNumber: text("org_number"),
  personalNumber: text("personal_number"),
  recipientName: text("recipient_name"),
  bankAccount: text("bank_account"),
  payoutDayOfMonth: integer("payout_day_of_month").notNull().default(15),
  notes: text("notes"),
  // Task #2117 — Postback (server-til-server) konfigurasjon for affiliates.
  // `postbackSecret` brukes som HMAC-SHA256-nøkkel for å validere
  // signatur-headeren på innkommende konverterings-postbacks. `selfIp`
  // er en kjent klient-IP som signaliserer mistenksom egen-konvertering
  // (bestilt fra egen lenke/maskin).
  postbackEnabled: boolean("postback_enabled").notNull().default(false),
  postbackSecret: text("postback_secret"),
  selfIp: text("self_ip"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("affiliate_partner_configs_partner_idx").on(table.partnerId),
]);

export const insertAffiliatePartnerConfigSchema = createInsertSchema(affiliatePartnerConfigs, {
  commissionRateBps: z.number().int().min(0).max(10000),
  payoutDayOfMonth: z.number().int().min(1).max(28),
}).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertAffiliatePartnerConfig = z.infer<typeof insertAffiliatePartnerConfigSchema>;
export type AffiliatePartnerConfig = typeof affiliatePartnerConfigs.$inferSelect;

// 5. Affiliate-kommisjoner — én rad per ordre-attribusjon til en partner.
// Task #2117 — Lagt til `flagged` så fraud-flagging kan stoppe en kommisjon
// fra å bli inkludert i utbetaling før manuell godkjenning.
export const AFFILIATE_COMMISSION_STATUSES = ["pending", "approved", "flagged", "included", "paid", "void"] as const;
// Task #2117 — Hvor kom kommisjonen fra (intern attribusjon vs ekstern
// postback). Brukes til revisjons-spor og UI-filtrering.
export const AFFILIATE_COMMISSION_SOURCES = ["order", "postback"] as const;
// Task #2117 — Manuell-gjennomgang-status. `auto_approved` er default
// (ingen fraud-signaler); `pending_review` settes når fraud-score er over
// terskelen; `cleared`/`rejected` settes manuelt fra admin.
export const AFFILIATE_COMMISSION_REVIEW_STATES = ["auto_approved", "pending_review", "cleared", "rejected"] as const;
export const affiliateCommissions = pgTable("affiliate_commissions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  partnerId: varchar("partner_id").notNull(),
  orderId: varchar("order_id").notNull(),
  baseAmountOre: integer("base_amount_ore").notNull(),
  commissionRateBps: integer("commission_rate_bps").notNull(),
  commissionAmountOre: integer("commission_amount_ore").notNull(),
  status: text("status").notNull().default("pending"),
  periodYearMonth: text("period_year_month").notNull(),
  payoutId: varchar("payout_id"),
  utmSource: text("utm_source"),
  note: text("note"),
  // Task #2117 — postback / fraud-felter.
  source: text("source").notNull().default("order"),
  externalConversionId: text("external_conversion_id"),
  clickIp: text("click_ip"),
  fraudScore: integer("fraud_score").notNull().default(0),
  fraudFlags: jsonb("fraud_flags").$type<string[]>().notNull().default([]),
  reviewState: text("review_state").notNull().default("auto_approved"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("affiliate_commissions_partner_period_idx").on(table.partnerId, table.periodYearMonth),
  index("affiliate_commissions_order_idx").on(table.orderId),
  index("affiliate_commissions_payout_idx").on(table.payoutId),
  index("affiliate_commissions_status_idx").on(table.status),
  // Idempotens-nøkkel for postback: én ekstern-id per partner.
  uniqueIndex("affiliate_commissions_partner_external_idx")
    .on(table.partnerId, table.externalConversionId)
    .where(sql`${table.externalConversionId} IS NOT NULL`),
]);

export const insertAffiliateCommissionSchema = createInsertSchema(affiliateCommissions, {
  status: z.enum(AFFILIATE_COMMISSION_STATUSES),
  periodYearMonth: z.string().regex(/^\d{4}-\d{2}$/, "Periode må være YYYY-MM"),
}).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertAffiliateCommission = z.infer<typeof insertAffiliateCommissionSchema>;
export type AffiliateCommission = typeof affiliateCommissions.$inferSelect;

// 6. Affiliate-utbetalinger — én rad per partner per periode, med
//    fakturagrunnlag (org.nr/personnr/fakturanr) og status-flow.
export const AFFILIATE_PAYOUT_STATUSES = ["draft", "issued", "paid", "void"] as const;
export const affiliatePayouts = pgTable("affiliate_payouts", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  partnerId: varchar("partner_id").notNull(),
  periodYearMonth: text("period_year_month").notNull(),
  periodStart: timestamp("period_start").notNull(),
  periodEnd: timestamp("period_end").notNull(),
  totalAmountOre: integer("total_amount_ore").notNull().default(0),
  commissionCount: integer("commission_count").notNull().default(0),
  status: text("status").notNull().default("draft"),
  recipientName: text("recipient_name"),
  orgNumber: text("org_number"),
  personalNumber: text("personal_number"),
  bankAccount: text("bank_account"),
  invoiceNumber: text("invoice_number"),
  invoiceIssuedAt: timestamp("invoice_issued_at"),
  paidAt: timestamp("paid_at"),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("affiliate_payouts_partner_period_idx").on(table.partnerId, table.periodYearMonth),
  index("affiliate_payouts_status_idx").on(table.status),
]);

export const insertAffiliatePayoutSchema = createInsertSchema(affiliatePayouts, {
  status: z.enum(AFFILIATE_PAYOUT_STATUSES),
  periodYearMonth: z.string().regex(/^\d{4}-\d{2}$/, "Periode må være YYYY-MM"),
}).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertAffiliatePayout = z.infer<typeof insertAffiliatePayoutSchema>;
export type AffiliatePayout = typeof affiliatePayouts.$inferSelect;

// ---------------------------------------------------------------------
// Task #748 — Etter-kjøp-engasjement.
//
// 1. customer_credits — enkel intern kreditt-saldo per kunde (ledger).
//    Brukes til anmeldelses-incentiv (100 kr tekst / 500 kr video) og
//    referral-bonus i en flat-rabatt-form, før vi får et fullverdig
//    lojalitetsprogram. Hver rad er en transaksjon (positivt = utbetalt
//    kreditt, negativt = brukt). Saldo = SUM(amount) per kunde. Kun
//    debet ved kjøp (kassen), ikke ved abo-fornying — dette håndheves i
//    redeem-koden.
// 2. winback_queue — én rad per planlagt steg i et win-back-flow
//    trigget når et abonnement går til `cancelled`. Tre rader ved
//    enqueueing (dag 7, 21, 45). Schedulerer plukker rader hvor
//    fire_at <= now og status='pending'.
// ---------------------------------------------------------------------
export const CUSTOMER_CREDIT_KINDS = [
  "review_text",
  "review_video",
  "referral",
  "winback",
  "manual_adjust",
  "redeem",
] as const;
export const customerCredits = pgTable("customer_credits", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  customerId: varchar("customer_id").notNull(),
  amount: integer("amount").notNull(),
  kind: text("kind").notNull(),
  note: text("note"),
  orderId: varchar("order_id"),
  reviewId: varchar("review_id"),
  videoReviewId: varchar("video_review_id"),
  referralId: varchar("referral_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  expiresAt: timestamp("expires_at"),
}, (table) => [
  index("customer_credits_customer_idx").on(table.customerId, table.createdAt),
  index("customer_credits_kind_idx").on(table.kind),
]);
export const insertCustomerCreditSchema = createInsertSchema(customerCredits, {
  kind: z.enum(CUSTOMER_CREDIT_KINDS),
  amount: z.number().int(),
}).omit({ id: true, createdAt: true });
export type InsertCustomerCredit = z.infer<typeof insertCustomerCreditSchema>;
export type CustomerCredit = typeof customerCredits.$inferSelect;

export const WINBACK_QUEUE_STATUSES = ["pending", "sent", "skipped", "failed"] as const;
export const winbackQueue = pgTable("winback_queue", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  subscriptionId: varchar("subscription_id").notNull(),
  customerId: varchar("customer_id").notNull(),
  step: integer("step").notNull(),
  fireAt: timestamp("fire_at").notNull(),
  status: text("status").notNull().default("pending"),
  templateType: text("template_type").notNull(),
  sentAt: timestamp("sent_at"),
  failureReason: text("failure_reason"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("winback_queue_fire_idx").on(table.status, table.fireAt),
  index("winback_queue_subscription_idx").on(table.subscriptionId),
]);
export const insertWinbackQueueSchema = createInsertSchema(winbackQueue, {
  status: z.enum(WINBACK_QUEUE_STATUSES),
  step: z.number().int().min(1).max(10),
}).omit({ id: true, createdAt: true });
export type InsertWinbackQueue = z.infer<typeof insertWinbackQueueSchema>;
export type WinbackQueue = typeof winbackQueue.$inferSelect;

// ---------------------------------------------------------------------
// Task #774 — Designer-oversikt: per-front design-fremdrift.
//
// `front_design_progress` lagrer status per "design-slot" på hver front.
// En slot identifiseres av `surface` (f.eks. `page:home`, `block:hero`,
// `landing:black-friday`) og `slotId` (intern id for blokken). Statusen
// er enten `placeholder` (tom-skinn / default) eller `configured` (admin
// har faktisk satt opp blokken via LandingsBygger eller
// ConversionConfigEditor).
//
// Oppdateres på to måter:
//   1) Ved publisering fra LandingsBygger/ConversionConfigEditor → skriv
//      `configured`.
//   2) Ved batch-skann (cron `scanDesignProgress` + admin-knapp "Skann
//      nå"): laster `hello-front` (eller frontens domain) med `?design=1`
//      og parser DOM-en for `data-design-slot` / `data-design-status`
//      attributter.
// ---------------------------------------------------------------------
export const FRONT_DESIGN_PROGRESS_STATUSES = ["placeholder", "configured"] as const;
export type FrontDesignProgressStatus = (typeof FRONT_DESIGN_PROGRESS_STATUSES)[number];

export const frontDesignProgress = pgTable("front_design_progress", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  frontId: varchar("front_id").notNull(),
  surface: text("surface").notNull(),
  slotId: text("slot_id").notNull(),
  status: text("status").notNull().default("placeholder"),
  updatedBy: varchar("updated_by"),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("front_design_progress_front_idx").on(table.frontId),
  uniqueIndex("front_design_progress_unique_idx").on(table.frontId, table.surface, table.slotId),
]);

export const insertFrontDesignProgressSchema = createInsertSchema(frontDesignProgress, {
  status: z.enum(FRONT_DESIGN_PROGRESS_STATUSES),
}).omit({ id: true, updatedAt: true });
export type InsertFrontDesignProgress = z.infer<typeof insertFrontDesignProgressSchema>;
export type FrontDesignProgress = typeof frontDesignProgress.$inferSelect;

// ---------------------------------------------------------------------
// Task #780 — Per-front design-slot innhold.
//
// `front_design_slots` lagrer redaktør-tekst (tittel + brødtekst + valgfri
// CTA) per (frontId, surface, slotId). Surface peker på en
// storefront-side, f.eks. `page:home`. SlotId er den interne id-en
// `<DesignSlot id="...">` allerede bruker. Når admin lagrer innhold
// kalles `markSlotConfigured()` slik at Designer-Oversikten øyeblikkelig
// teller slot-en som "configured" — uten å vente på neste DOM-skann.
// ---------------------------------------------------------------------
export const designSlotContentSchema = z.object({
  title: z.string().max(200).optional(),
  body: z.string().max(4000).optional(),
  ctaLabel: z.string().max(80).optional(),
  ctaHref: z.string().max(500).optional(),
});
export type DesignSlotContent = z.infer<typeof designSlotContentSchema>;

export const frontDesignSlots = pgTable("front_design_slots", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  frontId: varchar("front_id").notNull(),
  surface: text("surface").notNull(),
  slotId: text("slot_id").notNull(),
  content: jsonb("content").notNull(),
  updatedBy: varchar("updated_by"),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("front_design_slots_front_idx").on(table.frontId),
  uniqueIndex("front_design_slots_unique_idx").on(table.frontId, table.surface, table.slotId),
]);

export type FrontDesignSlot = typeof frontDesignSlots.$inferSelect;

// Katalog over slot-er fronten faktisk har — én sannhet for både admin
// (vise-listen) og storefront-template (matchet på id). Holdes manuelt
// i takt med `<DesignSlot id="...">` i `artifacts/storefront-template`.
export interface DesignSlotCatalogEntry {
  slotId: string;
  label: string;
  hint?: string;
}
export interface DesignSlotCatalogSurface {
  surface: string;
  pageLabel: string;
  slots: DesignSlotCatalogEntry[];
}
export const DESIGN_SLOT_CATALOG: DesignSlotCatalogSurface[] = [
  {
    surface: "page:home", pageLabel: "Forside", slots: [
      { slotId: "hero", label: "Hero-banner", hint: "Hovedbudskap øverst på siden." },
      { slotId: "usp-strip", label: "USP-stripe", hint: "3-5 fordeler (gratis frakt, fri retur, lokalt produsert)." },
      { slotId: "featured-products", label: "Fremhevede produkter", hint: "Tekst over fremhevet utvalg." },
      { slotId: "latest-articles", label: "Siste artikler", hint: "Intro-tekst over artikkellisten." },
      { slotId: "footer", label: "Footer", hint: "Lenker, kontakt-info, sosiale medier." },
    ],
  },
  {
    surface: "page:product", pageLabel: "Produktside", slots: [
      { slotId: "product-gallery", label: "Produkt-galleri" },
      { slotId: "product-summary", label: "Produkt-sammendrag" },
      { slotId: "product-reviews", label: "Anmeldelser" },
      { slotId: "product-bundles", label: "Kjøpes ofte sammen" },
      { slotId: "product-recommendations", label: "AI-anbefalinger" },
    ],
  },
  {
    surface: "page:landing", pageLabel: "Landingsside", slots: [
      { slotId: "landing-hero", label: "Landings-hero" },
      { slotId: "landing-usp", label: "USP-stripe" },
      { slotId: "landing-social-proof", label: "Social proof" },
      { slotId: "landing-product", label: "Produkt-blokk" },
      { slotId: "landing-faq", label: "FAQ" },
      { slotId: "landing-footer", label: "Footer/legal" },
    ],
  },
  {
    surface: "page:category", pageLabel: "Kategoriside", slots: [
      { slotId: "category-hero", label: "Kategori-hero" },
      { slotId: "category-filters", label: "Filter / sortering" },
      { slotId: "category-grid", label: "Produkt-grid" },
      { slotId: "category-seo-text", label: "Kategori SEO-tekst" },
    ],
  },
  {
    surface: "page:checkout", pageLabel: "Kasse", slots: [
      { slotId: "checkout-trust", label: "Kasse-trust-strip" },
      { slotId: "checkout-express", label: "Express-betaling" },
      { slotId: "checkout-cart", label: "Kurv" },
      { slotId: "checkout-loyalty", label: "Lojalitet" },
      { slotId: "checkout-discount", label: "Rabattkode" },
      { slotId: "checkout-giftcard", label: "Gavekort" },
      { slotId: "checkout-totals", label: "Totaler" },
      { slotId: "checkout-bnpl", label: "Delbetaling og senere" },
      { slotId: "checkout-submit", label: "Send-knapp" },
      { slotId: "checkout-bundles", label: "Bundle-upsell" },
      { slotId: "checkout-legal", label: "Juridisk note" },
    ],
  },
  {
    surface: "page:kontakt", pageLabel: "Kontakt", slots: [
      { slotId: "contact-channels", label: "Kontakt-kanaler" },
      { slotId: "contact-form", label: "Kontakt-skjema" },
      { slotId: "contact-faq-link", label: "FAQ-lenke" },
      { slotId: "contact-address", label: "Adresse / kart" },
    ],
  },
  {
    surface: "page:om-oss", pageLabel: "Om oss", slots: [
      { slotId: "about-story", label: "Vår historie" },
      { slotId: "about-team", label: "Team / grunnleggere" },
      { slotId: "about-values", label: "Verdier" },
      { slotId: "about-press", label: "Presse / utmerkelser" },
    ],
  },
  {
    surface: "page:portal", pageLabel: "Kunde-portal", slots: [
      { slotId: "portal-auth", label: "Innlogging" },
      { slotId: "portal-orders", label: "Ordrehistorikk" },
      { slotId: "portal-loyalty", label: "Lojalitet" },
      { slotId: "portal-gift-cards", label: "Mine gavekort" },
      { slotId: "portal-subscription", label: "Abonnement" },
      { slotId: "portal-referral", label: "Inviter en venn" },
      { slotId: "portal-survey-offers", label: "Mine tilbud" },
    ],
  },
  {
    surface: "page:quiz", pageLabel: "Quiz", slots: [
      { slotId: "quiz-intro", label: "Quiz-intro" },
      { slotId: "quiz-progress", label: "Quiz-progresjon" },
      { slotId: "quiz-question", label: "Quiz-spørsmål" },
      { slotId: "quiz-email", label: "Quiz-kontakt (valgfri)" },
      { slotId: "quiz-result", label: "Quiz-resultat" },
    ],
  },
  {
    surface: "page:takk", pageLabel: "Takkeside", slots: [
      { slotId: "takk-summary", label: "Ordrebekreftelse" },
      { slotId: "takk-next-steps", label: "Neste steg" },
      { slotId: "takk-upsell", label: "Same-order-upsell" },
      { slotId: "takk-share", label: "Del / referral" },
    ],
  },
  {
    surface: "page:vilkar", pageLabel: "Vilkår", slots: [
      { slotId: "vilkar-intro", label: "Vilkår-intro" },
      { slotId: "vilkar-body", label: "Vilkår-tekst" },
      { slotId: "vilkar-contact", label: "Vilkår-kontakt" },
    ],
  },
];

// ---------------------------------------------------------------------
// Task #772 — Quiz-svar fra storefront-quiz-flyten.
//
// Hver innsending lagrer alle svarene fra ett quiz-løp som JSON-payload
// (rekkefølge bestemmes av admin-konfigen for fronten). `customerId` er
// null før kunden har identifisert seg; `sessionToken` er en frivillig
// klient-side-id (f.eks. cookie/localStorage UUID) som lar admin koble
// flere svar fra samme anonyme bruker mot hverandre senere.
// ---------------------------------------------------------------------
export const quizAnswers = pgTable("quiz_answers", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  frontId: varchar("front_id").notNull(),
  quizSlug: text("quiz_slug").notNull(),
  customerId: varchar("customer_id"),
  sessionToken: text("session_token"),
  answers: jsonb("answers").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("quiz_answers_front_idx").on(table.frontId),
  index("quiz_answers_front_slug_idx").on(table.frontId, table.quizSlug),
  index("quiz_answers_customer_idx").on(table.customerId),
]);
export const insertQuizAnswerSchema = createInsertSchema(quizAnswers).omit({
  id: true,
  createdAt: true,
});
export type InsertQuizAnswer = z.infer<typeof insertQuizAnswerSchema>;
export type QuizAnswer = typeof quizAnswers.$inferSelect;

// Lett "starter"-tracking — én rad når kunden åpner en quiz, før første
// svar. Holder funnel-rapporten ærlig (startere vs fullføringer).
export const quizStarts = pgTable("quiz_starts", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  frontId: varchar("front_id").notNull(),
  quizSlug: text("quiz_slug").notNull(),
  sessionToken: text("session_token"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("quiz_starts_front_idx").on(table.frontId),
  index("quiz_starts_front_slug_idx").on(table.frontId, table.quizSlug),
]);
export type QuizStart = typeof quizStarts.$inferSelect;

// ---------------------------------------------------------------------
// Task #824 — Quiz-konverterings-trakt: én rad per utstedt rabatt-tilbud.
//
// Når et quiz-svar treffer en regel med `discount`-konfig (og funnel-
// featuren er på), genererer vi en one-shot-kode i `discount_codes` og
// logger denne raden. `sentEmailAt` settes når e-posten ble sendt
// (eller skipped/failed med grunn i `emailStatus`); `reminderSentAt`
// settes av schedulerens 2-timers-påminnelse-jobb. `redeemedOrderId`
// settes når kunden faktisk innløser koden i en ordre.
// ---------------------------------------------------------------------
export const quizRecommendationOffers = pgTable("quiz_recommendation_offers", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  frontId: varchar("front_id").notNull(),
  answerId: varchar("answer_id").notNull(),
  quizSlug: text("quiz_slug").notNull(),
  productSlug: text("product_slug").notNull(),
  discountCodeId: varchar("discount_code_id").notNull(),
  discountCode: text("discount_code").notNull(),
  discountKind: text("discount_kind").notNull(),
  discountValue: integer("discount_value").notNull(),
  // Task #839 — A/B-test-variant valgt for dette tilbudet (null når
  // regelen ikke hadde varianter konfigurert).
  variantKey: text("variant_key"),
  customerEmail: text("customer_email"),
  customerPhone: text("customer_phone"),
  marketingConsent: boolean("marketing_consent").notNull().default(false),
  emailStatus: text("email_status").notNull().default("queued"),
  emailError: text("email_error"),
  sentEmailAt: timestamp("sent_email_at"),
  smsStatus: text("sms_status"),
  smsError: text("sms_error"),
  smsSentAt: timestamp("sms_sent_at"),
  reminderSentAt: timestamp("reminder_sent_at"),
  reminderEmailStatus: text("reminder_email_status"),
  reminderEmailError: text("reminder_email_error"),
  reminderSmsStatus: text("reminder_sms_status"),
  reminderSmsError: text("reminder_sms_error"),
  redeemedOrderId: varchar("redeemed_order_id"),
  redeemedAt: timestamp("redeemed_at"),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("quiz_rec_offers_front_idx").on(table.frontId),
  index("quiz_rec_offers_code_idx").on(table.discountCode),
  index("quiz_rec_offers_reminder_idx").on(table.reminderSentAt, table.expiresAt),
]);
export const insertQuizRecommendationOfferSchema = createInsertSchema(quizRecommendationOffers).omit({
  id: true,
  createdAt: true,
});
export type InsertQuizRecommendationOffer = z.infer<typeof insertQuizRecommendationOfferSchema>;
export type QuizRecommendationOffer = typeof quizRecommendationOffers.$inferSelect;

// ---------------------------------------------------------------------
// Task #784 — Smart inbox-AI signaler.
//
// Hver rad er ett "noe-å-handle-på"-signal generert hvert 15. min av
// `generateInboxSignals()`. Aktive signaler peker valgfritt til en
// `ai_action_suggestions`-rad (suggestionId) som lar admin trykke
// "Utfør" og kjøre den eksisterende whitelist-flyten i én transaksjon
// med audit + revert. Signaler uten suggestionId er rene varsler.
//
// `contextKey` brukes til idempotens via et delvis-uniqkt index over
// aktive (ikke-skjulte) signaler — kjøres generatoren igjen før
// admin har handlet, lager den ikke duplikater.
// ---------------------------------------------------------------------
export const inboxSignals = pgTable("inbox_signals", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  frontId: varchar("front_id"),
  type: text("type").notNull(),
  severity: text("severity").notNull().default("info"),
  title: text("title").notNull(),
  body: text("body").notNull(),
  entityIds: text("entity_ids").array().default(sql`'{}'::text[]`),
  contextKey: text("context_key"),
  suggestionId: varchar("suggestion_id"),
  context: jsonb("context").default(sql`'{}'::jsonb`).notNull(),
  generatedBy: text("generated_by").default("rule").notNull(),
  dismissedBy: varchar("dismissed_by"),
  dismissedAt: timestamp("dismissed_at"),
  snoozedUntil: timestamp("snoozed_until"),
  expiresAt: timestamp("expires_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("inbox_signals_front_idx").on(table.frontId),
  index("inbox_signals_severity_idx").on(table.severity),
  index("inbox_signals_type_idx").on(table.type),
  index("inbox_signals_created_at_idx").on(table.createdAt),
  uniqueIndex("inbox_signals_active_uq")
    .on(table.type, table.contextKey)
    .where(sql`dismissed_at IS NULL AND context_key IS NOT NULL`),
]);

export const insertInboxSignalSchema = createInsertSchema(inboxSignals, {
  severity: z.enum(["info", "warn", "action_needed", "crit"]),
}).omit({ id: true, createdAt: true, dismissedBy: true, dismissedAt: true });
export type InsertInboxSignal = z.infer<typeof insertInboxSignalSchema>;
export type InboxSignal = typeof inboxSignals.$inferSelect;

// ---------------------------------------------------------------------
// Task #786 — Forhåndsutfylt re-bestilling fra e-post / SMS.
//
// `reorder_invitations` lagrer signerte engangs-lenker som scheduleren
// `generateReorderInvitations` produserer for kunder med et tydelig
// gjenkjøps-mønster (≥2 ordre på samme produkt med konsistent intervall).
// Hver rad har en hashet nonce (SHA-256) — selve klar-tekst-nonce er kun
// kjent på utsendingstidspunktet og legges i e-post/SMS-lenken.
//
// Tabellen er bevisst tynn: `customerId` + `productId` + `intervalDays`
// dekker både bruks-én-gang-flyten (atomisk UPDATE WHERE used_at IS NULL)
// og throttle-sjekken (maks 1 invitasjon per (customer, product) per
// 14-dagers vindu).
// ---------------------------------------------------------------------
export const reorderInvitations = pgTable("reorder_invitations", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  customerId: varchar("customer_id").notNull(),
  productId: varchar("product_id").notNull(),
  // SHA-256-hash av klartekst-nonce. Kolonnen heter `nonce` for å matche
  // task-spec, men inneholder altså aldri rå nonce.
  nonce: text("nonce").notNull(),
  intervalDays: integer("interval_days").notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  usedAt: timestamp("used_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("reorder_invitations_nonce_uq").on(table.nonce),
  index("reorder_invitations_customer_idx").on(table.customerId, table.createdAt),
  index("reorder_invitations_customer_product_idx").on(table.customerId, table.productId, table.createdAt),
  // Task #786 — Idempotens er APP-styrt (se `createInvitationForCandidate`
  // sin 14-dagers cooldown over `createdAt`). Vi kan ikke lage en
  // partial unique index for "aktiv og ikke-utløpt" fordi Postgres
  // partial indexes ikke kan referere `now()`. En index med kun
  // `WHERE used_at IS NULL` ville blokkert nye invitasjoner permanent
  // når forrige utløp uten å bli brukt — derfor har vi den ikke.
  // Race-vern under `confirmReorder` håndteres via UPDATE … WHERE
  // used_at IS NULL inni en `db.transaction` (radlås).
]);

export const insertReorderInvitationSchema = createInsertSchema(reorderInvitations).omit({
  id: true,
  createdAt: true,
  usedAt: true,
});
export type InsertReorderInvitation = z.infer<typeof insertReorderInvitationSchema>;
export type ReorderInvitation = typeof reorderInvitations.$inferSelect;

// ---------------------------------------------------------------------
// Replenishment-prediksjon med ferdig handlekurv-lenke.
//
// `replenishment_predictions` lagrer proaktive prognoser om at en kunde
// er ~7 dager unna å gå tom for et produkt. Hver rad er én syklus: når
// den er sendt ut (notifiedAt satt) og brukt (status='used') må vi
// vente på neste detektor-runde før vi kan sende en ny.
//
// Forskjell fra `reorder_invitations`:
//   - reorder_invitations sender PÅ forventet tomt-dato (±3 dager) og
//     bygger full ordre-pipeline ved confirm.
//   - replenishment_predictions sender FØR tomt (5–10 dager før) og
//     bare fyller forhåndskurv klient-side; selve kjøpet går gjennom
//     vanlig kasse-flyt.
//
// Throttling håndteres app-side i `generateReplenishmentPredictions`:
//  - Skip hvis aktiv reorder_invitations finnes for (customer, product)
//  - Skip hvis kunden har bestilt produktet siste 7 dager
//  - Skip hvis det allerede finnes en prediksjon med notifiedAt
//    innenfor cooldown-vinduet (default 14 dager).
// ---------------------------------------------------------------------
export const REPLENISHMENT_PREDICTION_STATUSES = ["pending", "sent", "skipped", "used", "expired"] as const;
export type ReplenishmentPredictionStatus = (typeof REPLENISHMENT_PREDICTION_STATUSES)[number];

export const REPLENISHMENT_NOTIFICATION_CHANNELS = ["email", "sms"] as const;
export type ReplenishmentNotificationChannel = (typeof REPLENISHMENT_NOTIFICATION_CHANNELS)[number];

export const replenishmentPredictions = pgTable("replenishment_predictions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  // Multi-front isolasjon. Null = legacy / global; vi forsøker å sette
  // den til kundens siste-ordre.frontId så admin-siden kan filtrere per
  // butikk.
  frontId: varchar("front_id"),
  customerId: varchar("customer_id").notNull(),
  productId: varchar("product_id").notNull(),
  // Median-intervallet vi har observert mellom kundens kjøp av dette
  // produktet — kopiert fra detektorens PatternCandidate.
  intervalDays: integer("interval_days").notNull(),
  // Tidsstempel for siste observerte kjøp (basis for prognosen).
  lastOrderAt: timestamp("last_order_at").notNull(),
  // Forventet tomt-dato = lastOrderAt + intervalDays. Brukes til å
  // sortere/grupere admin-listen ("0–7 / 8–14 / 15–30 dager").
  predictedRunoutAt: timestamp("predicted_runout_at").notNull(),
  // Antall vi anbefaler i forhåndskurven (default 1; senere kan vi
  // utlede dette fra siste ordrelinje sin quantity).
  expectedQuantity: integer("expected_quantity").notNull().default(1),
  // Sist betalt enhetspris i minor-enheter — brukes for å vise verdi
  // i admin-kø-en. Ikke alltid tilgjengelig (gamle ordre kan mangle
  // pris).
  lastUnitPriceMinor: integer("last_unit_price_minor"),
  // pending → vi har generert raden, men ikke sendt varsel ennå
  //          (eller den er manuelt skippet av admin).
  // sent    → varsel sendt; venter på klikk
  // skipped → admin valgte "hopp over denne syklusen"
  // used    → kunden klikket lenken og kurven ble fylt
  // expired → expiresAt har passert uten klikk
  status: text("status").notNull().default("pending"),
  // Kanaler vi faktisk fikk sendt på (email, sms). Tom = ikke sendt.
  notifiedChannels: text("notified_channels").array().notNull().default(sql`ARRAY[]::text[]`),
  notifiedAt: timestamp("notified_at"),
  usedAt: timestamp("used_at"),
  // Lenken er gyldig fra createdAt → expiresAt. Default = 14 dager etter
  // generering (slik at vi dekker hele "0-14 dager før tomt"-vinduet
  // også hvis kunden klikker etter at de gikk tom).
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("replenishment_predictions_front_status_idx").on(table.frontId, table.status),
  index("replenishment_predictions_customer_product_idx").on(table.customerId, table.productId, table.createdAt),
  index("replenishment_predictions_runout_idx").on(table.predictedRunoutAt),
]);

export const insertReplenishmentPredictionSchema = createInsertSchema(replenishmentPredictions).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  notifiedAt: true,
  usedAt: true,
});
export type InsertReplenishmentPrediction = z.infer<typeof insertReplenishmentPredictionSchema>;
export type ReplenishmentPrediction = typeof replenishmentPredictions.$inferSelect;

// ---------------------------------------------------------------------
// Task #785 — AR-lett "før-etter"-overlay for fargevalg på Ditt Produkt.
//
// Hver rad er én generering: kunden lastet opp et bilde, valgte en
// fargenyanse, og vi kjørte OpenAI image-edit. `inputImageKey` peker på
// objekt i privat object-storage (`<private-dir>/try-on/in/<id>.png`),
// og `outputImageKey` på det genererte resultatet (`/try-on/out/...`).
// `frontId` er obligatorisk så vi kan rate-limit + filtrere per butikk.
// `customerId` er null inntil kunden eventuelt logger inn / kjøper.
// `expiresAt` settes til createdAt + 24t; en cron-jobb sletter både rad
// og objekt i storage etter at expiresAt er passert (GDPR-krav).
// ---------------------------------------------------------------------
export const TRY_ON_SESSION_STATUSES = ["pending", "ready", "failed"] as const;
export type TryOnSessionStatus = (typeof TRY_ON_SESSION_STATUSES)[number];

export const tryOnSessions = pgTable("try_on_sessions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  frontId: varchar("front_id").notNull(),
  customerId: varchar("customer_id"),
  productId: varchar("product_id").notNull(),
  inputImageKey: text("input_image_key").notNull(),
  outputImageKey: text("output_image_key"),
  colorHex: text("color_hex").notNull(),
  status: text("status").notNull().default("pending"),
  errorMessage: text("error_message"),
  ipHash: text("ip_hash"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  expiresAt: timestamp("expires_at").notNull(),
}, (table) => [
  index("try_on_sessions_front_idx").on(table.frontId),
  index("try_on_sessions_front_product_idx").on(table.frontId, table.productId),
  index("try_on_sessions_expires_idx").on(table.expiresAt),
  index("try_on_sessions_ip_hash_idx").on(table.ipHash, table.createdAt),
]);

export const insertTryOnSessionSchema = createInsertSchema(tryOnSessions).omit({
  id: true,
  createdAt: true,
});
export type InsertTryOnSession = z.infer<typeof insertTryOnSessionSchema>;
export type TryOnSession = typeof tryOnSessions.$inferSelect;

// ---------------------------------------------------------------------
// Task #822 — BNPL (Klarna pay_later/pay_over_time + Vipps Senere) per
// front. En rad per (frontId, method). `enabled=false` = ikke tilbudt.
// Beløp i øre. `allowedSegments` snevrer inn (tom = alle). `minOrderLines`
// bruker antall ordrelinjer som filter.
// ---------------------------------------------------------------------
export const BNPL_METHODS = [
  "klarna_pay_now",
  "klarna_pay_later",
  "klarna_pay_over_time",
  "vipps_senere",
] as const;
export type BnplMethod = (typeof BNPL_METHODS)[number];

export const frontBnplConfig = pgTable("front_bnpl_config", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  frontId: varchar("front_id").notNull(),
  method: text("method").notNull(),
  enabled: boolean("enabled").notNull().default(false),
  minOrderMinor: integer("min_order_minor").notNull().default(0),
  maxOrderMinor: integer("max_order_minor").notNull().default(0),
  allowedSegments: text("allowed_segments").array().notNull().default(sql`ARRAY[]::text[]`),
  minOrderLines: integer("min_order_lines").notNull().default(0),
  installmentMonths: integer("installment_months").notNull().default(6),
  updatedBy: varchar("updated_by"),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("front_bnpl_config_front_method_uq").on(table.frontId, table.method),
  index("front_bnpl_config_front_idx").on(table.frontId),
]);

export const insertFrontBnplConfigSchema = createInsertSchema(frontBnplConfig).omit({
  id: true,
  updatedAt: true,
});
export type InsertFrontBnplConfig = z.infer<typeof insertFrontBnplConfigSchema>;
export type FrontBnplConfig = typeof frontBnplConfig.$inferSelect;

export const frontBnplConfigEvents = pgTable("front_bnpl_config_events", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  frontId: varchar("front_id").notNull(),
  method: text("method").notNull(),
  action: text("action").notNull(),
  beforeJson: jsonb("before_json"),
  afterJson: jsonb("after_json"),
  actorId: varchar("actor_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("front_bnpl_config_events_front_idx").on(table.frontId),
  index("front_bnpl_config_events_created_idx").on(table.createdAt),
]);
export type FrontBnplConfigEvent = typeof frontBnplConfigEvents.$inferSelect;

// ---------------------------------------------------------------------
// Task #819 — Hjemskjerm per rolle og globalt søk.
//
// `admin_home_layouts` lagrer hvilke widgets en rolle ser, i hvilken
// rekkefølge, per (front, rolle). En rad pr. (frontId | NULL, role).
// Task #869 — utvidet med `userId`-kolonne for personlige overstyringer:
//   userId IS NULL  → rolle-default (gjelder alle med samme rolle)
//   userId IS NOT NULL → personlig layout som overstyrer rolle-defaulten
// `admin_user_prefs` lagrer per-bruker UX-preferanser: nylig besøkte
// admin-ruter (FIFO, max 12) og favoritter (bruker-styrt).
// ---------------------------------------------------------------------
export const adminHomeLayouts = pgTable("admin_home_layouts", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  frontId: varchar("front_id"),
  role: text("role").notNull(),
  // Task #869 — NULL = rolle-default, satt = personlig overstyring.
  userId: varchar("user_id"),
  widgets: text("widgets").array().notNull().default(sql`ARRAY[]::text[]`),
  hidden: text("hidden").array().notNull().default(sql`ARRAY[]::text[]`),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
  updatedBy: varchar("updated_by"),
}, (table) => [
  index("admin_home_layouts_front_role_idx").on(table.frontId, table.role),
  index("admin_home_layouts_user_idx").on(table.userId),
]);

export const insertAdminHomeLayoutSchema = createInsertSchema(adminHomeLayouts).omit({
  id: true,
  updatedAt: true,
});
export type InsertAdminHomeLayout = z.infer<typeof insertAdminHomeLayoutSchema>;
export type AdminHomeLayout = typeof adminHomeLayouts.$inferSelect;

export const adminUserPrefs = pgTable("admin_user_prefs", {
  userId: varchar("user_id").primaryKey(),
  recentRoutes: text("recent_routes").array().notNull().default(sql`ARRAY[]::text[]`),
  favorites: text("favorites").array().notNull().default(sql`ARRAY[]::text[]`),
  // Task #1135 — per-bruker rekkefølge/skjul av seksjoner i Nettbutikk-dashbordet.
  // Form: { order: string[], hidden: string[] } — kjente section-keys defineres
  // i klienten (NETTBUTIKK_SECTION_KEYS).
  nettbutikkLayout: jsonb("nettbutikk_layout"),
  // Task #1653 — per-bruker hjemskjerm-preferanser som skal følge brukeren
  // på tvers av nettlesere/enheter (f.eks. «bekreft før fjerning via
  // søppelkasse-dra»). Form: { confirmTrashRemoval?: boolean }.
  homePrefs: jsonb("home_prefs"),
  // Task #2957 — Per-bruker pinnede moduler + rekkefølge på
  // Modul-katalog-siden (`/admin/matrixcore/moduler`). Lagres som ordnet
  // string[] av modul-IDer (f.eks. "matrixcore/ai") slik at favoritter
  // og drag-and-drop-rekkefølgen følger brukeren mellom nettlesere og
  // enheter. localStorage brukes som offline-fallback før innlogging /
  // ved hentefeil.
  modulerPinned: text("moduler_pinned").array().notNull().default(sql`ARRAY[]::text[]`),
  // Task #2962 — Per-bruker valg av kompakt rad-tetthet i modul-listen
  // på Modul-katalog-siden. Lagret som boolean (default false = full).
  // localStorage brukes som offline-fallback før innlogging / ved
  // hentefeil slik at valget reflekteres umiddelbart i UI.
  modulerListeKompakt: boolean("moduler_liste_kompakt").notNull().default(false),
  // Task #2963 — Per-bruker valg av sorterings-kolonne+retning og
  // visnings-modus (kort/liste) på modul-listen. URL beholdes som
  // delbar-lenke-fallback, men sannhetskilden flyttes hit slik at en
  // bruker som åpner siden på en ny enhet får samme visning.
  // Format på `modulerListeSort`: "<kolonne>:<retning>", f.eks.
  // "navn:asc". `modulerVisModus`: "kort" eller "liste". NULL = ikke
  // satt enda — klienten faller tilbake til URL / default.
  modulerListeSort: text("moduler_liste_sort"),
  modulerVisModus: text("moduler_vis_modus"),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const insertAdminUserPrefsSchema = createInsertSchema(adminUserPrefs).omit({
  updatedAt: true,
});
export type InsertAdminUserPrefs = z.infer<typeof insertAdminUserPrefsSchema>;
export type AdminUserPrefs = typeof adminUserPrefs.$inferSelect;

// ---------------------------------------------------------------------
// Task #823 — Inntekts-prognose 30/60/90 dager.
// Snapshot-tabell som lagrer den nattlige forecast-jobben per front +
// horisont (30/60/90). Prognosen genereres av server/services/income-
// forecast.ts og leses av admin-siden + CSV/e-post-eksport.
// ---------------------------------------------------------------------
export const incomeForecastSnapshots = pgTable("income_forecast_snapshots", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  frontId: varchar("front_id"),
  horizon: integer("horizon").notNull(),
  generatedAt: timestamp("generated_at").defaultNow().notNull(),
  modelVersion: text("model_version").notNull().default("regression-v1"),
  // Daglige arrays — JSON. historyDates er YYYY-MM-DD-strenger i Europe/Oslo.
  historyDates: jsonb("history_dates").notNull().default(sql`'[]'::jsonb`),
  historyOneTime: jsonb("history_one_time").notNull().default(sql`'[]'::jsonb`),
  historySubscription: jsonb("history_subscription").notNull().default(sql`'[]'::jsonb`),
  historyAdDriven: jsonb("history_ad_driven").notNull().default(sql`'[]'::jsonb`),
  forecastDates: jsonb("forecast_dates").notNull().default(sql`'[]'::jsonb`),
  forecastP10: jsonb("forecast_p10").notNull().default(sql`'[]'::jsonb`),
  forecastP50: jsonb("forecast_p50").notNull().default(sql`'[]'::jsonb`),
  forecastP90: jsonb("forecast_p90").notNull().default(sql`'[]'::jsonb`),
  forecastSubscription: jsonb("forecast_subscription").notNull().default(sql`'[]'::jsonb`),
  total30P50: integer("total_30_p50").notNull().default(0),
  total60P50: integer("total_60_p50").notNull().default(0),
  total90P50: integer("total_90_p50").notNull().default(0),
  total30P10: integer("total_30_p10").notNull().default(0),
  total30P90: integer("total_30_p90").notNull().default(0),
  total60P10: integer("total_60_p10").notNull().default(0),
  total60P90: integer("total_60_p90").notNull().default(0),
  total90P10: integer("total_90_p10").notNull().default(0),
  total90P90: integer("total_90_p90").notNull().default(0),
  // Per-horisont splitt mellom engangs/abonnement/ad-driven (se buildForecast).
  // Form: { "30": { oneTime, subscription, adDriven }, "60": ..., "90": ... }
  totalsSplit: jsonb("totals_split").notNull().default(sql`'{}'::jsonb`),
  confidencePercent: real("confidence_percent").notNull().default(0),
  // AI-tolkning. Form: { headline, risks: [{level,title,detail,source}], fallback }
  aiSummary: jsonb("ai_summary"),
  aiProvider: text("ai_provider"),
  // Task #831 — A/B-sammenligning mellom regression-v1 og holt-winters-v1.
  // Form: { selected: string, models: [{ version, p50: number[], totals: {30,60,90}, mape }] }
  modelComparison: jsonb("model_comparison"),
}, (table) => [
  index("income_forecast_front_idx").on(table.frontId),
  index("income_forecast_horizon_idx").on(table.frontId, table.horizon, table.generatedAt),
  index("income_forecast_generated_idx").on(table.generatedAt),
]);

export const insertIncomeForecastSnapshotSchema = createInsertSchema(incomeForecastSnapshots).omit({
  id: true,
  generatedAt: true,
});
export type InsertIncomeForecastSnapshot = z.infer<typeof insertIncomeForecastSnapshotSchema>;
export type IncomeForecastSnapshot = typeof incomeForecastSnapshots.$inferSelect;

// ---------------------------------------------------------------------
// Task #937 — Søke-analyse: lagre on-site søk + klikk slik at editorer
// ser hvilke spørringer som faktisk leder til produkt-klikk, og hvilke
// som returnerer treff men ingen klikker.
//
// Vi lagrer to event-typer:
//   - "search_performed" — Sok-siden har vist treff for `query` (impression)
//   - "search_click"     — kunden klikket et spesifikt produkt fra
//                          søkeresultatet (kommer fra `product_click`
//                          med `source = "search_result"` i payload).
//   - "search_impression" — Task #2012 (SS-2): én rad per synlig treff
//                           på søke-/resultat-side med `position`-felt
//                           slik at SS-4 kan beregne CTR per posisjon.
//
// `query_norm` er trimmet+lowercased så aggregering grupperer
// "Tan", "tan " og "TAN" sammen. Original-tekst beholdes for visning.
// ---------------------------------------------------------------------
export const searchAnalyticsEvents = pgTable("search_analytics_events", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  frontId: varchar("front_id"),
  eventName: text("event_name").notNull(),
  queryText: text("query_text").notNull(),
  queryNorm: text("query_norm").notNull(),
  productId: varchar("product_id"),
  productSlug: text("product_slug"),
  resultCount: integer("result_count"),
  // Task #2012 (SS-2) — 0-basert posisjon i resultatlisten for
  // `search_impression` og `search_click`. NULL for `search_performed`
  // (oversiktsevent uten konkret treff).
  position: integer("position"),
  visitorHash: text("visitor_hash"),
  customerId: varchar("customer_id"),
  url: text("url"),
  // Task #2016 (SS-6) — språk-deteksjon (`nb`/`en`/`other`) via franc-min
  // på `query_norm`, AB-variant (`<experimentId>::<variantKey>`) og
  // bot-flagg-markør for å gjemme bot-genererte rader fra default-rapporten.
  language: text("language"),
  abVariant: text("ab_variant"),
  botFlagged: boolean("bot_flagged").notNull().default(false),
  // Task #2068 — Opphav for søke-eventet (f.eks. `trending`, `suggest`,
  // `direct`). For `search_performed` settes verdien fra `payload.source`
  // som klienten sender (Task #2057 fyrer `source: "trending"` fra
  // trending-widgeten). For `search_click` arver vi den fra siste
  // `search_performed` for samme (visitor, query_norm) innen 30 min, slik
  // at admin-rapporten kan beregne CTR og konvertering pr. kilde.
  source: text("source"),
  // Task #2014 / #2381 — Utvidet event-modell. Ensure-skriptet i
  // `server/services/search-analytics-events-ensure.ts` opprettet disse
  // idempotent; nå deklarert i Drizzle slik at `db:push` ikke dropper dem.
  queryId: varchar("query_id"),
  tookMs: integer("took_ms"),
  hadTypoCorrection: boolean("had_typo_correction"),
  deviceClass: text("device_class"),
  fromQuery: text("from_query"),
  sessionId: text("session_id"),
  visitorId: text("visitor_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("search_analytics_events_query_idx").on(table.queryNorm),
  index("search_analytics_events_event_idx").on(table.eventName),
  index("search_analytics_events_created_idx").on(table.createdAt),
  index("search_analytics_events_front_idx").on(table.frontId),
  index("search_analytics_events_language_idx").on(table.language),
  index("search_analytics_events_ab_variant_idx").on(table.abVariant),
  index("search_analytics_events_bot_flagged_idx").on(table.botFlagged),
  index("search_analytics_events_source_idx").on(table.source),
  index("search_analytics_events_query_id_idx").on(table.queryId),
  index("search_analytics_events_visitor_created_idx").on(table.visitorHash, table.createdAt),
]);

export const SEARCH_ANALYTICS_EVENT_NAMES = [
  "search_performed",
  "search_click",
  "search_impression",
] as const;
export type SearchAnalyticsEventName = typeof SEARCH_ANALYTICS_EVENT_NAMES[number];

export const insertSearchAnalyticsEventSchema = createInsertSchema(searchAnalyticsEvents, {
  eventName: z.enum(SEARCH_ANALYTICS_EVENT_NAMES),
  queryText: z.string().min(1).max(256),
  queryNorm: z.string().min(1).max(256),
}).omit({ id: true, createdAt: true });
export type InsertSearchAnalyticsEvent = z.infer<typeof insertSearchAnalyticsEventSchema>;
export type SearchAnalyticsEvent = typeof searchAnalyticsEvents.$inferSelect;

// ---------------------------------------------------------------------
// 18. Søke-synonymer + redirects — Task #2013 (SS-3).
//
// `search_synonyms`: Liste av synonym-grupper. Hver rad er ETT bånd av
// likeverdige termer (`tabletter ↔ kapsler ↔ piller`). Søke-tjenesten
// ekspanderer queryen via gruppen før FTS-bygging. `front_id = NULL`
// betyr global gruppe (gjelder alle fronter); ellers per-front.
//
// `search_redirects`: Hvis en (norm) query matcher en redirect, sender
// vi brukeren rett til en URL i stedet for resultatlisten.
// `match_mode = "exact"` matcher hele queryen, `prefix` matcher hvis
// queryen starter med `query_norm`.
// ---------------------------------------------------------------------
export const searchSynonyms = pgTable("search_synonyms", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  frontId: varchar("front_id"),
  terms: text("terms").array().notNull().default(sql`'{}'::text[]`),
  note: text("note"),
  updatedBy: varchar("updated_by"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("search_synonyms_front_idx").on(table.frontId),
]);

export const insertSearchSynonymSchema = createInsertSchema(searchSynonyms, {
  terms: z.array(z.string().min(1).max(64)).min(2).max(32),
}).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertSearchSynonym = z.infer<typeof insertSearchSynonymSchema>;
export type SearchSynonym = typeof searchSynonyms.$inferSelect;

export const SEARCH_REDIRECT_MATCH_MODES = ["exact", "prefix"] as const;
export type SearchRedirectMatchMode = (typeof SEARCH_REDIRECT_MATCH_MODES)[number];

export const searchRedirects = pgTable("search_redirects", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  frontId: varchar("front_id"),
  queryNorm: text("query_norm").notNull(),
  targetUrl: text("target_url").notNull(),
  matchMode: text("match_mode").notNull().default("exact"),
  note: text("note"),
  updatedBy: varchar("updated_by"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("search_redirects_front_idx").on(table.frontId),
  // NB: ekte uniqueness håndteres i ensure-SQL i
  // server/services/search-synonyms-redirects.ts via et expression-
  // index (`COALESCE(front_id,'')`) slik at globale rader (front_id IS
  // NULL) faktisk dedupes. Drizzle kan ikke uttrykke COALESCE-index.
  index("search_redirects_front_query_idx").on(table.frontId, table.queryNorm),
]);

export const insertSearchRedirectSchema = createInsertSchema(searchRedirects, {
  queryNorm: z.string().min(1).max(256),
  targetUrl: z.string().min(1).max(512),
  matchMode: z.enum(SEARCH_REDIRECT_MATCH_MODES),
}).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertSearchRedirect = z.infer<typeof insertSearchRedirectSchema>;
export type SearchRedirect = typeof searchRedirects.$inferSelect;

// ---------------------------------------------------------------------
// 19. SS-6 (Task #2016) — AB-eksperimenter for søke-ranking + bot-flagg.
//
// `search_ab_experiments` styrer hvilke ranking-varianter som testes
// mot hverandre. Hver rad er ETT eksperiment med 2..N varianter (JSON
// array) og en `traffic_split`-prosent som styrer hvor stor andel av
// trafikken som er med i eksperimentet (resten faller tilbake til
// `control`-varianten). Variant-tildeling skjer deterministisk per
// (visitor, eksperiment) i `search-ab-experiments.ts` slik at samme
// bruker alltid får samme variant innenfor samme eksperiment.
//
// `search_bot_flags` lagrer visitor-hash-er som har overskredet
// terskelen (>50 unike spørringer på 5 min). Brukes til å filtrere
// admin-rapporten (default: skjul bot-rader; admin kan toggle frem
// "vis bots" for å granske trafikk).
// ---------------------------------------------------------------------
export const SEARCH_AB_EXPERIMENT_STATUSES = ["draft", "active", "paused", "ended"] as const;
export type SearchAbExperimentStatus = (typeof SEARCH_AB_EXPERIMENT_STATUSES)[number];

export const searchAbExperiments = pgTable("search_ab_experiments", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  frontId: varchar("front_id"),
  name: text("name").notNull(),
  description: text("description"),
  // Variants: { key: string, label: string, weights?: { fts?: number, trigram?: number, personalized?: number } }[]
  // `key` brukes som suffix i `search_analytics_events.ab_variant`
  // (`<expId>::<key>`). Minst én variant må hete "control".
  variants: jsonb("variants").$type<Array<{
    key: string;
    label: string;
    weights?: { fts?: number; trigram?: number; personalized?: number };
  }>>().notNull(),
  // Andelen trafikk (0..100) som tildeles eksperimentet. Resten ser
  // ren `control`-variant uten ab_variant-tag.
  trafficSplit: integer("traffic_split").notNull().default(100),
  status: text("status").notNull().default("draft"),
  startsAt: timestamp("starts_at"),
  endsAt: timestamp("ends_at"),
  // Task #2074 — opt-in auto-stopp ved klar signifikant vinner. Når true,
  // setter den nattlige `processSearchAbAutoStop`-jobben status='ended'
  // så snart en variant har p<0.05, lift>0 og minst MIN_SAMPLE søk pr.
  // variant. Vinner-key og tidspunkt lagres så admin kan se hva som ble
  // valgt (audit_logs har full kontekst inkl. p-verdi/lift).
  autoStopOnWinner: boolean("auto_stop_on_winner").notNull().default(false),
  // Task #2173 — opt-in: når auto-stoppet, rull også ut vinner-variantens
  // weights som ny baseline for front (persisteres i system_settings under
  // search_ranking_baseline:<frontId|__global__>). Default false — admin
  // må eksplisitt velge å lukke loopen.
  autoRolloutWinner: boolean("auto_rollout_winner").notNull().default(false),
  autoStopWinnerKey: text("auto_stop_winner_key"),
  autoStopDecidedAt: timestamp("auto_stop_decided_at"),
  autoRolloutAppliedAt: timestamp("auto_rollout_applied_at"),
  createdBy: varchar("created_by"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("search_ab_experiments_front_idx").on(table.frontId),
  index("search_ab_experiments_status_idx").on(table.status),
]);

export const insertSearchAbExperimentSchema = createInsertSchema(searchAbExperiments, {
  name: z.string().min(1).max(120),
  variants: z.array(z.object({
    key: z.string().min(1).max(64).regex(/^[a-z0-9_-]+$/i),
    label: z.string().min(1).max(120),
    weights: z.object({
      fts: z.number().min(0).max(5).optional(),
      trigram: z.number().min(0).max(5).optional(),
      personalized: z.number().min(0).max(5).optional(),
    }).optional(),
  })).min(2).max(8).refine(
    (v) => v.some((x) => x.key === "control"),
    { message: "minst én variant må ha key='control'" },
  ).refine(
    (v) => new Set(v.map((x) => x.key)).size === v.length,
    { message: "variant-keys må være unike" },
  ),
  trafficSplit: z.number().int().min(0).max(100),
  status: z.enum(SEARCH_AB_EXPERIMENT_STATUSES),
}).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertSearchAbExperiment = z.infer<typeof insertSearchAbExperimentSchema>;
export type SearchAbExperiment = typeof searchAbExperiments.$inferSelect;

export const searchBotFlags = pgTable("search_bot_flags", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  frontId: varchar("front_id"),
  visitorHash: text("visitor_hash").notNull(),
  uniqueQueryCount: integer("unique_query_count").notNull(),
  windowStartedAt: timestamp("window_started_at").notNull(),
  reason: text("reason").notNull().default("query_burst"),
  firstFlaggedAt: timestamp("first_flagged_at").defaultNow().notNull(),
  lastSeenAt: timestamp("last_seen_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("search_bot_flags_visitor_unq").on(table.visitorHash, table.frontId),
  index("search_bot_flags_front_idx").on(table.frontId),
  index("search_bot_flags_last_seen_idx").on(table.lastSeenAt),
]);

export type SearchBotFlag = typeof searchBotFlags.$inferSelect;

// ---------------------------------------------------------------------
// Task #2081 — Konfig for nattlig overvåkning av søke-kilders
// konvertering. Lagres i system_settings under
// `SEARCH_SOURCE_DROP_ALERT_CONFIG`. Jobben sammenligner siste
// `windowDays` mot forrige like lange vindu pr. kilde
// (`attribution_meta->>'search_source'` for ordre, `source` for events).
// ---------------------------------------------------------------------
export const searchSourceDropAlertConfigSchema = z.object({
  enabled: z.boolean().default(true),
  windowDays: z.number().int().min(1).max(60).default(7),
  // Relativt fall i kjøps-rate (orders / searches) for å trigge alarm.
  // 0.5 betyr "kjøps-raten har falt mer enn 50 % vs. forrige periode".
  dropPct: z.number().min(0.05).max(1).default(0.5),
  // Kilden må ha minst dette antall søk i ett av vinduene for å bli
  // vurdert — beskytter mot støy fra lavtrafikk-kilder.
  minSearches: z.number().int().min(1).default(200),
  // Forrige periode må ha hatt en kjøps-rate på minst dette nivået,
  // ellers er fallet meningsløst (0.005 = 0,5 %).
  minBaselineRate: z.number().min(0).max(1).default(0.005),
  maxAlertsPerRun: z.number().int().min(1).max(100).default(20),
  // Valgfri e-post-mottaker. Hvis tom sender vi kun inbox-signal.
  notifyEmail: z.string().email().nullable().optional(),
  updatedAt: z.string().optional(),
  updatedBy: z.string().optional(),
});
export type SearchSourceDropAlertConfig = z.infer<typeof searchSourceDropAlertConfigSchema>;
export const DEFAULT_SEARCH_SOURCE_DROP_ALERT_CONFIG: SearchSourceDropAlertConfig = {
  enabled: true,
  windowDays: 7,
  dropPct: 0.5,
  minSearches: 200,
  minBaselineRate: 0.005,
  maxAlertsPerRun: 20,
  notifyEmail: null,
};
