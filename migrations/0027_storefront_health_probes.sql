-- Task #910 — Vis utfalls-historikk for storefront-statussjekken.
-- Bakgrunnsjobben i `server/scheduler/storefront-health-check.ts` skriver
-- én rad pr. probe; admin-panelet (`StorefrontDeploy.tsx`) leser de siste
-- 50 + uptime-prosent siste 24t/7d. Rader eldre enn 30 dager trimmes etter
-- ~1% av tikkene. Indeksen på `probed_at` driver både list/order og
-- uptime-COUNT FILTER.
--
-- Tabellen opprettes også av `ensureStorefrontHealthProbesTable()` på
-- oppstart (server/storage/fronts.ts) for miljøer som ikke kjører
-- drizzle-kit migrate. CREATE … IF NOT EXISTS gjør de to trygge sammen.

CREATE TABLE IF NOT EXISTS "storefront_health_probes" (
  "id"          varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  "probed_at"   timestamp NOT NULL DEFAULT now(),
  "ok"          boolean NOT NULL,
  "status"      integer,
  "error"       text,
  "duration_ms" integer,
  "url"         text
);

CREATE INDEX IF NOT EXISTS "storefront_health_probes_probed_at_idx"
  ON "storefront_health_probes" ("probed_at");
