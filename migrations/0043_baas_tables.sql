-- BaaS MVP (Task #2295): tenant-scoped public REST API.
-- Speiler shared/schema/baas.ts en-til-en (kolonnenavn, typer, indekser).
-- Idempotent — kan kjøres etter db:push.

CREATE TABLE IF NOT EXISTS "baas_api_keys" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  "tenant_id" varchar NOT NULL,
  "organization_id" varchar,
  "name" text NOT NULL,
  "key_prefix" text NOT NULL,
  "key_hash" text NOT NULL UNIQUE,
  "scopes" text[] NOT NULL DEFAULT '{}'::text[],
  "rate_limit_per_min" integer,
  "environment" text NOT NULL DEFAULT 'live',
  "created_by_user_id" varchar,
  "last_used_at" timestamp,
  "revoked_at" timestamp,
  "expires_at" timestamp,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "baas_api_keys_tenant_idx" ON "baas_api_keys" ("tenant_id");
CREATE INDEX IF NOT EXISTS "baas_api_keys_prefix_idx" ON "baas_api_keys" ("key_prefix");

CREATE TABLE IF NOT EXISTS "baas_webhook_endpoints" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  "tenant_id" varchar NOT NULL,
  "url" text NOT NULL,
  "secret" text NOT NULL,
  "event_types" text[] NOT NULL DEFAULT '{*}'::text[],
  "description" text,
  "enabled" boolean NOT NULL DEFAULT true,
  "consecutive_failures" integer NOT NULL DEFAULT 0,
  "disabled_reason" text,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "baas_webhook_endpoints_tenant_idx" ON "baas_webhook_endpoints" ("tenant_id");
CREATE INDEX IF NOT EXISTS "baas_webhook_endpoints_enabled_idx" ON "baas_webhook_endpoints" ("enabled");

CREATE TABLE IF NOT EXISTS "baas_webhook_deliveries" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  "endpoint_id" varchar NOT NULL REFERENCES "baas_webhook_endpoints"("id") ON DELETE CASCADE,
  "tenant_id" varchar NOT NULL,
  "event_id" varchar NOT NULL,
  "event_type" text NOT NULL,
  "payload" jsonb NOT NULL,
  "status" text NOT NULL DEFAULT 'pending',
  "attempt" integer NOT NULL DEFAULT 0,
  "response_code" integer,
  "response_body" text,
  "error_message" text,
  "next_retry_at" timestamp,
  "delivered_at" timestamp,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "baas_webhook_deliveries_endpoint_idx" ON "baas_webhook_deliveries" ("endpoint_id","created_at");
CREATE INDEX IF NOT EXISTS "baas_webhook_deliveries_status_idx" ON "baas_webhook_deliveries" ("status","next_retry_at");
CREATE INDEX IF NOT EXISTS "baas_webhook_deliveries_tenant_idx" ON "baas_webhook_deliveries" ("tenant_id","created_at");
CREATE UNIQUE INDEX IF NOT EXISTS "baas_webhook_deliveries_endpoint_event_uq" ON "baas_webhook_deliveries" ("endpoint_id","event_id");

CREATE TABLE IF NOT EXISTS "baas_api_audit_log" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  "tenant_id" varchar,
  "api_key_id" varchar,
  "method" text NOT NULL,
  "route" text NOT NULL,
  "status" integer NOT NULL,
  "latency_ms" integer NOT NULL,
  "ip" text,
  "user_agent" text,
  "request_id" varchar,
  "error_code" text,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "baas_api_audit_tenant_idx" ON "baas_api_audit_log" ("tenant_id","created_at");
CREATE INDEX IF NOT EXISTS "baas_api_audit_apikey_idx" ON "baas_api_audit_log" ("api_key_id","created_at");
CREATE INDEX IF NOT EXISTS "baas_api_audit_status_idx" ON "baas_api_audit_log" ("status");

CREATE TABLE IF NOT EXISTS "baas_idempotency_keys" (
  "tenant_id" varchar NOT NULL,
  "key" text NOT NULL,
  "request_hash" text NOT NULL,
  "response_status" integer NOT NULL,
  "response_body" jsonb,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "expires_at" timestamp NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "baas_idempotency_keys_pk" ON "baas_idempotency_keys" ("tenant_id","key");
CREATE INDEX IF NOT EXISTS "baas_idempotency_keys_expires_idx" ON "baas_idempotency_keys" ("expires_at");

CREATE TABLE IF NOT EXISTS "baas_rate_limit_counters" (
  "api_key_id" varchar NOT NULL,
  "window_start" timestamp NOT NULL,
  "count" integer NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS "baas_rate_limit_counters_pk" ON "baas_rate_limit_counters" ("api_key_id","window_start");
CREATE INDEX IF NOT EXISTS "baas_rate_limit_counters_window_idx" ON "baas_rate_limit_counters" ("window_start");
