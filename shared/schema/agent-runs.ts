// Task #3145 — Revenue-agenter: infrastruktur for agent_runs-tabell.
//
// agent_runs loggfører hver kjøring av en autonom revenue-agent:
// input, output, modell-versjon, godkjenningsstatus og outcome.
// Dette gir evals-grunnlag for å forbedre agentene over tid.

import { sql } from "drizzle-orm";
import {
  pgTable,
  varchar,
  text,
  integer,
  boolean,
  real,
  timestamp,
  jsonb,
  index,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

export const AGENT_TYPES = [
  "dunning_intelligence",
  "cancellation_save",
  "trial_conversion",
] as const;
export type AgentType = (typeof AGENT_TYPES)[number];

export const AGENT_RUN_OUTCOMES = [
  "pending",
  "success",
  "rejected",
  "no_action",
  "error",
] as const;
export type AgentRunOutcome = (typeof AGENT_RUN_OUTCOMES)[number];

export const agentRuns = pgTable(
  "agent_runs",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    tenantId: varchar("tenant_id").notNull().default("matrixcore"),
    agentType: text("agent_type").$type<AgentType>().notNull(),
    // ID til hendelsen som trigget kjøringen (subscription_event id, cancellation_response id, etc.)
    triggeredBy: varchar("triggered_by"),
    // Strukturert input sendt til agenten (customer data, scores, etc.)
    input: jsonb("input").default(sql`'{}'::jsonb`),
    // Strukturert output fra agenten (recommended action, reasoning, etc.)
    output: jsonb("output").default(sql`'{}'::jsonb`),
    // Hvilken modell ble brukt
    modelUsed: text("model_used"),
    // Versjon av prompt-template (for evals)
    promptVersion: text("prompt_version"),
    // Krever menneskelig godkjenning før utførelse
    approvalRequired: boolean("approval_required").notNull().default(false),
    // Hvem godkjente (admin-e-post / "auto")
    approvedBy: text("approved_by"),
    // Tidspunkt for godkjenning / avvisning
    approvedAt: timestamp("approved_at"),
    // Utfall etter at agentens forslag ble gjennomført / avvist
    outcome: text("outcome").$type<AgentRunOutcome>().notNull().default("pending"),
    // Fritekst-notat om utfallet (f.eks. "kunden aksepterte rabatt-tilbud")
    outcomeNote: text("outcome_note"),
    // MRR reddet i ØRE (positiv = reddet, 0 = ukjent/ingen)
    savedMrrOre: integer("saved_mrr_ore").notNull().default(0),
    // Latens for LLM-kallet
    latencyMs: integer("latency_ms"),
    // Estimert kostnad for LLM-kallet i USD
    costUsd: real("cost_usd"),
    // Koblet revenue_action (om en ble opprettet)
    revenueActionId: varchar("revenue_action_id"),
    // Satt første gang godkjennings-varsel ble sendt — forhindrer duplikat-varsler
    notifiedAt: timestamp("notified_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("agent_runs_type_idx").on(t.agentType),
    index("agent_runs_tenant_idx").on(t.tenantId),
    index("agent_runs_triggered_by_idx").on(t.triggeredBy),
    index("agent_runs_outcome_idx").on(t.outcome),
    index("agent_runs_created_at_idx").on(t.createdAt),
    index("agent_runs_revenue_action_idx").on(t.revenueActionId),
  ],
);

export const insertAgentRunSchema = createInsertSchema(agentRuns).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertAgentRun = z.infer<typeof insertAgentRunSchema>;
export type AgentRun = typeof agentRuns.$inferSelect;

// DDL idempotent — bruker samme mønster som subscription-dunning.ts
export const AGENT_RUNS_DDL = sql`
  CREATE TABLE IF NOT EXISTS agent_runs (
    id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id varchar NOT NULL DEFAULT 'matrixcore',
    agent_type text NOT NULL,
    triggered_by varchar,
    input jsonb DEFAULT '{}'::jsonb,
    output jsonb DEFAULT '{}'::jsonb,
    model_used text,
    prompt_version text,
    approval_required boolean NOT NULL DEFAULT false,
    approved_by text,
    approved_at timestamp,
    outcome text NOT NULL DEFAULT 'pending',
    outcome_note text,
    saved_mrr_ore integer NOT NULL DEFAULT 0,
    latency_ms integer,
    cost_usd real,
    revenue_action_id varchar,
    notified_at timestamp,
    created_at timestamp NOT NULL DEFAULT NOW(),
    updated_at timestamp NOT NULL DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS agent_runs_type_idx ON agent_runs(agent_type);
  CREATE INDEX IF NOT EXISTS agent_runs_tenant_idx ON agent_runs(tenant_id);
  CREATE INDEX IF NOT EXISTS agent_runs_triggered_by_idx ON agent_runs(triggered_by);
  CREATE INDEX IF NOT EXISTS agent_runs_outcome_idx ON agent_runs(outcome);
  CREATE INDEX IF NOT EXISTS agent_runs_created_at_idx ON agent_runs(created_at);
  CREATE INDEX IF NOT EXISTS agent_runs_revenue_action_idx ON agent_runs(revenue_action_id);
`;

// -----------------------------------------------------------------------
// agent_configs — per-agent konfigurasjon (aktivert/deaktivert, policy, etc.)
// -----------------------------------------------------------------------
export const agentConfigs = pgTable(
  "agent_configs",
  {
    agentType: text("agent_type").$type<AgentType>().primaryKey(),
    tenantId: varchar("tenant_id").notNull().default("matrixcore"),
    enabled: boolean("enabled").notNull().default(true),
    // 'low' = auto-execute, 'medium' = require approval, 'high' = always require approval
    approvalThreshold: text("approval_threshold").notNull().default("medium"),
    // Siste prompt-versjon (for sporingl)
    promptVersion: text("prompt_version").notNull().default("v1"),
    // JSON-konfig for agent-spesifikke innstillinger
    config: jsonb("config").default(sql`'{}'::jsonb`),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
    updatedBy: text("updated_by"),
  },
);

export type AgentConfig = typeof agentConfigs.$inferSelect;

export const AGENT_CONFIGS_DDL = sql`
  CREATE TABLE IF NOT EXISTS agent_configs (
    agent_type text PRIMARY KEY,
    tenant_id varchar NOT NULL DEFAULT 'matrixcore',
    enabled boolean NOT NULL DEFAULT true,
    approval_threshold text NOT NULL DEFAULT 'medium',
    prompt_version text NOT NULL DEFAULT 'v1',
    config jsonb DEFAULT '{}'::jsonb,
    updated_at timestamp NOT NULL DEFAULT NOW(),
    updated_by text
  );
  INSERT INTO agent_configs (agent_type, enabled, approval_threshold, prompt_version)
  VALUES
    ('dunning_intelligence', true, 'medium', 'v1'),
    ('cancellation_save', true, 'medium', 'v1'),
    ('trial_conversion', true, 'low', 'v1')
  ON CONFLICT (agent_type) DO NOTHING;
`;
