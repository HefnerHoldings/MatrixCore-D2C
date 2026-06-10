# RR-1 Retur-skjema og fraud-fundament

## What & Why
Erstatte den statiske `AngrerettRetur.tsx`-CMS-siden med et ekte interaktivt retur-skjema på begge storefronts (royal-tan + template), legge på multi-felt-identifisering av ordre, en standardisert grunn-taxonomi, foto-opplasting, og fundamentet for fraud-deteksjon. Dette er foundation for alle de andre RR-tasks — uten skjema, identifisering og en utvidet `withdrawal_requests`-tabell kan ikke auto-motoren (RR-2), inspeksjons-flyten (RR-3), e-post-motoren (RR-4) eller bytte/innsikt (RR-5) bygges.

I dag må kunden sende e-post til retur@royaltan.no — det bryter med all annen self-service og gjør at admin må taste inn alt manuelt i `Returbehandling.tsx`.

## Done looks like
- Storefront-rute `/angrerett` (begge fronter) viser et skjema, ikke statisk CMS-tekst.
- Kunden kan finne ordren sin via ETT av: ordrenummer, e-post + ca. dato, telefon + ca. dato, eller navn + postnummer.
- Ved flere treff vises en maskert liste (siste 4 av telefon, første bokstav i navn) og kunden velger riktig ordre.
- Kunden velger linjer (delvis retur), type (Angrerett / Reklamasjon / Bytt / Annet), grunn fra fast taxonomi + fri tekst.
- Reklamasjon krever minst ett bilde; opplasting går til object storage og lagres som `customer_photo_path` i `withdrawal_requests`.
- Innsendelse oppretter rad i `withdrawal_requests` med `request_type`, `customer_reason_code`, `customer_reason_text`, `status='pending'`.
- Rate-limit (per IP og per e-post/telefon) på lookup-endepunktet for å hindre PII-snoking.
- Telleverk i ny `return_fraud_signals`-tabell oppdateres ved hver innsending (returer siste 90 dg per kunde).
- Admin-siden `Returbehandling.tsx` viser de nye feltene (type, grunn-kode, bilder) i drawer.
- Konfigurasjon under `system_settings.return_policy` med default-verdier (kunde betaler retur-frakt på angrerett, 0/30/100 % restocking, 2 000 kr auto-grense, kun uåpnet for forbruksvare, kun første shipment for abo) — verdiene leses, men håndheves først i RR-2/RR-3.

## Out of scope
- Auto-godkjennelses-motor (RR-2).
- Inspeksjons-skjerm og kreditering-gate (RR-3).
- Regel-basert e-post-mal og signed-URL status-side (RR-4).
- Bytte-flow som oppretter ny ordre (RR-5).

## Steps
1. **Schema-utvidelse** — Legg til `request_type` (`angrerett|reklamasjon|bytt|annet`), `customer_reason_code` (enum), `customer_reason_text`, `auto_decision_reason` (JSONB, fylles i RR-2) på `withdrawal_requests`. Ny tabell `return_fraud_signals` (customerId, windowStart, returnsCount90d, flaggedAt). Ny `system_settings.return_policy`-nøkkel med Zod-validert default. Kjør via `db:push -- --force`.
2. **Lookup-endepunkt** — `POST /api/storefront/v1/returns/lookup` som tar `{ orderNumber? | email+approxDate? | phone+approxDate? | name+zipCode }`, gjør fuzzy-match, krever minst to felt utenfor ordrenummer-grenen, returnerer maskerte treff. Rate-limit per IP og per identifikator.
3. **Submit-endepunkt** — `POST /api/storefront/v1/returns` som validerer linjer mot ordre, lagrer `withdrawal_request`, oppdaterer `return_fraud_signals`, og legger ved opplastede bilder fra object storage (signert upload-URL flow). Idempotency-key på header.
4. **Storefront-skjema (royal-tan)** — Erstatt `artifacts/storefront-royal-tan/src/pages/AngrerettRetur.tsx` med flerstegs-skjema (identifisering → ordre-velger → type → linjer/grunn → foto → bekreft). Bruk `sdk` for kall.
5. **Storefront-skjema (template)** — Implementer samme skjema som delt komponent under `artifacts/storefront-template/src/pages/` slik at Ditt Selskap og fremtidige fronter arver det.
6. **Admin-drawer-utvidelse** — Vis `request_type`, `customer_reason_code`, `customer_reason_text`, opplastede bilder, og fraud-teller i `Returbehandling.tsx` sin detail-panel.
7. **Tester** — Integrasjonstest av lookup (eksakt/flere/ingen treff + rate-limit), submit (validering + idempotency + fraud-tellerøkning), og minst én storefront-e2e som går gjennom hele skjemaet.

## Relevant files
- `client/src/pages/admin/_shell/Returbehandling.tsx`
- `artifacts/storefront-royal-tan/src/pages/AngrerettRetur.tsx`
- `artifacts/storefront-template/src/pages`
- `server/routes/withdrawals-admin.ts`
- `server/routes/admin-refunds.ts`
- `server/routes/storefront-v1.ts`
- `server/services/refunds-ensure.ts`
- `shared/schema/billing.ts:248-380`
- `shared/contracts/storefront-v1.ts`
- `packages/storefront-sdk`
