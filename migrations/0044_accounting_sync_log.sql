-- Task #2376 — Tripletex API-konnektor: idempotens-logg for eksterne push-er.
-- (connector_row_id, kind, ref) er unik; brukes for å hindre dobbel-bokføring
-- ved retry av samme voucher / customer / attachment / period_close /
-- payments_pull. Speiler shared/schema/accounting.ts.
CREATE TABLE IF NOT EXISTS accounting_sync_log (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  connector_row_id VARCHAR NOT NULL,
  kind TEXT NOT NULL,
  ref TEXT NOT NULL,
  external_id TEXT,
  synced_at TIMESTAMP NOT NULL DEFAULT NOW(),
  status TEXT NOT NULL DEFAULT 'ok',
  error_message TEXT,
  payload JSONB
);

CREATE UNIQUE INDEX IF NOT EXISTS accounting_sync_log_uq
  ON accounting_sync_log(connector_row_id, kind, ref);

CREATE INDEX IF NOT EXISTS accounting_sync_log_kind_idx
  ON accounting_sync_log(connector_row_id, kind, synced_at);
