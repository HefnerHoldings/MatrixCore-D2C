// Task #2755 — idempotent kolonne-/tabell-ensure for compliance-modulen.
// Kjøres ved oppstart sammen med øvrige ensure*-helpers slik at Drizzle-
// select på nye kolonner ikke krasjer før neste `db:push`. Trygt å
// kjøre flere ganger.
import { sql } from "drizzle-orm";
import { db } from "../../db";
import { logger } from "../../logger";

export async function ensureComplianceTables(): Promise<void> {
  try {
    // Residency-kolonne på tenants — 'EU' (default) | 'US' | 'global'.
    await db.execute(sql`
      ALTER TABLE tenants
      ADD COLUMN IF NOT EXISTS data_residency_region text NOT NULL DEFAULT 'EU'
    `);

    // wcag_scan_runs
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS wcag_scan_runs (
        id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
        front_id varchar NOT NULL,
        tenant_id varchar,
        url text NOT NULL,
        status text NOT NULL DEFAULT 'queued',
        conformance_level text NOT NULL DEFAULT 'AA',
        started_at timestamp NOT NULL DEFAULT now(),
        completed_at timestamp,
        violation_count integer NOT NULL DEFAULT 0,
        critical_count integer NOT NULL DEFAULT 0,
        serious_count integer NOT NULL DEFAULT 0,
        moderate_count integer NOT NULL DEFAULT 0,
        minor_count integer NOT NULL DEFAULT 0,
        score integer NOT NULL DEFAULT 0,
        findings jsonb NOT NULL DEFAULT '[]'::jsonb,
        error_message text,
        triggered_by text NOT NULL DEFAULT 'scheduler'
      )
    `);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS wcag_scan_runs_front_idx ON wcag_scan_runs (front_id)`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS wcag_scan_runs_tenant_idx ON wcag_scan_runs (tenant_id)`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS wcag_scan_runs_started_idx ON wcag_scan_runs (started_at)`);

    // dpa_templates
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS dpa_templates (
        id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
        provider text NOT NULL,
        title text NOT NULL,
        version integer NOT NULL DEFAULT 1,
        body_md text NOT NULL,
        subprocessors jsonb NOT NULL DEFAULT '[]'::jsonb,
        data_region text NOT NULL DEFAULT 'EU',
        effective_at timestamp NOT NULL DEFAULT now(),
        is_active boolean NOT NULL DEFAULT true,
        created_by text,
        created_at timestamp NOT NULL DEFAULT now(),
        updated_at timestamp NOT NULL DEFAULT now()
      )
    `);
    await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS dpa_templates_provider_version_uq ON dpa_templates (provider, version)`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS dpa_templates_provider_idx ON dpa_templates (provider)`);

    // dpa_acceptances
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS dpa_acceptances (
        id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id varchar NOT NULL,
        template_id varchar NOT NULL,
        provider text NOT NULL,
        template_version integer NOT NULL,
        template_title text NOT NULL,
        accepted_by_user_id varchar,
        accepted_by_name text,
        accepted_by_email text,
        accepted_by_role text,
        ip text,
        user_agent text,
        accepted_at timestamp NOT NULL DEFAULT now(),
        superseded_by varchar
      )
    `);
    await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS dpa_acceptances_tenant_template_uq ON dpa_acceptances (tenant_id, template_id)`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS dpa_acceptances_tenant_idx ON dpa_acceptances (tenant_id)`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS dpa_acceptances_provider_idx ON dpa_acceptances (provider)`);
  } catch (err) {
    logger.error("Compliance", "ensureComplianceTables failed", { error: String(err) });
    throw err;
  }
}
