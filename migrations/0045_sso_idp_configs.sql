-- Task #2389 — SSO konfigurasjon per tenant/organisasjon.
CREATE TABLE IF NOT EXISTS "sso_idp_configs" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  "tenant_id" varchar NOT NULL,
  "organization_id" varchar,
  "provider" text NOT NULL,
  "display_name" text NOT NULL,
  "domain" text NOT NULL,
  "sso_url" text,
  "certificate_pem" text,
  "attribute_mapping" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "security_settings" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "is_active" boolean NOT NULL DEFAULT false,
  "linked_user_count" integer NOT NULL DEFAULT 0,
  "last_tested_at" timestamp,
  "last_test_status" text,
  "last_sync_at" timestamp,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "sso_idp_configs_org_domain_uq"
  ON "sso_idp_configs" ("organization_id", "domain");
CREATE INDEX IF NOT EXISTS "sso_idp_configs_active_idx"
  ON "sso_idp_configs" ("is_active");
CREATE INDEX IF NOT EXISTS "sso_idp_configs_tenant_idx"
  ON "sso_idp_configs" ("tenant_id");
