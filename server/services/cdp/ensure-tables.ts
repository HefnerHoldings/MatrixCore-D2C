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
}
