// Task #2864 — Ensure-shim for edge-gate-tabeller.
//
// Speiler Drizzle-definisjonen i `shared/schema/edge-gate.ts` for friske
// DB-er som ikke har kjørt `npm run db:push` ennå. Sannhetskilden er
// fortsatt schema-filen (#2381 destruktiv-drift-guard).

import { sql } from "drizzle-orm";
import { db } from "../../db";
import { logger } from "../../logger";

const TAG = "EdgeGateEnsure";

let ensured = false;

export async function ensureEdgeGateTables(): Promise<void> {
  if (ensured) return;
  try {
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS edge_gate_configs (
        id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id varchar NOT NULL,
        organization_id varchar,
        front_id varchar,
        domain text NOT NULL,
        origin_url text NOT NULL,
        runtime text NOT NULL DEFAULT 'node-proxy',
        auth_mode text NOT NULL DEFAULT 'none',
        fail_mode text NOT NULL DEFAULT 'open',
        status text NOT NULL DEFAULT 'draft',
        cache_default_ttl_sec integer NOT NULL DEFAULT 60,
        settings jsonb DEFAULT '{}'::jsonb,
        created_at timestamp NOT NULL DEFAULT now(),
        updated_at timestamp NOT NULL DEFAULT now()
      );
    `);
    await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS edge_gate_configs_domain_uq ON edge_gate_configs(domain);`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS edge_gate_configs_tenant_idx ON edge_gate_configs(tenant_id);`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS edge_gate_configs_status_idx ON edge_gate_configs(status);`);

    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS edge_gate_route_rules (
        id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
        config_id varchar NOT NULL REFERENCES edge_gate_configs(id) ON DELETE CASCADE,
        path_pattern text NOT NULL,
        method text NOT NULL DEFAULT 'ANY',
        action text NOT NULL DEFAULT 'takeover',
        handler text,
        cache_ttl_sec integer,
        cache_key_strategy text NOT NULL DEFAULT 'url',
        run_bot_shield boolean NOT NULL DEFAULT false,
        run_identity_scoring boolean NOT NULL DEFAULT false,
        priority integer NOT NULL DEFAULT 100,
        enabled boolean NOT NULL DEFAULT true,
        created_at timestamp NOT NULL DEFAULT now(),
        updated_at timestamp NOT NULL DEFAULT now()
      );
    `);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS edge_gate_route_rules_config_idx ON edge_gate_route_rules(config_id, priority);`);
    await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS edge_gate_route_rules_config_pattern_method_uq ON edge_gate_route_rules(config_id, path_pattern, method);`);

    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS edge_gate_metrics_5m (
        id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
        config_id varchar NOT NULL REFERENCES edge_gate_configs(id) ON DELETE CASCADE,
        tenant_id varchar NOT NULL,
        bucket_start timestamp NOT NULL,
        handler text,
        action text NOT NULL,
        requests integer NOT NULL DEFAULT 0,
        cache_hits integer NOT NULL DEFAULT 0,
        cache_misses integer NOT NULL DEFAULT 0,
        origin_fallbacks integer NOT NULL DEFAULT 0,
        errors integer NOT NULL DEFAULT 0,
        bot_blocks integer NOT NULL DEFAULT 0,
        latency_p50_ms integer,
        latency_p95_ms integer,
        latency_p99_ms integer,
        created_at timestamp NOT NULL DEFAULT now()
      );
    `);
    await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS edge_gate_metrics_5m_bucket_uq ON edge_gate_metrics_5m(config_id, bucket_start, handler, action);`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS edge_gate_metrics_5m_tenant_bucket_idx ON edge_gate_metrics_5m(tenant_id, bucket_start DESC);`);

    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS edge_gate_events (
        id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
        config_id varchar NOT NULL REFERENCES edge_gate_configs(id) ON DELETE CASCADE,
        tenant_id varchar NOT NULL,
        kind text NOT NULL,
        path text NOT NULL,
        method text,
        status integer,
        latency_ms integer,
        handler text,
        message text,
        meta jsonb DEFAULT '{}'::jsonb,
        created_at timestamp NOT NULL DEFAULT now()
      );
    `);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS edge_gate_events_config_created_idx ON edge_gate_events(config_id, created_at DESC);`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS edge_gate_events_tenant_kind_idx ON edge_gate_events(tenant_id, kind, created_at DESC);`);

    ensured = true;
  } catch (err) {
    logger.warn(TAG, "ensure failed", { err: String(err) });
  }
}
