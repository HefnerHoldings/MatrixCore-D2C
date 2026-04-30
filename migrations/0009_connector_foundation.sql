-- Task #481 — Connector-fundament: BaseConnector, SecretStore, webhook-ingestor.
-- Idempotent — bruker IF NOT EXISTS overalt slik at allerede deployerte miljøer
-- (hvor tabellene ble opprettet via raw SQL i development) ikke feiler.

CREATE TABLE IF NOT EXISTS connectors_installed (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  front_id varchar,
  kind text NOT NULL,
  provider text NOT NULL,
  display_name text,
  status text NOT NULL DEFAULT 'inactive',
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  last_test_at timestamp,
  last_test_ok boolean,
  last_test_message text,
  created_by text,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS connectors_installed_kind_idx ON connectors_installed(kind);
CREATE INDEX IF NOT EXISTS connectors_installed_provider_idx ON connectors_installed(provider);
CREATE INDEX IF NOT EXISTS connectors_installed_status_idx ON connectors_installed(status);
-- Uniqueness inkluderer kind slik at samme provider-navn kan installeres
-- for ulike connector-kategorier på samme front uten kollisjon.
CREATE UNIQUE INDEX IF NOT EXISTS connectors_installed_front_kind_provider_uq ON connectors_installed(front_id, kind, provider);
-- Migrer bort gammelt indeks-navn (skipper hvis den ikke finnes).
DROP INDEX IF EXISTS connectors_installed_front_provider_uq;

CREATE TABLE IF NOT EXISTS connector_secrets (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  connector_id varchar NOT NULL,
  key text NOT NULL,
  ciphertext text NOT NULL,
  iv text NOT NULL,
  auth_tag text NOT NULL,
  key_version integer NOT NULL DEFAULT 1,
  last_rotated_at timestamp NOT NULL DEFAULT now(),
  created_at timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS connector_secrets_connector_idx ON connector_secrets(connector_id);
CREATE UNIQUE INDEX IF NOT EXISTS connector_secrets_connector_key_uq ON connector_secrets(connector_id, key);

CREATE TABLE IF NOT EXISTS webhook_mappings (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  connector_id varchar NOT NULL,
  source_event_type text NOT NULL DEFAULT '*',
  source_path text NOT NULL,
  target_event text NOT NULL,
  transform text NOT NULL DEFAULT 'identity',
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS webhook_mappings_connector_idx ON webhook_mappings(connector_id);
CREATE INDEX IF NOT EXISTS webhook_mappings_event_idx ON webhook_mappings(source_event_type);

CREATE TABLE IF NOT EXISTS webhook_inbox (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  connector_id varchar NOT NULL,
  kind text NOT NULL,
  provider text NOT NULL,
  external_event_id text,
  event_type text,
  status text NOT NULL DEFAULT 'pending',
  retries integer NOT NULL DEFAULT 0,
  raw_headers jsonb NOT NULL DEFAULT '{}'::jsonb,
  raw_payload jsonb NOT NULL,
  parsed_event jsonb,
  last_error text,
  next_attempt_at timestamp,
  processed_at timestamp,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS webhook_inbox_connector_idx ON webhook_inbox(connector_id);
CREATE INDEX IF NOT EXISTS webhook_inbox_status_idx ON webhook_inbox(status);
CREATE INDEX IF NOT EXISTS webhook_inbox_created_idx ON webhook_inbox(created_at);
CREATE UNIQUE INDEX IF NOT EXISTS webhook_inbox_dedupe_uq ON webhook_inbox(connector_id, external_event_id);

CREATE TABLE IF NOT EXISTS connector_audit_log (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  connector_id varchar,
  action text NOT NULL,
  actor_user_id text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS connector_audit_log_connector_idx ON connector_audit_log(connector_id);
CREATE INDEX IF NOT EXISTS connector_audit_log_action_idx ON connector_audit_log(action);
CREATE INDEX IF NOT EXISTS connector_audit_log_created_idx ON connector_audit_log(created_at);
