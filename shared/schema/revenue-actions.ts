// Task #3144 — Customer Revenue Profile + Revenue Action Queue.
//
// To nye tabeller:
//   customer_revenue_profiles — daglig beregnet "helse-score" per kunde
//   revenue_actions          — operativ handlings-kø med approve/avvis/fullfør
//
// Scoring-modell v1 er regelbasert (se server/scheduler/revenue-health-scoring.ts).
// Alle pris-felter er ØRE (se kritiske konvensjoner i replit.md).

import { sql } from "drizzle-orm";
import {
  pgTable,
  varchar,
  text,
  integer,
  boolean,
  timestamp,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

// -----------------------------------------------------------------------
// customer_revenue_profiles — health scores per kunde, oppdatert daglig.
// -----------------------------------------------------------------------
export const customerRevenueProfiles = pgTable(
  "customer_revenue_profiles",
  {
    customerId: varchar("customer_id").primaryKey(),
    tenantId: varchar("tenant_id").notNull().default("matrixcore"),
    // 0–100, høyere = sunnere betalingsatferd
    paymentHealthScore: integer("payment_health_score").notNull().default(100),
    // 0–100, høyere = mer aktiv bruk / kjøp
    usageHealthScore: integer("usage_health_score").notNull().default(100),
    // 0.0–1.0 (behold som int 0–100 for enkel filtrering)
    churnProbability: integer("churn_probability").notNull().default(0),
    // 0–100, potensiell verdi-økning
    expansionPotential: integer("expansion_potential").notNull().default(0),
    // Summen av aktive abonnementers recurring_amount i ØRE
    totalMrrOre: integer("total_mrr_ore").notNull().default(0),
    // Beregnet LTV i ØRE
    ltvOre: integer("ltv_ore").notNull().default(0),
    // 'paid' | 'failed' | 'pending' | 'none'
    lastPaymentStatus: text("last_payment_status"),
    // null = ingen aktiv dunning
    openDunningStage: text("open_dunning_stage"),
    lastCalculatedAt: timestamp("last_calculated_at").notNull().defaultNow(),
  },
  (t) => [
    index("crp_tenant_idx").on(t.tenantId),
    index("crp_churn_idx").on(t.churnProbability),
    index("crp_payment_health_idx").on(t.paymentHealthScore),
  ],
);

export const insertCustomerRevenueProfileSchema = createInsertSchema(customerRevenueProfiles).omit({
  lastCalculatedAt: true,
});
export type InsertCustomerRevenueProfile = z.infer<typeof insertCustomerRevenueProfileSchema>;
export type CustomerRevenueProfile = typeof customerRevenueProfiles.$inferSelect;

// -----------------------------------------------------------------------
// revenue_actions — handlings-kø. Én rad per anbefalt tiltak.
// -----------------------------------------------------------------------
export const REVENUE_ACTION_TYPES = [
  "dunning_follow_up",
  "save_offer",
  "trial_nudge",
  "expansion_prompt",
  "payment_link",
] as const;
export type RevenueActionType = (typeof REVENUE_ACTION_TYPES)[number];

export const REVENUE_ACTION_PRIORITIES = ["high", "medium", "low"] as const;
export type RevenueActionPriority = (typeof REVENUE_ACTION_PRIORITIES)[number];

export const REVENUE_ACTION_STATUSES = ["open", "approved", "done", "dismissed"] as const;
export type RevenueActionStatus = (typeof REVENUE_ACTION_STATUSES)[number];

export const revenueActions = pgTable(
  "revenue_actions",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    tenantId: varchar("tenant_id").notNull().default("matrixcore"),
    customerId: varchar("customer_id").notNull(),
    subscriptionId: varchar("subscription_id"),
    actionType: text("action_type").$type<RevenueActionType>().notNull(),
    priority: text("priority").$type<RevenueActionPriority>().notNull().default("medium"),
    // Claude-generert forklaring av hva som bør gjøres
    suggestedAction: text("suggested_action"),
    // MRR-beløp i ØRE som er i fare
    estimatedMrrAtRiskOre: integer("estimated_mrr_at_risk_ore").notNull().default(0),
    // Kort tekst om forventet effekt av tiltaket
    expectedEffect: text("expected_effect"),
    // Tiltak som krever godkjenning (rabatter, refunds, plan-endringer)
    requiresApproval: boolean("requires_approval").notNull().default(false),
    // Hvem er tiltaket tildelt (admin-e-post / brukernavn)
    assignedTo: text("assigned_to"),
    dueAt: timestamp("due_at"),
    status: text("status").$type<RevenueActionStatus>().notNull().default("open"),
    // Utfalls-notat etter done/dismissed
    outcome: text("outcome"),
    closedAt: timestamp("closed_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("ra_tenant_idx").on(t.tenantId),
    index("ra_customer_idx").on(t.customerId),
    index("ra_status_idx").on(t.status),
    index("ra_priority_idx").on(t.priority),
    index("ra_type_idx").on(t.actionType),
    index("ra_due_idx").on(t.dueAt),
    // Forhindre duplikater: én åpen action per (kunde, type)
    uniqueIndex("ra_customer_type_open_unq").on(t.customerId, t.actionType, t.status).where(
      sql`status = 'open'`,
    ),
  ],
);

export const insertRevenueActionSchema = createInsertSchema(revenueActions).omit({
  id: true,
  createdAt: true,
  closedAt: true,
});
export type InsertRevenueAction = z.infer<typeof insertRevenueActionSchema>;
export type RevenueAction = typeof revenueActions.$inferSelect;

// DDL som opprettes idempotent i app-starten (sikrer at partial conditional index støttes)
export const REVENUE_ACTIONS_DDL = sql`
  CREATE TABLE IF NOT EXISTS customer_revenue_profiles (
    customer_id varchar PRIMARY KEY,
    tenant_id varchar NOT NULL DEFAULT 'matrixcore',
    payment_health_score integer NOT NULL DEFAULT 100,
    usage_health_score integer NOT NULL DEFAULT 100,
    churn_probability integer NOT NULL DEFAULT 0,
    expansion_potential integer NOT NULL DEFAULT 0,
    total_mrr_ore integer NOT NULL DEFAULT 0,
    ltv_ore integer NOT NULL DEFAULT 0,
    last_payment_status text,
    open_dunning_stage text,
    last_calculated_at timestamp NOT NULL DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS crp_tenant_idx ON customer_revenue_profiles(tenant_id);
  CREATE INDEX IF NOT EXISTS crp_churn_idx ON customer_revenue_profiles(churn_probability);
  CREATE INDEX IF NOT EXISTS crp_payment_health_idx ON customer_revenue_profiles(payment_health_score);

  CREATE TABLE IF NOT EXISTS revenue_actions (
    id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id varchar NOT NULL DEFAULT 'matrixcore',
    customer_id varchar NOT NULL,
    subscription_id varchar,
    action_type text NOT NULL,
    priority text NOT NULL DEFAULT 'medium',
    suggested_action text,
    estimated_mrr_at_risk_ore integer NOT NULL DEFAULT 0,
    expected_effect text,
    requires_approval boolean NOT NULL DEFAULT false,
    assigned_to text,
    due_at timestamp,
    status text NOT NULL DEFAULT 'open',
    outcome text,
    closed_at timestamp,
    created_at timestamp NOT NULL DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS ra_tenant_idx ON revenue_actions(tenant_id);
  CREATE INDEX IF NOT EXISTS ra_customer_idx ON revenue_actions(customer_id);
  CREATE INDEX IF NOT EXISTS ra_status_idx ON revenue_actions(status);
  CREATE INDEX IF NOT EXISTS ra_priority_idx ON revenue_actions(priority);
  CREATE INDEX IF NOT EXISTS ra_type_idx ON revenue_actions(action_type);
  CREATE INDEX IF NOT EXISTS ra_due_idx ON revenue_actions(due_at);
  CREATE UNIQUE INDEX IF NOT EXISTS ra_customer_type_open_unq
    ON revenue_actions(customer_id, action_type, status)
    WHERE status = 'open';
`;
