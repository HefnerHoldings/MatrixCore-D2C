// Task #2764 — App marketplace MVP (datalag): runtime safety-net DDL.
// Drizzle-skjemaet i shared/schema/app-marketplace.ts er sannheten;
// denne `ensureAppMarketplaceTables` finnes for prod-noder som starter
// uten interaktiv `npm run db:push`. Mønster lik `marketplace/ensure-tables.ts`.

import { db } from "../../db";
import { sql } from "drizzle-orm";
import { logger } from "../../logger";

let ensurePromise: Promise<void> | null = null;

export async function ensureAppMarketplaceTables(): Promise<void> {
  if (ensurePromise) return ensurePromise;
  ensurePromise = (async () => {
    try {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS marketplace_apps (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          developer_slug TEXT NOT NULL,
          developer_name TEXT NOT NULL,
          developer_email TEXT NOT NULL,
          slug TEXT NOT NULL,
          name TEXT NOT NULL,
          tagline TEXT,
          description TEXT,
          icon_url TEXT,
          category TEXT NOT NULL DEFAULT 'other',
          homepage_url TEXT,
          support_url TEXT,
          privacy_url TEXT,
          pricing_type TEXT NOT NULL DEFAULT 'free',
          monthly_price_ore INTEGER NOT NULL DEFAULT 0,
          revenue_share_bps INTEGER NOT NULL DEFAULT 2000,
          status TEXT NOT NULL DEFAULT 'draft',
          rejected_reason TEXT,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL,
          updated_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS marketplace_apps_slug_uq ON marketplace_apps (slug)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS marketplace_apps_status_idx ON marketplace_apps (status)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS marketplace_apps_category_idx ON marketplace_apps (category)`);

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS marketplace_app_versions (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          app_id VARCHAR NOT NULL REFERENCES marketplace_apps(id) ON DELETE CASCADE,
          version TEXT NOT NULL,
          manifest JSONB NOT NULL DEFAULT '{}'::jsonb,
          bundle_url TEXT,
          bundle_hash TEXT,
          requested_scopes TEXT[] NOT NULL DEFAULT '{}'::text[],
          sandbox_endpoint TEXT,
          published_at TIMESTAMP,
          is_current BOOLEAN NOT NULL DEFAULT FALSE,
          changelog TEXT,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS marketplace_app_versions_app_version_uq ON marketplace_app_versions (app_id, version)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS marketplace_app_versions_current_idx ON marketplace_app_versions (app_id, is_current)`);

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS marketplace_app_installations (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          tenant_id VARCHAR NOT NULL,
          app_id VARCHAR NOT NULL REFERENCES marketplace_apps(id) ON DELETE RESTRICT,
          version_id VARCHAR NOT NULL REFERENCES marketplace_app_versions(id),
          installed_by_user_id VARCHAR,
          status TEXT NOT NULL DEFAULT 'pending',
          settings JSONB NOT NULL DEFAULT '{}'::jsonb,
          suspended_reason TEXT,
          installed_at TIMESTAMP DEFAULT NOW() NOT NULL,
          uninstalled_at TIMESTAMP,
          updated_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS marketplace_app_installations_tenant_app_uq ON marketplace_app_installations (tenant_id, app_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS marketplace_app_installations_tenant_idx ON marketplace_app_installations (tenant_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS marketplace_app_installations_status_idx ON marketplace_app_installations (status)`);

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS marketplace_app_scope_grants (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          installation_id VARCHAR NOT NULL REFERENCES marketplace_app_installations(id) ON DELETE CASCADE,
          tenant_id VARCHAR NOT NULL,
          scope TEXT NOT NULL,
          granted_at TIMESTAMP DEFAULT NOW() NOT NULL,
          granted_by_user_id VARCHAR,
          revoked_at TIMESTAMP,
          revoked_by_user_id VARCHAR
        )
      `);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS marketplace_scope_grants_install_scope_uq ON marketplace_app_scope_grants (installation_id, scope)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS marketplace_scope_grants_tenant_idx ON marketplace_app_scope_grants (tenant_id)`);

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS marketplace_app_ui_extensions (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          version_id VARCHAR NOT NULL REFERENCES marketplace_app_versions(id) ON DELETE CASCADE,
          slot TEXT NOT NULL,
          label TEXT NOT NULL,
          iframe_url TEXT NOT NULL,
          postmessage_pubkey TEXT,
          sort_order INTEGER NOT NULL DEFAULT 0,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS marketplace_ui_ext_version_slot_idx ON marketplace_app_ui_extensions (version_id, slot)`);

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS marketplace_theme_bundles (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          developer_slug TEXT NOT NULL,
          slug TEXT NOT NULL,
          name TEXT NOT NULL,
          description TEXT,
          preview_url TEXT,
          bundle_url TEXT,
          bundle_hash TEXT,
          bundle_signature TEXT,
          version TEXT NOT NULL DEFAULT '0.1.0',
          price_ore INTEGER NOT NULL DEFAULT 0,
          revenue_share_bps INTEGER NOT NULL DEFAULT 2000,
          status TEXT NOT NULL DEFAULT 'draft',
          created_at TIMESTAMP DEFAULT NOW() NOT NULL,
          updated_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS marketplace_theme_bundles_dev_slug_uq ON marketplace_theme_bundles (developer_slug, slug)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS marketplace_theme_bundles_status_idx ON marketplace_theme_bundles (status)`);

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS marketplace_app_payouts (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          tenant_id VARCHAR NOT NULL,
          app_id VARCHAR NOT NULL REFERENCES marketplace_apps(id),
          period_start TIMESTAMP NOT NULL,
          period_end TIMESTAMP NOT NULL,
          gross_ore INTEGER NOT NULL DEFAULT 0,
          platform_fee_ore INTEGER NOT NULL DEFAULT 0,
          vendor_payout_ore INTEGER NOT NULL DEFAULT 0,
          currency TEXT NOT NULL DEFAULT 'NOK',
          status TEXT NOT NULL DEFAULT 'pending',
          stripe_transfer_id TEXT,
          paid_at TIMESTAMP,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS marketplace_app_payouts_tenant_app_period_uq ON marketplace_app_payouts (tenant_id, app_id, period_start)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS marketplace_app_payouts_status_idx ON marketplace_app_payouts (status)`);

      // Task #2873 — App-utvikler Stripe Connect (Modul N).
      await db.execute(sql`ALTER TABLE marketplace_apps ADD COLUMN IF NOT EXISTS one_time_price_ore INTEGER NOT NULL DEFAULT 0`);
      await db.execute(sql`ALTER TABLE marketplace_apps ADD COLUMN IF NOT EXISTS developer_stripe_account_id TEXT`);
      await db.execute(sql`ALTER TABLE marketplace_apps ADD COLUMN IF NOT EXISTS developer_country TEXT NOT NULL DEFAULT 'NO'`);
      await db.execute(sql`ALTER TABLE marketplace_apps ADD COLUMN IF NOT EXISTS developer_charges_enabled BOOLEAN NOT NULL DEFAULT FALSE`);
      await db.execute(sql`ALTER TABLE marketplace_apps ADD COLUMN IF NOT EXISTS developer_payouts_enabled BOOLEAN NOT NULL DEFAULT FALSE`);
      await db.execute(sql`ALTER TABLE marketplace_apps ADD COLUMN IF NOT EXISTS developer_kyc_completed_at TIMESTAMP`);
      await db.execute(sql`ALTER TABLE marketplace_apps ADD COLUMN IF NOT EXISTS payout_currency TEXT NOT NULL DEFAULT 'NOK'`);
      await db.execute(sql`ALTER TABLE marketplace_apps ADD COLUMN IF NOT EXISTS payout_schedule TEXT NOT NULL DEFAULT 'monthly'`);

      await db.execute(sql`ALTER TABLE marketplace_app_payouts ADD COLUMN IF NOT EXISTS stripe_payout_id TEXT`);
      await db.execute(sql`ALTER TABLE marketplace_app_payouts ADD COLUMN IF NOT EXISTS idempotency_key TEXT`);
      await db.execute(sql`ALTER TABLE marketplace_app_payouts ADD COLUMN IF NOT EXISTS failure_reason TEXT`);
      await db.execute(sql`ALTER TABLE marketplace_app_payouts ADD COLUMN IF NOT EXISTS report_pdf_key TEXT`);
      await db.execute(sql`ALTER TABLE marketplace_app_payouts ADD COLUMN IF NOT EXISTS report_csv_key TEXT`);
      await db.execute(sql`ALTER TABLE marketplace_app_payouts ADD COLUMN IF NOT EXISTS installation_count INTEGER NOT NULL DEFAULT 0`);
      await db.execute(sql`ALTER TABLE marketplace_app_payouts ADD COLUMN IF NOT EXISTS triggered_by VARCHAR`);
      await db.execute(sql`ALTER TABLE marketplace_app_payouts ADD COLUMN IF NOT EXISTS triggered_at TIMESTAMP`);
      await db.execute(sql`ALTER TABLE marketplace_app_payouts ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT NOW() NOT NULL`);
    } catch (err) {
      logger.warn("app-marketplace/ensure", "" + (err as Error).message);
      throw err;
    }
  })();
  return ensurePromise;
}
