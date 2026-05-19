// Task #2297 — DDL bootstrap for B2B-tabeller.
// Idempotent CREATE TABLE IF NOT EXISTS, mønster lik `credit-ensure.ts`.
// Drizzle-skjemaet i `shared/schema/b2b.ts` er sannheten — dette er
// runtime-safety-net for prod-noder som kjører uten interaktiv `db:push`.
import { db } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";

const TAG = "B2B";
let ensurePromise: Promise<void> | null = null;

export async function ensureB2BTables(): Promise<void> {
  if (ensurePromise) return ensurePromise;
  ensurePromise = (async () => {
    try {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS business_accounts (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          tenant_id VARCHAR NOT NULL,
          organization_id VARCHAR,
          name TEXT NOT NULL,
          org_number TEXT,
          country_code TEXT DEFAULT 'NO',
          billing_email TEXT,
          billing_address JSONB DEFAULT '{}'::jsonb,
          credit_limit_ore INTEGER NOT NULL DEFAULT 0,
          credit_currency TEXT NOT NULL DEFAULT 'NOK',
          payment_terms_days INTEGER NOT NULL DEFAULT 14,
          approval_threshold_ore INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'active',
          notes TEXT,
          metadata JSONB DEFAULT '{}'::jsonb,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL,
          updated_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS business_accounts_tenant_idx ON business_accounts (tenant_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS business_accounts_org_idx ON business_accounts (organization_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS business_accounts_status_idx ON business_accounts (status)`);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS business_accounts_tenant_orgnr_uq ON business_accounts (tenant_id, org_number)`);

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS business_users (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          business_account_id VARCHAR NOT NULL REFERENCES business_accounts(id) ON DELETE CASCADE,
          customer_id VARCHAR NOT NULL,
          role TEXT NOT NULL DEFAULT 'purchaser',
          can_approve_above_ore INTEGER NOT NULL DEFAULT 0,
          is_active BOOLEAN NOT NULL DEFAULT true,
          invited_at TIMESTAMP,
          accepted_at TIMESTAMP,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS business_users_account_customer_uq ON business_users (business_account_id, customer_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS business_users_customer_idx ON business_users (customer_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS business_users_role_idx ON business_users (role)`);
      // Task #2752 — daglig/månedlig kjøps-grense pr innkjøper.
      await db.execute(sql`ALTER TABLE business_users ADD COLUMN IF NOT EXISTS daily_limit_ore INTEGER NOT NULL DEFAULT 0`);
      await db.execute(sql`ALTER TABLE business_users ADD COLUMN IF NOT EXISTS monthly_limit_ore INTEGER NOT NULL DEFAULT 0`);

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS purchase_approvals (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          business_account_id VARCHAR NOT NULL REFERENCES business_accounts(id) ON DELETE CASCADE,
          order_id VARCHAR,
          cart_snapshot JSONB DEFAULT '{}'::jsonb,
          amount_ore INTEGER NOT NULL,
          currency TEXT NOT NULL DEFAULT 'NOK',
          purchase_order_ref TEXT,
          requested_by_customer_id VARCHAR NOT NULL,
          decided_by_customer_id VARCHAR,
          status TEXT NOT NULL DEFAULT 'pending',
          comment TEXT,
          requested_at TIMESTAMP DEFAULT NOW() NOT NULL,
          decided_at TIMESTAMP,
          expires_at TIMESTAMP
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS purchase_approvals_account_idx ON purchase_approvals (business_account_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS purchase_approvals_status_idx ON purchase_approvals (status)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS purchase_approvals_requested_idx ON purchase_approvals (requested_at)`);
      // Task #2752 — token-hash + utløp for ett-klikks-godkjenning fra e-post.
      await db.execute(sql`ALTER TABLE purchase_approvals ADD COLUMN IF NOT EXISTS decision_token_hash TEXT`);
      await db.execute(sql`ALTER TABLE purchase_approvals ADD COLUMN IF NOT EXISTS decision_token_expires_at TIMESTAMP`);

      // Task #2412 — `b2b_price_lists`, `b2b_price_list_items` og
      // `b2b_customer_price_list_assignments` er fjernet. Bruk
      // `unified_price_lists`-modellen via `resolveUnifiedPrice`.

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS b2b_quotes (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          tenant_id VARCHAR NOT NULL,
          quote_number TEXT NOT NULL,
          business_account_id VARCHAR,
          customer_id VARCHAR,
          status TEXT NOT NULL DEFAULT 'draft',
          currency TEXT NOT NULL DEFAULT 'NOK',
          subtotal_ore INTEGER NOT NULL DEFAULT 0,
          vat_ore INTEGER NOT NULL DEFAULT 0,
          discount_ore INTEGER NOT NULL DEFAULT 0,
          total_ore INTEGER NOT NULL DEFAULT 0,
          valid_until TIMESTAMP,
          notes_internal TEXT,
          notes_customer TEXT,
          pdf_url TEXT,
          public_token TEXT,
          sent_at TIMESTAMP,
          viewed_at TIMESTAMP,
          accepted_at TIMESTAMP,
          rejected_at TIMESTAMP,
          converted_order_id VARCHAR,
          created_by_user_id VARCHAR,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL,
          updated_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS b2b_quotes_tenant_number_uq ON b2b_quotes (tenant_id, quote_number)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS b2b_quotes_account_idx ON b2b_quotes (business_account_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS b2b_quotes_customer_idx ON b2b_quotes (customer_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS b2b_quotes_status_idx ON b2b_quotes (status)`);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS b2b_quotes_public_token_uq ON b2b_quotes (public_token)`);

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS b2b_quote_lines (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          quote_id VARCHAR NOT NULL REFERENCES b2b_quotes(id) ON DELETE CASCADE,
          product_id VARCHAR,
          variant_id VARCHAR,
          description TEXT NOT NULL,
          sku TEXT,
          quantity INTEGER NOT NULL DEFAULT 1,
          unit_price_ore INTEGER NOT NULL,
          discount_ore INTEGER NOT NULL DEFAULT 0,
          vat_rate INTEGER NOT NULL DEFAULT 25,
          position INTEGER NOT NULL DEFAULT 0
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS b2b_quote_lines_quote_idx ON b2b_quote_lines (quote_id)`);

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS credit_checks (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          business_account_id VARCHAR REFERENCES business_accounts(id) ON DELETE CASCADE,
          customer_id VARCHAR,
          provider TEXT NOT NULL DEFAULT 'stub',
          score INTEGER,
          recommended_limit_ore INTEGER,
          raw_response JSONB DEFAULT '{}'::jsonb,
          status TEXT NOT NULL DEFAULT 'ok',
          error_message TEXT,
          checked_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS credit_checks_account_idx ON credit_checks (business_account_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS credit_checks_customer_idx ON credit_checks (customer_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS credit_checks_checked_idx ON credit_checks (checked_at)`);
      // Task #2377 — felter for cache + audit + normalisert provider-payload.
      await db.execute(sql`ALTER TABLE credit_checks ADD COLUMN IF NOT EXISTS tenant_id VARCHAR`);
      await db.execute(sql`ALTER TABLE credit_checks ADD COLUMN IF NOT EXISTS risk_band TEXT`);
      await db.execute(sql`ALTER TABLE credit_checks ADD COLUMN IF NOT EXISTS payment_history JSONB DEFAULT '{}'::jsonb`);
      await db.execute(sql`ALTER TABLE credit_checks ADD COLUMN IF NOT EXISTS requested_by_user_id VARCHAR`);
      await db.execute(sql`ALTER TABLE credit_checks ADD COLUMN IF NOT EXISTS expires_at TIMESTAMP`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS credit_checks_tenant_idx ON credit_checks (tenant_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS credit_checks_expires_idx ON credit_checks (expires_at)`);

      // Task #2377 — provider-config pr. tenant.
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS b2b_credit_provider_config (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          tenant_id VARCHAR NOT NULL,
          provider TEXT NOT NULL,
          is_default BOOLEAN NOT NULL DEFAULT false,
          credentials_secret_ref TEXT,
          settings JSONB NOT NULL DEFAULT '{}'::jsonb,
          cache_ttl_seconds INTEGER NOT NULL DEFAULT 2592000,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL,
          updated_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS b2b_credit_provider_config_tenant_provider_uq ON b2b_credit_provider_config (tenant_id, provider)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS b2b_credit_provider_config_default_idx ON b2b_credit_provider_config (tenant_id, is_default)`);

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS contract_pricing_agreements (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          tenant_id VARCHAR NOT NULL,
          business_account_id VARCHAR NOT NULL REFERENCES business_accounts(id) ON DELETE CASCADE,
          product_id VARCHAR NOT NULL,
          variant_id VARCHAR,
          tiers JSONB NOT NULL DEFAULT '[]'::jsonb,
          year INTEGER NOT NULL,
          current_volume INTEGER NOT NULL DEFAULT 0,
          current_tier_min_volume INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'active',
          valid_from TIMESTAMP,
          valid_to TIMESTAMP,
          notes TEXT,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL,
          updated_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS contract_pricing_account_idx ON contract_pricing_agreements (business_account_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS contract_pricing_product_idx ON contract_pricing_agreements (product_id)`);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS contract_pricing_uq ON contract_pricing_agreements (business_account_id, product_id, variant_id, year)`);

      // Task #2441 — RFQ-tabeller (Drizzle-skjema: shared/schema/b2b-rfq.ts).
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS rfq_requests (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          tenant_id VARCHAR NOT NULL,
          rfq_number TEXT NOT NULL,
          business_account_id VARCHAR,
          customer_id VARCHAR,
          contact_name TEXT,
          contact_email TEXT,
          contact_phone TEXT,
          currency TEXT NOT NULL DEFAULT 'NOK',
          message TEXT,
          status TEXT NOT NULL DEFAULT 'new',
          assigned_to_user_id VARCHAR,
          quote_id VARCHAR,
          metadata JSONB DEFAULT '{}'::jsonb,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL,
          updated_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS rfq_requests_tenant_number_uq ON rfq_requests (tenant_id, rfq_number)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS rfq_requests_tenant_idx ON rfq_requests (tenant_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS rfq_requests_status_idx ON rfq_requests (status)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS rfq_requests_account_idx ON rfq_requests (business_account_id)`);

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS rfq_lines (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          rfq_id VARCHAR NOT NULL REFERENCES rfq_requests(id) ON DELETE CASCADE,
          product_id VARCHAR,
          variant_id VARCHAR,
          description TEXT NOT NULL,
          sku TEXT,
          quantity INTEGER NOT NULL DEFAULT 1,
          target_unit_price_ore INTEGER,
          notes TEXT,
          position INTEGER NOT NULL DEFAULT 0
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS rfq_lines_rfq_idx ON rfq_lines (rfq_id)`);

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS rfq_audit (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          tenant_id VARCHAR NOT NULL,
          rfq_id VARCHAR,
          quote_id VARCHAR,
          approval_id VARCHAR,
          action TEXT NOT NULL,
          actor_user_id VARCHAR,
          actor_customer_id VARCHAR,
          details JSONB NOT NULL DEFAULT '{}'::jsonb,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS rfq_audit_tenant_idx ON rfq_audit (tenant_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS rfq_audit_rfq_idx ON rfq_audit (rfq_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS rfq_audit_quote_idx ON rfq_audit (quote_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS rfq_audit_created_idx ON rfq_audit (created_at)`);

      logger.info(`[${TAG}] B2B-tabeller sikret (idempotent).`);
    } catch (err) {
      logger.error(`[${TAG}] Klarte ikke sikre B2B-tabeller`, { err: (err as Error).message });
      ensurePromise = null; // tillat retry
      throw err;
    }
  })();
  return ensurePromise;
}
