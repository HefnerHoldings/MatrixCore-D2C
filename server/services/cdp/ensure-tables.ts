// Task #2300 — Idempotent CDP-tabell-oppretting. Kjøres ved oppstart slik
// at fresh DB-er får tabellene uten manuell `db:push`. Speilet med
// shared/schema/cdp.ts.
import { sql } from "drizzle-orm";
import { db } from "../../db";

export async function ensureCdpTables(): Promise<void> {
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS unified_profiles (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id varchar,
      customer_id varchar,
      primary_email text,
      primary_phone text,
      first_name text,
      last_name text,
      traits jsonb NOT NULL DEFAULT '{}'::jsonb,
      computed_attributes jsonb NOT NULL DEFAULT '{}'::jsonb,
      first_seen_at timestamp NOT NULL DEFAULT now(),
      last_seen_at timestamp NOT NULL DEFAULT now(),
      version integer NOT NULL DEFAULT 0,
      merged_into_id varchar,
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    )
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS unified_profiles_tenant_idx ON unified_profiles (tenant_id)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS unified_profiles_email_idx ON unified_profiles (primary_email)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS unified_profiles_phone_idx ON unified_profiles (primary_phone)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS unified_profiles_customer_idx ON unified_profiles (customer_id)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS unified_profiles_merged_idx ON unified_profiles (merged_into_id)`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS identity_links (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id varchar NOT NULL DEFAULT '__null__',
      profile_id varchar NOT NULL,
      identifier_type text NOT NULL,
      identifier_value text NOT NULL,
      confidence integer NOT NULL DEFAULT 100,
      linked_at timestamp NOT NULL DEFAULT now()
    )
  `);
  // Task #2300 (security fix) — migrér eksisterende installasjoner som
  // ble opprettet før tenant-scoping ble lagt på.
  await db.execute(sql`ALTER TABLE identity_links ADD COLUMN IF NOT EXISTS tenant_id varchar NOT NULL DEFAULT '__null__'`);
  await db.execute(sql`DROP INDEX IF EXISTS identity_links_unique_idx`);
  await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS identity_links_tenant_unique_idx ON identity_links (tenant_id, identifier_type, identifier_value)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS identity_links_profile_idx ON identity_links (profile_id)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS identity_links_tenant_idx ON identity_links (tenant_id)`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS identity_merge_log (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      surviving_profile_id varchar NOT NULL,
      merged_profile_id varchar NOT NULL,
      reason text NOT NULL,
      source text NOT NULL DEFAULT 'auto',
      merged_by_user_id varchar,
      snapshot jsonb,
      merged_at timestamp NOT NULL DEFAULT now()
    )
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS identity_merge_log_surviving_idx ON identity_merge_log (surviving_profile_id)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS identity_merge_log_merged_idx ON identity_merge_log (merged_profile_id)`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS cdp_events (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id varchar,
      profile_id varchar,
      anonymous_id varchar,
      type text NOT NULL DEFAULT 'track',
      event_name text NOT NULL,
      properties jsonb NOT NULL DEFAULT '{}'::jsonb,
      context jsonb NOT NULL DEFAULT '{}'::jsonb,
      front_id varchar,
      occurred_at timestamp NOT NULL DEFAULT now(),
      received_at timestamp NOT NULL DEFAULT now()
    )
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS cdp_events_tenant_occurred_idx ON cdp_events (tenant_id, occurred_at)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS cdp_events_profile_occurred_idx ON cdp_events (profile_id, occurred_at)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS cdp_events_event_name_idx ON cdp_events (event_name, occurred_at)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS cdp_events_anonymous_idx ON cdp_events (anonymous_id)`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS cdp_event_schemas (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id varchar,
      event_name text NOT NULL,
      schema_json jsonb NOT NULL DEFAULT '{}'::jsonb,
      version integer NOT NULL DEFAULT 1,
      status text NOT NULL DEFAULT 'active',
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    )
  `);
  await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS cdp_event_schemas_unique_idx ON cdp_event_schemas (tenant_id, event_name, version)`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS cdp_segments (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id varchar,
      name text NOT NULL,
      description text,
      definition jsonb NOT NULL DEFAULT '{}'::jsonb,
      member_count integer NOT NULL DEFAULT 0,
      last_built_at timestamp,
      status text NOT NULL DEFAULT 'active',
      created_by_user_id varchar,
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    )
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS cdp_segments_tenant_idx ON cdp_segments (tenant_id)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS cdp_segments_status_idx ON cdp_segments (status)`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS cdp_segment_memberships (
      segment_id varchar NOT NULL,
      profile_id varchar NOT NULL,
      added_at timestamp NOT NULL DEFAULT now()
    )
  `);
  await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS cdp_segment_memberships_unique_idx ON cdp_segment_memberships (segment_id, profile_id)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS cdp_segment_memberships_profile_idx ON cdp_segment_memberships (profile_id)`);

  // Task #2305 — CDP V2 (Reverse ETL + predictions).
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS cdp_destinations (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id varchar,
      type text NOT NULL,
      name text NOT NULL,
      settings jsonb NOT NULL DEFAULT '{}'::jsonb,
      credentials jsonb NOT NULL DEFAULT '{}'::jsonb,
      credentials_ref text,
      sync_frequency text NOT NULL DEFAULT 'daily',
      status text NOT NULL DEFAULT 'active',
      segment_id varchar,
      respect_suppression boolean NOT NULL DEFAULT true,
      last_sync_at timestamp,
      last_sync_status text,
      created_by_user_id varchar,
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    )
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS cdp_destinations_tenant_idx ON cdp_destinations (tenant_id)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS cdp_destinations_segment_idx ON cdp_destinations (segment_id)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS cdp_destinations_status_idx ON cdp_destinations (status)`);
  // Task #2325 — realtime-delta tracking.
  await db.execute(sql`ALTER TABLE cdp_destinations ADD COLUMN IF NOT EXISTS last_realtime_at timestamp`);
  await db.execute(sql`ALTER TABLE cdp_destinations ADD COLUMN IF NOT EXISTS last_realtime_status text`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS cdp_destination_syncs (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      destination_id varchar NOT NULL,
      segment_id varchar,
      trigger text NOT NULL DEFAULT 'scheduled',
      status text NOT NULL DEFAULT 'running',
      members_total integer NOT NULL DEFAULT 0,
      members_sent integer NOT NULL DEFAULT 0,
      members_suppressed integer NOT NULL DEFAULT 0,
      members_failed integer NOT NULL DEFAULT 0,
      error_message text,
      errors jsonb NOT NULL DEFAULT '[]'::jsonb,
      started_at timestamp NOT NULL DEFAULT now(),
      finished_at timestamp
    )
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS cdp_destination_syncs_dest_idx ON cdp_destination_syncs (destination_id, started_at)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS cdp_destination_syncs_segment_idx ON cdp_destination_syncs (segment_id)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS cdp_destination_syncs_status_idx ON cdp_destination_syncs (status)`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS cdp_predictions (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id varchar,
      profile_id varchar NOT NULL,
      customer_id varchar,
      model text NOT NULL,
      score integer NOT NULL DEFAULT 0,
      outcome jsonb NOT NULL DEFAULT '{}'::jsonb,
      feature_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
      model_version text NOT NULL DEFAULT 'v1',
      computed_at timestamp NOT NULL DEFAULT now()
    )
  `);
  await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS cdp_predictions_unique_idx ON cdp_predictions (profile_id, model)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS cdp_predictions_tenant_model_idx ON cdp_predictions (tenant_id, model)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS cdp_predictions_customer_idx ON cdp_predictions (customer_id)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS cdp_predictions_score_idx ON cdp_predictions (model, score)`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS cdp_model_runs (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id varchar,
      model text NOT NULL,
      model_version text NOT NULL DEFAULT 'v1',
      scored_count integer NOT NULL DEFAULT 0,
      accuracy_bp integer,
      drift_bp integer,
      duration_ms integer NOT NULL DEFAULT 0,
      notes text,
      started_at timestamp NOT NULL DEFAULT now(),
      finished_at timestamp
    )
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS cdp_model_runs_tenant_model_idx ON cdp_model_runs (tenant_id, model, started_at)`);

  // Task #2326 — ML-modell-artefakter (vekter/sentroider) pr. (model, tenant, version).
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS cdp_model_artifacts (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id varchar,
      model text NOT NULL,
      version text NOT NULL,
      algorithm text NOT NULL,
      weights jsonb NOT NULL,
      trained_on integer NOT NULL DEFAULT 0,
      metric_bp integer,
      active boolean NOT NULL DEFAULT true,
      trained_at timestamp NOT NULL DEFAULT now()
    )
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS cdp_model_artifacts_active_idx ON cdp_model_artifacts (tenant_id, model, active)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS cdp_model_artifacts_model_idx ON cdp_model_artifacts (model, trained_at)`);

  // Task #2338 — drift-evaluerings-historikk pr. (tenant, model).
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS cdp_model_accuracy_history (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id varchar,
      model text NOT NULL,
      model_version text,
      metric_bp integer,
      sample_size integer NOT NULL DEFAULT 0,
      evaluated_at timestamp NOT NULL DEFAULT now()
    )
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS cdp_model_accuracy_history_model_idx ON cdp_model_accuracy_history (model, evaluated_at)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS cdp_model_accuracy_history_tenant_idx ON cdp_model_accuracy_history (tenant_id, model, evaluated_at)`);

  // Task #2440 — CDP MVP-1: source-keys + idempotency + realtime-queue.
  await db.execute(sql`ALTER TABLE cdp_destination_syncs ADD COLUMN IF NOT EXISTS triggered_by_user_id varchar`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS cdp_source_keys (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id varchar,
      front_id varchar,
      name text NOT NULL,
      key_hash text NOT NULL,
      prefix text NOT NULL,
      status text NOT NULL DEFAULT 'active',
      last_used_at timestamp,
      created_by_user_id varchar,
      created_at timestamp NOT NULL DEFAULT now(),
      revoked_at timestamp
    )
  `);
  await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS cdp_source_keys_hash_idx ON cdp_source_keys (key_hash)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS cdp_source_keys_tenant_idx ON cdp_source_keys (tenant_id)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS cdp_source_keys_status_idx ON cdp_source_keys (status)`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS cdp_ingest_idempotency (
      tenant_id varchar NOT NULL DEFAULT '__null__',
      key text NOT NULL,
      event_id varchar,
      received_at timestamp NOT NULL DEFAULT now()
    )
  `);
  await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS cdp_ingest_idempotency_unique_idx ON cdp_ingest_idempotency (tenant_id, key)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS cdp_ingest_idempotency_received_idx ON cdp_ingest_idempotency (received_at)`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS cdp_realtime_sync_queue (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      segment_id varchar NOT NULL,
      destination_id varchar,
      added_profile_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
      removed_profile_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
      reason text,
      status text NOT NULL DEFAULT 'pending',
      attempts integer NOT NULL DEFAULT 0,
      error_message text,
      enqueued_at timestamp NOT NULL DEFAULT now(),
      processed_at timestamp
    )
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS cdp_realtime_sync_queue_status_idx ON cdp_realtime_sync_queue (status, enqueued_at)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS cdp_realtime_sync_queue_segment_idx ON cdp_realtime_sync_queue (segment_id)`);

  // Task #2500 — probabilistic identity-merge candidates.
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS cdp_identity_match_candidates (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id varchar,
      anonymous_profile_id varchar NOT NULL,
      known_profile_id varchar NOT NULL,
      score_bp integer NOT NULL DEFAULT 0,
      signals jsonb NOT NULL DEFAULT '{}'::jsonb,
      status text NOT NULL DEFAULT 'pending',
      reviewed_by_user_id varchar,
      reviewed_at timestamp,
      review_note text,
      merge_log_id varchar,
      created_at timestamp NOT NULL DEFAULT now()
    )
  `);
  await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS cdp_identity_match_candidates_pair_idx ON cdp_identity_match_candidates (anonymous_profile_id, known_profile_id)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS cdp_identity_match_candidates_status_idx ON cdp_identity_match_candidates (status, score_bp)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS cdp_identity_match_candidates_tenant_idx ON cdp_identity_match_candidates (tenant_id, status)`);

  // Task #3014 — CDP-aktiveringslag: traits_snapshot, outbox, metrics.
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS traits_snapshot (
      tenant_id varchar NOT NULL DEFAULT '__null__',
      customer_id varchar NOT NULL,
      profile_id varchar,
      clv_predicted_ore bigint NOT NULL DEFAULT 0,
      churn_risk integer NOT NULL DEFAULT 0,
      next_order_at timestamp,
      preferred_channel text,
      rfm_segment text,
      segment_memberships jsonb NOT NULL DEFAULT '[]'::jsonb,
      audience_memberships jsonb NOT NULL DEFAULT '[]'::jsonb,
      extras jsonb NOT NULL DEFAULT '{}'::jsonb,
      updated_at timestamp NOT NULL DEFAULT now()
    )
  `);
  await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS traits_snapshot_unique_idx ON traits_snapshot (tenant_id, customer_id)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS traits_snapshot_profile_idx ON traits_snapshot (profile_id)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS traits_snapshot_updated_idx ON traits_snapshot (updated_at)`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS cdp_customer_event_outbox (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id varchar,
      customer_id varchar,
      profile_id varchar,
      anonymous_id varchar,
      event_name text NOT NULL,
      event_id text NOT NULL,
      identity_key text,
      payload jsonb NOT NULL DEFAULT '{}'::jsonb,
      consent_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
      front_id varchar,
      occurred_at timestamp NOT NULL DEFAULT now(),
      processed_at timestamp,
      published_at timestamp,
      attempts integer NOT NULL DEFAULT 0,
      last_error text
    )
  `);
  await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS cdp_customer_event_outbox_event_unique_idx ON cdp_customer_event_outbox (event_id)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS cdp_customer_event_outbox_pending_idx ON cdp_customer_event_outbox (processed_at, occurred_at)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS cdp_customer_event_outbox_tenant_idx ON cdp_customer_event_outbox (tenant_id, occurred_at)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS cdp_customer_event_outbox_customer_idx ON cdp_customer_event_outbox (customer_id)`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS cdp_destination_metrics (
      destination_id varchar NOT NULL,
      tenant_id varchar NOT NULL DEFAULT '__null__',
      bucket_start timestamp NOT NULL,
      events_sent integer NOT NULL DEFAULT 0,
      events_dropped_consent integer NOT NULL DEFAULT 0,
      events_dropped_dedupe integer NOT NULL DEFAULT 0,
      events_dropped_fraud integer NOT NULL DEFAULT 0,
      events_failed integer NOT NULL DEFAULT 0,
      latency_ms_sum bigint NOT NULL DEFAULT 0,
      latency_ms_count integer NOT NULL DEFAULT 0,
      latency_ms_max integer NOT NULL DEFAULT 0,
      updated_at timestamp NOT NULL DEFAULT now()
    )
  `);
  await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS cdp_destination_metrics_unique_idx ON cdp_destination_metrics (destination_id, bucket_start)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS cdp_destination_metrics_tenant_idx ON cdp_destination_metrics (tenant_id, bucket_start)`);

  // Task #3017 — per-customer aktiverings-historikk. Holdes adskilt fra
  // cdp_destination_metrics (aggregert) slik at vi kan vise en tidslinje
  // i kundeprofilen ("Aktivering"-fanen) uten å blåse opp bucketene.
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS cdp_customer_activation_log (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id varchar,
      customer_id varchar NOT NULL,
      destination_id varchar NOT NULL,
      destination_type text NOT NULL,
      event_name text NOT NULL,
      event_id text NOT NULL,
      status text NOT NULL,
      reason text,
      latency_ms integer NOT NULL DEFAULT 0,
      occurred_at timestamp NOT NULL DEFAULT now()
    )
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS cdp_customer_activation_log_customer_idx ON cdp_customer_activation_log (customer_id, occurred_at)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS cdp_customer_activation_log_customer_dest_idx ON cdp_customer_activation_log (customer_id, destination_id, occurred_at)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS cdp_customer_activation_log_tenant_idx ON cdp_customer_activation_log (tenant_id, occurred_at)`);

  // Task #3014 — dedupe-nøkkel for realtime relay. Egen kolonne med
  // partiell unique-indeks slik at samme event_id ikke kan leveres to
  // ganger til samme destinasjon. WHERE-klausulen sørger for at
  // ikke-realtime rader (audience-sync, scheduled) ikke påvirkes.
  await db.execute(sql`ALTER TABLE cdp_destination_syncs ADD COLUMN IF NOT EXISTS realtime_event_id text`);
  await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS cdp_destination_syncs_realtime_event_unique_idx ON cdp_destination_syncs (destination_id, realtime_event_id) WHERE realtime_event_id IS NOT NULL`);

  // Task #3034 — fraud-gate på konverterings-relay.
  await db.execute(sql`ALTER TABLE cdp_destination_metrics ADD COLUMN IF NOT EXISTS events_held_back integer NOT NULL DEFAULT 0`);
  await db.execute(sql`ALTER TABLE cdp_destination_metrics ADD COLUMN IF NOT EXISTS events_released integer NOT NULL DEFAULT 0`);
  await db.execute(sql`ALTER TABLE cdp_destination_metrics ADD COLUMN IF NOT EXISTS events_excluded integer NOT NULL DEFAULT 0`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS cdp_pending_conversions (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id varchar,
      front_id varchar,
      order_id varchar,
      customer_id varchar,
      event_id text NOT NULL,
      event_name text NOT NULL,
      event_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
      fraud_score integer,
      reason text NOT NULL,
      status text NOT NULL DEFAULT 'pending',
      decided_by text,
      decided_at timestamp,
      decision_note text,
      created_at timestamp NOT NULL DEFAULT now()
    )
  `);
  await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS cdp_pending_conversions_event_unique_idx ON cdp_pending_conversions (event_id)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS cdp_pending_conversions_tenant_status_idx ON cdp_pending_conversions (tenant_id, status, created_at)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS cdp_pending_conversions_order_idx ON cdp_pending_conversions (order_id)`);
}
