-- Task #615 — La kunder se sporing live i kunde-portalen.
--
-- Bakgrunn: Vi bestilte allerede PostNord/Bring-fraktlapper og lagret
-- sporings-nummer på `shipments` (utgående) og `withdrawal_requests`
-- (retur). Kunde-portalen viste bare nummeret som tekst. For å bygge
-- en visuell tidslinje (innlevert → underveis → levert) trenger vi en
-- normalisert hendelses-logg som både utgående og inngående kan dele.
--
-- Migrasjonen er idempotent slik at den kan kjøres trygt på databaser
-- hvor `drizzle-kit push` allerede har lagt til tabellen under
-- utvikling. Eksisterende `shipments.events` JSONB beholdes parallelt
-- for back-compat med kallere som leser den direkte.

CREATE TABLE IF NOT EXISTS shipment_tracking_events (
  id            varchar     PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_type  text        NOT NULL,
  subject_id    varchar     NOT NULL,
  carrier       text,
  type          text        NOT NULL,
  status        text,
  occurred_at   timestamp   NOT NULL,
  location      text,
  description   text,
  raw_id        text,
  raw           jsonb,
  created_at    timestamp   NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS shipment_tracking_events_subject_idx
  ON shipment_tracking_events (subject_type, subject_id, occurred_at);

CREATE UNIQUE INDEX IF NOT EXISTS shipment_tracking_events_dedup_uq
  ON shipment_tracking_events (subject_type, subject_id, raw_id);
