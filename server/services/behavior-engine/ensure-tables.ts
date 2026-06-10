// Task #301 — DDL bootstrap for behavioral motor.
// Mirrors `ensureOrbTables` pattern: idempotent, safe to run hver oppstart.
import { db } from "../../db";
import { sql } from "drizzle-orm";
import { logger } from "../../logger";

function errMsg(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

let ensurePromise: Promise<void> | null = null;

export async function ensureBehavioralTables(): Promise<void> {
  if (ensurePromise) return ensurePromise;
  ensurePromise = (async () => {
    try {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS tenant_registry (
          id VARCHAR PRIMARY KEY,
          display_name TEXT NOT NULL,
          api_key_hash TEXT,
          scoring_weights JSONB DEFAULT '{}'::jsonb,
          share_signatures_in BOOLEAN DEFAULT TRUE,
          share_signatures_out BOOLEAN DEFAULT TRUE,
          rate_limit_per_min INTEGER DEFAULT 120,
          retention_days INTEGER DEFAULT 180,
          is_active BOOLEAN DEFAULT TRUE,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL,
          updated_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);

      // matrixCORE er intern default-tenant uten ekstern API-tilgang. F5
      // (Task #302) gjør `api_key_hash` NOT NULL fordi engine-auth gjør
      // timing-safe compare mot kolonnen, så vi seeder en umulig sentinel
      // (samme mønster som SHARED_TENANT i `server/routes/engine-api.ts`).
      await db.execute(sql`
        INSERT INTO tenant_registry (id, display_name, api_key_hash)
        VALUES (
          'matrixcore',
          'matrixCORE (Ditt Produkt / betakaroten.plus)',
          '0000000000000000000000000000000000000000000000000000000000000000'
        )
        ON CONFLICT (id) DO NOTHING
      `);

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS signal_event_buffer (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          tenant_id VARCHAR NOT NULL DEFAULT 'matrixcore',
          visitor_id TEXT NOT NULL,
          session_id VARCHAR,
          event_kind TEXT NOT NULL,
          context JSONB DEFAULT '{}'::jsonb,
          metrics JSONB DEFAULT '{}'::jsonb,
          occurred_at TIMESTAMP NOT NULL,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL,
          processed_at TIMESTAMP
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS signal_event_buffer_tenant_visitor_idx ON signal_event_buffer(tenant_id, visitor_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS signal_event_buffer_session_idx ON signal_event_buffer(session_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS signal_event_buffer_kind_idx ON signal_event_buffer(event_kind)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS signal_event_buffer_occurred_idx ON signal_event_buffer(occurred_at)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS signal_event_buffer_processed_idx ON signal_event_buffer(processed_at)`);

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS behavioral_session_metrics (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          tenant_id VARCHAR NOT NULL DEFAULT 'matrixcore',
          session_id VARCHAR NOT NULL,
          visitor_id TEXT NOT NULL,
          total_duration_ms INTEGER DEFAULT 0,
          page_view_count INTEGER DEFAULT 0,
          avg_dwell_time_ms INTEGER,
          avg_flight_time_ms INTEGER,
          paste_event_count INTEGER DEFAULT 0,
          field_correction_count INTEGER DEFAULT 0,
          scroll_event_count INTEGER DEFAULT 0,
          mouse_move_points INTEGER DEFAULT 0,
          mouse_linearity_score INTEGER,
          form_focus_order_hash TEXT,
          form_abandon_count INTEGER DEFAULT 0,
          honeypot_filled BOOLEAN DEFAULT FALSE,
          submit_time_ms INTEGER,
          submit_attempt_count INTEGER DEFAULT 0,
          webdriver_detected BOOLEAN DEFAULT FALSE,
          headless_signals TEXT[] DEFAULT '{}'::text[],
          resulted_in_order_id VARCHAR,
          event_count INTEGER DEFAULT 0,
          first_event_at TIMESTAMP,
          last_event_at TIMESTAMP,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL,
          updated_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS behav_session_metrics_tenant_session_uq ON behavioral_session_metrics(tenant_id, session_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS behav_session_metrics_visitor_idx ON behavioral_session_metrics(tenant_id, visitor_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS behav_session_metrics_updated_idx ON behavioral_session_metrics(updated_at)`);

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS behavioral_profiles (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          tenant_id VARCHAR NOT NULL DEFAULT 'matrixcore',
          visitor_id TEXT NOT NULL,
          customer_id VARCHAR,
          first_seen_at TIMESTAMP DEFAULT NOW() NOT NULL,
          last_seen_at TIMESTAMP DEFAULT NOW() NOT NULL,
          session_count INTEGER DEFAULT 0,
          order_count INTEGER DEFAULT 0,
          median_dwell_ms INTEGER,
          median_flight_ms INTEGER,
          paste_ratio INTEGER,
          correction_ratio INTEGER,
          mouse_linearity_median INTEGER,
          preferred_fingerprint_ids TEXT[] DEFAULT '{}'::text[],
          preferred_ips TEXT[] DEFAULT '{}'::text[],
          last_composite_score INTEGER,
          last_score_breakdown JSONB DEFAULT '{}'::jsonb,
          last_score_at TIMESTAMP,
          identity_node_ids TEXT[] DEFAULT '{}'::text[],
          manual_label TEXT,
          label_source TEXT,
          label_reason TEXT,
          labeled_by TEXT,
          labeled_at TIMESTAMP,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL,
          updated_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS behav_profiles_tenant_visitor_uq ON behavioral_profiles(tenant_id, visitor_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS behav_profiles_customer_idx ON behavioral_profiles(tenant_id, customer_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS behav_profiles_label_idx ON behavioral_profiles(manual_label)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS behav_profiles_score_idx ON behavioral_profiles(last_composite_score)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS behav_profiles_last_seen_idx ON behavioral_profiles(last_seen_at)`);

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS behavioral_signatures (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          tenant_id VARCHAR NOT NULL DEFAULT 'matrixcore',
          signature_hash TEXT NOT NULL,
          schema_version TEXT NOT NULL DEFAULT '1.0',
          fingerprint_hashes TEXT[] DEFAULT '{}'::text[],
          ip_prefixes TEXT[] DEFAULT '{}'::text[],
          contact_hashes TEXT[] DEFAULT '{}'::text[],
          behavior_bucket JSONB DEFAULT '{}'::jsonb,
          status TEXT NOT NULL DEFAULT 'candidate',
          observation_count INTEGER DEFAULT 0,
          fraud_hit_count INTEGER DEFAULT 0,
          precision INTEGER,
          promoted_at TIMESTAMP,
          retired_at TIMESTAMP,
          is_shareable BOOLEAN DEFAULT FALSE,
          notes TEXT,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL,
          updated_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS behav_signatures_tenant_hash_uq ON behavioral_signatures(tenant_id, signature_hash)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS behav_signatures_status_idx ON behavioral_signatures(status)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS behav_signatures_shareable_idx ON behavioral_signatures(is_shareable)`);

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS analyst_labels (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          tenant_id VARCHAR NOT NULL DEFAULT 'matrixcore',
          reference_kind TEXT NOT NULL,
          reference_id VARCHAR NOT NULL,
          label TEXT NOT NULL,
          reason TEXT,
          labeled_by TEXT NOT NULL,
          labeled_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS analyst_labels_tenant_ref_idx ON analyst_labels(tenant_id, reference_kind, reference_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS analyst_labels_label_idx ON analyst_labels(label)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS analyst_labels_labeled_at_idx ON analyst_labels(labeled_at)`);

      // Utvid orders med composite-score + signaturtreff
      await db.execute(sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS composite_fraud_score INTEGER`);
      await db.execute(sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS signature_match_ids TEXT[] DEFAULT '{}'::text[]`);

      // Task #309 — model_runs versjonerer trente supervised-modeller
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS model_runs (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          tenant_id VARCHAR NOT NULL,
          model_kind TEXT NOT NULL,
          version INTEGER NOT NULL,
          trained_on_from TIMESTAMP,
          trained_on_to TIMESTAMP,
          row_count INTEGER,
          positive_count INTEGER,
          metrics JSONB DEFAULT '{}'::jsonb,
          artifact_path TEXT,
          status TEXT NOT NULL DEFAULT 'training',
          promoted_at TIMESTAMP,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS model_runs_tenant_kind_version_uq ON model_runs(tenant_id, model_kind, version)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS model_runs_status_idx ON model_runs(status)`);

      // Task #403 — engine_one_time_keys persisterer auto-genererte
      // engang-nøkler på tvers av restart/multi-instans. Tidligere lå
      // dette kun i prosess-minne, så en re-deploy mistet nøkkelen.
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS engine_one_time_keys (
          tenant_id VARCHAR PRIMARY KEY,
          api_key TEXT,
          expires_at TIMESTAMP NOT NULL,
          consumed_at TIMESTAMP,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL,
          updated_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS engine_one_time_keys_consumed_idx ON engine_one_time_keys(consumed_at)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS engine_one_time_keys_expires_idx ON engine_one_time_keys(expires_at)`);

      logger.info("BehavioralTables", "ensure complete");
    } catch (err: unknown) {
      logger.error("BehavioralTables", `ensureBehavioralTables error: ${errMsg(err)}`);
      ensurePromise = null;
      throw err;
    }
  })();
  return ensurePromise;
}
