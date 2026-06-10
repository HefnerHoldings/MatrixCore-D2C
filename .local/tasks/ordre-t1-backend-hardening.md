# Ordre backend-hardening

## What & Why
Ordre-routene mangler kritiske ytelses- og sikkerhetstiltak: ingen sammensatt indeks på `orders(status, created_at)`, ingen tenant-scoping i `requireAdmin` (IDOR-risiko når Ditt Selskap går live), ingen rate-limit på admin-endepunkt, hardkodede norske feilmeldinger, etikett-routen blokkerer på e-post/SMS, og CSV-eksport hentes ut i 500-rads chunks fra nettleseren. Denne saken rydder backend-flaten og fjerner topp-ytelses- og sikkerhetshullene før vi skalerer.

## Done looks like
- Liste-spørringer på `/api/admin/orders` bruker indeks-scan (verifisert via `EXPLAIN ANALYZE`) selv ved 100k+ ordre.
- Admin fra front A får 403 på ordre som tilhører front B.
- Admin-routes har en throttle som beskytter mot dump (60 list/min, 600 detail/min per admin).
- Backend returnerer feil som `{ error_code: "ORDER.PHONE_REQUIRED" }`; klient lookup-er teksten i `nb.json`/`en.json`.
- `POST /api/admin/orders/:id/shipping-label` returnerer så snart etiketten er på plass; e-post/SMS sendes async via scheduler-bus.
- CSV-eksport går via `/api/admin/orders/export` som streamer text/csv direkte; nettleseren laster ned uten å bygge blob.

## Out of scope
- UI-endringer i Ordre-listen og drawer (egen sak).
- Tracking-poll-automasjon (egen sak).
- Tidssone-migrasjon på `timestamp`-kolonner (følger i egen DB-migrasjons-sak).

## Steps
1. **Indekser** — Legg til `orders_status_created_idx (status, created_at desc)` og `orders_front_status_idx (front_id, status)` i Drizzle-skjemaet og kjør `db:push --force`. Verifiser plan med `EXPLAIN ANALYZE` på listing-spørringen.
2. **Tenant-scoped autorisasjon** — Utvid `requireAdmin` (eller wrap-helper) slik at ordre-routes med `:id` slår opp `front_id` og avviser hvis admin ikke har tilgang. Logg avvisning som `security_event`.
3. **Admin rate-limit** — Per-admin throttle på alle `/api/admin/orders/*`-routes. Konfig i `system_settings`.
4. **Feilkode-kontrakt** — Erstatt hardkodede norske feilstrenger i ordre-routes med `error_code` + valgfri `details`. Klient-side wrapper i `useAdminApi` lookup-er `errors.<code>`-nøkkel; legg engelske og norske strenger i begge i18n-filer.
5. **Async etikett-notifikasjon** — Flytt e-post/SMS-utsending fra `shipping-label`-routen til en intern event-bus som scheduler eller queue plukker opp. Route returnerer etikett-payload med én gang.
6. **Streamet CSV-eksport** — Nytt `GET /api/admin/orders/export` som tar samme filter-query og streamer CSV med `res.write`. Cap eksport-rate per admin (1 samtidig + cooldown).
7. **Audit-spor** — Skriv `order_event` (kind=`label_generated`/`refund_issued`/`status_changed`) ved alle sensitive ordre-mutasjoner. Inkluder `actor_id`, `actor_email`, `payload`-diff. Klient bruker disse senere (egen sak).

## Relevant files
- `server/routes/orders.ts`
- `shared/schema/orders.ts`
- `server/auth.ts`
- `server/scheduler/`
- `client/src/hooks/useAdminApi.ts`
- `client/src/i18n/locales/nb.json`
- `client/src/i18n/locales/en.json`
