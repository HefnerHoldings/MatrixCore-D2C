// Task #2492 — Marketplace MVP-1: runtime safety-net DDL.
// Drizzle-skjemaet i shared/schema/marketplace.ts er sannheten; denne
// `ensureMarketplaceTables` finnes for prod-noder som starter uten
// interaktiv `npm run db:push`. Mønster lik `credit-ensure.ts`.
import { db } from "../../db";
import { sql } from "drizzle-orm";
import { logger } from "../../logger";

let ensurePromise: Promise<void> | null = null;

export async function ensureMarketplaceTables(): Promise<void> {
  if (ensurePromise) return ensurePromise;
  ensurePromise = (async () => {
    try {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS vendors (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          tenant_id VARCHAR NOT NULL,
          organization_id VARCHAR,
          name TEXT NOT NULL,
          slug TEXT NOT NULL,
          org_number TEXT,
          country_code TEXT NOT NULL DEFAULT 'NO',
          contact_name TEXT,
          contact_email TEXT,
          contact_phone TEXT,
          iban TEXT,
          bic TEXT,
          stripe_account_id TEXT,
          stripe_charges_enabled BOOLEAN NOT NULL DEFAULT FALSE,
          stripe_payouts_enabled BOOLEAN NOT NULL DEFAULT FALSE,
          default_commission_bps INTEGER NOT NULL DEFAULT 1500,
          payout_schedule TEXT NOT NULL DEFAULT 'weekly',
          payout_currency TEXT NOT NULL DEFAULT 'NOK',
          status TEXT NOT NULL DEFAULT 'pending',
          rejected_reason TEXT,
          metadata JSONB DEFAULT '{}'::jsonb,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL,
          updated_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS vendors_tenant_idx ON vendors (tenant_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS vendors_status_idx ON vendors (status)`);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS vendors_tenant_slug_uq ON vendors (tenant_id, slug)`);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS vendors_tenant_orgnr_uq ON vendors (tenant_id, org_number)`);

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS vendor_users (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          vendor_id VARCHAR NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
          email TEXT NOT NULL,
          password_hash TEXT,
          invite_token TEXT,
          invite_expires_at TIMESTAMP,
          role TEXT NOT NULL DEFAULT 'owner',
          is_active BOOLEAN NOT NULL DEFAULT TRUE,
          last_login_at TIMESTAMP,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL,
          updated_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS vendor_users_vendor_idx ON vendor_users (vendor_id)`);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS vendor_users_vendor_email_uq ON vendor_users (vendor_id, email)`);

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS vendor_kyc_docs (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          vendor_id VARCHAR NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
          kind TEXT NOT NULL,
          file_name TEXT NOT NULL,
          storage_key TEXT NOT NULL,
          content_type TEXT,
          size_bytes INTEGER,
          status TEXT NOT NULL DEFAULT 'uploaded',
          reviewer_note TEXT,
          reviewed_by VARCHAR,
          reviewed_at TIMESTAMP,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS vendor_kyc_docs_vendor_idx ON vendor_kyc_docs (vendor_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS vendor_kyc_docs_status_idx ON vendor_kyc_docs (status)`);

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS vendor_commission_rules (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          tenant_id VARCHAR NOT NULL,
          vendor_id VARCHAR NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
          category_slug TEXT,
          commission_bps INTEGER NOT NULL,
          notes TEXT,
          is_active BOOLEAN NOT NULL DEFAULT TRUE,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL,
          updated_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS vendor_commission_rules_tenant_idx ON vendor_commission_rules (tenant_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS vendor_commission_rules_vendor_idx ON vendor_commission_rules (vendor_id)`);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS vendor_commission_rules_vendor_category_uq ON vendor_commission_rules (vendor_id, category_slug)`);

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS vendor_payouts (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          tenant_id VARCHAR NOT NULL,
          vendor_id VARCHAR NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
          period_start TIMESTAMP NOT NULL,
          period_end TIMESTAMP NOT NULL,
          currency TEXT NOT NULL DEFAULT 'NOK',
          gross_ore INTEGER NOT NULL DEFAULT 0,
          fee_ore INTEGER NOT NULL DEFAULT 0,
          refund_ore INTEGER NOT NULL DEFAULT 0,
          net_ore INTEGER NOT NULL DEFAULT 0,
          line_count INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'pending',
          stripe_transfer_id TEXT,
          stripe_payout_id TEXT,
          failure_reason TEXT,
          idempotency_key TEXT,
          triggered_by VARCHAR,
          triggered_at TIMESTAMP,
          paid_at TIMESTAMP,
          report_pdf_key TEXT,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL,
          updated_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS vendor_payouts_tenant_idx ON vendor_payouts (tenant_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS vendor_payouts_vendor_idx ON vendor_payouts (vendor_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS vendor_payouts_status_idx ON vendor_payouts (status)`);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS vendor_payouts_vendor_period_uq ON vendor_payouts (vendor_id, period_start, period_end)`);

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS vendor_payout_lines (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          payout_id VARCHAR NOT NULL REFERENCES vendor_payouts(id) ON DELETE CASCADE,
          order_item_id VARCHAR NOT NULL,
          order_id VARCHAR NOT NULL,
          vendor_amount_ore INTEGER NOT NULL,
          platform_commission_ore INTEGER NOT NULL,
          product_name TEXT NOT NULL,
          quantity INTEGER NOT NULL DEFAULT 1,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS vendor_payout_lines_payout_idx ON vendor_payout_lines (payout_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS vendor_payout_lines_order_idx ON vendor_payout_lines (order_id)`);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS vendor_payout_lines_item_uq ON vendor_payout_lines (order_item_id)`);

      // order_items vendor-kolonner (Task #2492). Nullable så eksisterende
      // rader uten vendor forblir gyldige.
      await db.execute(sql`ALTER TABLE order_items ADD COLUMN IF NOT EXISTS vendor_id VARCHAR`);
      await db.execute(sql`ALTER TABLE order_items ADD COLUMN IF NOT EXISTS vendor_amount_ore INTEGER`);
      await db.execute(sql`ALTER TABLE order_items ADD COLUMN IF NOT EXISTS platform_commission_ore INTEGER`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS order_items_vendor_idx ON order_items (vendor_id)`);
      // Task #2492 — produkter kan eies av en vendor.
      await db.execute(sql`ALTER TABLE products ADD COLUMN IF NOT EXISTS vendor_id VARCHAR`);
      await db.execute(sql`ALTER TABLE products ADD COLUMN IF NOT EXISTS vendor_commission_bps INTEGER`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS products_vendor_idx ON products (vendor_id)`);

      // Task #2763 — per-vendor fulfillment-ordrer (felles handlekurv).
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS vendor_fulfillment_orders (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          tenant_id VARCHAR NOT NULL,
          vendor_id VARCHAR NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
          parent_order_id VARCHAR NOT NULL,
          status TEXT NOT NULL DEFAULT 'pending',
          line_count INTEGER NOT NULL DEFAULT 0,
          vendor_total_ore INTEGER NOT NULL DEFAULT 0,
          platform_commission_ore INTEGER NOT NULL DEFAULT 0,
          carrier TEXT,
          tracking_number TEXT,
          shipped_at TIMESTAMP,
          delivered_at TIMESTAMP,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL,
          updated_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS vendor_fulfillment_orders_tenant_idx ON vendor_fulfillment_orders (tenant_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS vendor_fulfillment_orders_vendor_idx ON vendor_fulfillment_orders (vendor_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS vendor_fulfillment_orders_parent_idx ON vendor_fulfillment_orders (parent_order_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS vendor_fulfillment_orders_status_idx ON vendor_fulfillment_orders (status)`);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS vendor_fulfillment_orders_vendor_order_uq ON vendor_fulfillment_orders (vendor_id, parent_order_id)`);

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS vendor_fulfillment_items (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          fulfillment_order_id VARCHAR NOT NULL REFERENCES vendor_fulfillment_orders(id) ON DELETE CASCADE,
          order_item_id VARCHAR NOT NULL,
          product_name TEXT NOT NULL,
          sku TEXT,
          quantity INTEGER NOT NULL DEFAULT 1,
          vendor_amount_ore INTEGER NOT NULL DEFAULT 0,
          platform_commission_ore INTEGER NOT NULL DEFAULT 0,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS vendor_fulfillment_items_order_idx ON vendor_fulfillment_items (fulfillment_order_id)`);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS vendor_fulfillment_items_orderitem_uq ON vendor_fulfillment_items (order_item_id)`);

      // Task #2873 — Marketplace vendor-onboarding utvidelser (Modul M).
      await db.execute(sql`ALTER TABLE vendors ADD COLUMN IF NOT EXISTS description TEXT`);
      await db.execute(sql`ALTER TABLE vendors ADD COLUMN IF NOT EXISTS logo_url TEXT`);
      await db.execute(sql`ALTER TABLE vendors ADD COLUMN IF NOT EXISTS banner_url TEXT`);
      await db.execute(sql`ALTER TABLE vendors ADD COLUMN IF NOT EXISTS shipping_policy TEXT`);
      await db.execute(sql`ALTER TABLE vendors ADD COLUMN IF NOT EXISTS return_policy TEXT`);
      await db.execute(sql`ALTER TABLE vendors ADD COLUMN IF NOT EXISTS kyc_completed_at TIMESTAMP`);
      await db.execute(sql`ALTER TABLE vendors ADD COLUMN IF NOT EXISTS payout_hold_reason TEXT`);

      await db.execute(sql`ALTER TABLE vendor_commission_rules ADD COLUMN IF NOT EXISTS product_id VARCHAR`);
      await db.execute(sql`ALTER TABLE vendor_commission_rules ADD COLUMN IF NOT EXISTS min_amount_ore INTEGER NOT NULL DEFAULT 0`);
      await db.execute(sql`ALTER TABLE vendor_commission_rules ADD COLUMN IF NOT EXISTS tier_rules JSONB`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS vendor_commission_rules_product_idx ON vendor_commission_rules (product_id)`);

      await db.execute(sql`ALTER TABLE vendor_payouts ADD COLUMN IF NOT EXISTS report_csv_key TEXT`);

      // Felles payout-audit-log brukes også av app-marketplace (Modul N)
      // via subject_kind-diskriminatoren ("vendor" | "app_developer").
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS marketplace_payout_audit_log (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          tenant_id VARCHAR NOT NULL,
          subject_kind TEXT NOT NULL,
          subject_id VARCHAR NOT NULL,
          payout_id VARCHAR,
          action TEXT NOT NULL,
          actor_id VARCHAR,
          amount_ore INTEGER,
          currency TEXT,
          reason TEXT,
          details JSONB,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS marketplace_payout_audit_tenant_idx ON marketplace_payout_audit_log (tenant_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS marketplace_payout_audit_subject_idx ON marketplace_payout_audit_log (subject_kind, subject_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS marketplace_payout_audit_payout_idx ON marketplace_payout_audit_log (payout_id)`);
    } catch (err) {
      logger.warn("marketplace/ensure", "" + (err as Error).message);
      throw err;
    }
  })();
  return ensurePromise;
}
