-- Task #565 — Stop creating duplicate consent rows when banners and SDK
-- both record consent.
--
-- Tilføyer `is_current`-kolonne til consent_log slik at admin-rapporter
-- kan plukke én gjeldende rad per (besøkende, frontId) uten å måtte
-- deduplisere mellom banner-skriv (full purposes-map, source = 'banner')
-- og SDK-skriv (én kind av gangen, source = 'api').
--
-- Idempotent — bruker IF NOT EXISTS for kolonne og indeks slik at den
-- kan kjøres flere ganger trygt.

-- shared/schema/billing.ts :: consentLog
-- Created here so `drizzle-kit migrate` kan applisere kjeden på en frisk
-- DB. Tabellen ble historisk opprettet via `db:push` og var dermed ikke
-- synlig for migrate-kanalen før denne migrasjonen prøvde å ALTER den.
CREATE TABLE IF NOT EXISTS "consent_log" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "customer_id" varchar,
  "visitor_hash" text,
  "front_id" varchar,
  "purposes" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "banner_version" integer,
  "source" text NOT NULL DEFAULT 'banner',
  "ip" text,
  "user_agent" text,
  "created_at" timestamp DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "consent_log_customer_idx" ON "consent_log" ("customer_id");
CREATE INDEX IF NOT EXISTS "consent_log_visitor_idx" ON "consent_log" ("visitor_hash");
CREATE INDEX IF NOT EXISTS "consent_log_front_idx" ON "consent_log" ("front_id");
CREATE INDEX IF NOT EXISTS "consent_log_created_idx" ON "consent_log" ("created_at");

ALTER TABLE consent_log
  ADD COLUMN IF NOT EXISTS is_current boolean NOT NULL DEFAULT true;

CREATE INDEX IF NOT EXISTS consent_log_current_idx ON consent_log(is_current);

-- Backfill: marker bare den nyeste raden per logiske identitet + front
-- som current. Vi speiler runtime-semantikken i `recordConsent`:
--   * når customer_id finnes vinner den som identitetsnøkkel — selv om
--     visitor_hash også er satt (SDK-skriv kan populere begge), så vi
--     ignorerer visitor_hash for innloggede rader for å unngå at en
--     rotert session-fingeravtrykk lager flere "current"-rader for
--     samme kunde + front.
--   * når customer_id er NULL faller vi tilbake til visitor_hash for
--     anonyme besøkende.
-- Eldre rader i samme partisjon settes til is_current = false.
WITH ranked AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY
        CASE WHEN customer_id IS NOT NULL THEN 'c:' || customer_id
             ELSE 'v:' || COALESCE(visitor_hash, '__null__')
        END,
        COALESCE(front_id, '__null__')
      ORDER BY created_at DESC, id DESC
    ) AS rn
  FROM consent_log
)
UPDATE consent_log c
SET is_current = (r.rn = 1)
FROM ranked r
WHERE c.id = r.id;

-- Backfill source — sikkerhetsnett for rader som tidligere kan ha hatt
-- NULL/tom verdi før defaulten ble satt. Banner var den opprinnelige
-- skrivekanalen, så det er den korrekte historiske kategorien.
UPDATE consent_log
SET source = 'banner'
WHERE source IS NULL OR source = '';

-- Doble bånd for "én current rad per identitet+front" på databasenivå.
-- Partielle unique-indekser komplementerer transaksjonen i
-- `recordConsent` — selv om to skrivekall mot samme identitet skulle
-- løpe parallelt, vil PostgreSQL avvise duplikate is_current=true-rader.
-- Vi bruker COALESCE(front_id, '') for å håndtere NULL korrekt
-- (PostgreSQL behandler NULL som distinkt i unique-indekser ellers).
CREATE UNIQUE INDEX IF NOT EXISTS consent_log_current_customer_unique
  ON consent_log (customer_id, COALESCE(front_id, ''))
  WHERE is_current = true AND customer_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS consent_log_current_visitor_unique
  ON consent_log (visitor_hash, COALESCE(front_id, ''))
  WHERE is_current = true AND customer_id IS NULL AND visitor_hash IS NOT NULL;
