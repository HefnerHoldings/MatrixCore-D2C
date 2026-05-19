// Task #2489 — Idempotent CREATE TABLE for observability-tabellene.
// Speiler `shared/schema/observability.ts` så friske DB-er som ikke har
// kjørt `npm run db:push` ennå (typisk test/CI) får tabellene ved boot.
import { sql } from "drizzle-orm";
import { db } from "../../db";

export async function ensureObservabilityTables(): Promise<void> {
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS ai_cost_events (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id varchar,
      organization_id varchar,
      front_id varchar,
      module text NOT NULL,
      provider text NOT NULL,
      model text NOT NULL,
      input_tokens integer NOT NULL DEFAULT 0,
      output_tokens integer NOT NULL DEFAULT 0,
      cost_usd double precision NOT NULL DEFAULT 0,
      request_id varchar,
      correlation_id varchar,
      latency_ms integer,
      status text NOT NULL DEFAULT 'ok',
      error_message text,
      created_at timestamp DEFAULT now() NOT NULL
    )
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS ai_cost_events_tenant_created_idx ON ai_cost_events (tenant_id, created_at DESC)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS ai_cost_events_module_idx ON ai_cost_events (tenant_id, module, created_at DESC)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS ai_cost_events_model_idx ON ai_cost_events (tenant_id, model, created_at DESC)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS ai_cost_events_request_idx ON ai_cost_events (request_id)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS ai_cost_events_created_idx ON ai_cost_events (created_at DESC)`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS tenant_errors (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id varchar,
      organization_id varchar,
      front_id varchar,
      request_id varchar,
      method text,
      path text,
      status_code integer,
      error_name text,
      error_message text NOT NULL,
      stack_trace text,
      source text NOT NULL DEFAULT 'express',
      user_agent text,
      ip_address text,
      acknowledged_at timestamp,
      acknowledged_by varchar,
      created_at timestamp DEFAULT now() NOT NULL
    )
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS tenant_errors_tenant_created_idx ON tenant_errors (tenant_id, created_at DESC)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS tenant_errors_unacked_idx ON tenant_errors (tenant_id, acknowledged_at)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS tenant_errors_status_idx ON tenant_errors (status_code)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS tenant_errors_request_idx ON tenant_errors (request_id)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS tenant_errors_created_idx ON tenant_errors (created_at DESC)`);
  // Task #2758 — fingerprint for Sentry-stil dedup.
  await db.execute(sql`ALTER TABLE tenant_errors ADD COLUMN IF NOT EXISTS fingerprint varchar`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS tenant_errors_fingerprint_idx ON tenant_errors (tenant_id, fingerprint, created_at DESC)`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS tenant_error_groups (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id varchar,
      fingerprint varchar NOT NULL,
      error_name text,
      error_message text,
      path text,
      status_code integer,
      occurrences integer NOT NULL DEFAULT 1,
      first_seen_at timestamp DEFAULT now() NOT NULL,
      last_seen_at timestamp DEFAULT now() NOT NULL,
      status text NOT NULL DEFAULT 'open',
      notified_at timestamp,
      resolved_at timestamp,
      resolved_by varchar
    )
  `);
  await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS tenant_error_groups_tenant_fp_uq ON tenant_error_groups (tenant_id, fingerprint)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS tenant_error_groups_tenant_last_seen_idx ON tenant_error_groups (tenant_id, last_seen_at DESC)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS tenant_error_groups_status_idx ON tenant_error_groups (tenant_id, status, last_seen_at DESC)`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS tenant_uptime_incidents (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id varchar NOT NULL,
      component text NOT NULL,
      status text NOT NULL DEFAULT 'investigating',
      severity text NOT NULL DEFAULT 'minor',
      title text NOT NULL,
      description text,
      updates jsonb DEFAULT '[]'::jsonb,
      started_at timestamp DEFAULT now() NOT NULL,
      resolved_at timestamp,
      created_by varchar,
      created_at timestamp DEFAULT now() NOT NULL,
      updated_at timestamp DEFAULT now() NOT NULL
    )
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS tenant_uptime_incidents_tenant_idx ON tenant_uptime_incidents (tenant_id, started_at DESC)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS tenant_uptime_incidents_unresolved_idx ON tenant_uptime_incidents (tenant_id, resolved_at)`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS performance_budgets (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id varchar NOT NULL,
      front_id varchar NOT NULL,
      metric text NOT NULL,
      budget_value double precision NOT NULL,
      violation_rate double precision NOT NULL DEFAULT 0.1,
      window_hours integer NOT NULL DEFAULT 24,
      alert_enabled boolean NOT NULL DEFAULT true,
      created_at timestamp DEFAULT now() NOT NULL,
      updated_at timestamp DEFAULT now() NOT NULL
    )
  `);
  await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS performance_budgets_front_metric_uq ON performance_budgets (front_id, metric)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS performance_budgets_tenant_idx ON performance_budgets (tenant_id)`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS performance_violations (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id varchar,
      front_id varchar NOT NULL,
      metric text NOT NULL,
      observed_value double precision NOT NULL,
      budget_value double precision NOT NULL,
      page_url text,
      user_agent text,
      created_at timestamp DEFAULT now() NOT NULL
    )
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS performance_violations_front_idx ON performance_violations (front_id, created_at DESC)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS performance_violations_metric_idx ON performance_violations (front_id, metric, created_at DESC)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS performance_violations_tenant_idx ON performance_violations (tenant_id, created_at DESC)`);

  // Task #2866 — Unified cost-attribution-tabeller.
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS tenant_cost_events (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id varchar,
      organization_id varchar,
      front_id varchar,
      category text NOT NULL,
      sub_category text,
      quantity double precision NOT NULL DEFAULT 0,
      unit text NOT NULL DEFAULT 'count',
      amount_ore integer NOT NULL DEFAULT 0,
      currency text NOT NULL DEFAULT 'NOK',
      ref_type text,
      ref_id varchar,
      metadata jsonb,
      occurred_at timestamp DEFAULT now() NOT NULL,
      created_at timestamp DEFAULT now() NOT NULL
    )
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS tenant_cost_events_tenant_occurred_idx ON tenant_cost_events (tenant_id, occurred_at DESC)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS tenant_cost_events_category_idx ON tenant_cost_events (tenant_id, category, occurred_at DESC)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS tenant_cost_events_occurred_idx ON tenant_cost_events (occurred_at DESC)`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS tenant_cost_rollups (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id varchar,
      period_start timestamp NOT NULL,
      granularity text NOT NULL DEFAULT 'day',
      category text NOT NULL,
      sub_category text,
      quantity double precision NOT NULL DEFAULT 0,
      amount_ore integer NOT NULL DEFAULT 0,
      event_count integer NOT NULL DEFAULT 0,
      updated_at timestamp DEFAULT now() NOT NULL
    )
  `);
  await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS tenant_cost_rollups_uniq ON tenant_cost_rollups (tenant_id, period_start, granularity, category, sub_category)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS tenant_cost_rollups_period_idx ON tenant_cost_rollups (period_start DESC)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS tenant_cost_rollups_tenant_period_idx ON tenant_cost_rollups (tenant_id, period_start DESC)`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS tenant_cost_budgets (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id varchar NOT NULL,
      category text,
      monthly_budget_ore integer NOT NULL,
      thresholds_pct integer[] NOT NULL DEFAULT ARRAY[80,100]::int[],
      notify_email text,
      created_at timestamp DEFAULT now() NOT NULL,
      updated_at timestamp DEFAULT now() NOT NULL
    )
  `);
  await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS tenant_cost_budgets_uniq ON tenant_cost_budgets (tenant_id, category)`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS tenant_cost_budget_alerts (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      budget_id varchar NOT NULL,
      tenant_id varchar NOT NULL,
      period_month text NOT NULL,
      threshold_pct integer NOT NULL,
      amount_ore_at_trigger integer NOT NULL,
      sent_at timestamp DEFAULT now() NOT NULL
    )
  `);
  await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS tenant_cost_budget_alerts_uniq ON tenant_cost_budget_alerts (budget_id, period_month, threshold_pct)`);
}
