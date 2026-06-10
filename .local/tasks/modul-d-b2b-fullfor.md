# Modul D — B2B fullføres

## What & Why
B2B har pris-resolver (#2375), kreditt-sjekk (#2377), RFQ-MVP (#2441) og B2B-login (#2453). Gjenstående er bedriftskontoer-UI med flere innkjøpere og godkjenningshierarki (D2), kontrakts-pris-volum-trapper med tracking (D6), RFQ→tilbud-PDF med branding, og forfalls-pipeline (purring + inkasso-eksport). Trengs for "alle vertikaler"-løftet.

## Done looks like
- Bedrifts-admin kan organisere innkjøpere i hierarki: hver innkjøper får en daglig/månedlig kjøps-grense, og kjøp over grensen sendes til godkjenner via e-post med ett-klikks-godkjenning.
- Kontrakts-priser med volum-trapper (10/50/100 stk gir x/y/z rabatt) håndheves automatisk, og volum trackes pr. kontrakt-periode.
- RFQ→tilbud genererer signert PDF med tenantens branding, sendes til kunden med aksept-link.
- Forfalls-pipeline sender automatiske purringer (3/7/14 dager) og eksporterer til inkasso etter X dager.
- Modul-kortet viser "Levert" for D.

## Out of scope
- Endre eksisterende unified pricing-arkitektur (kun bygge på).
- Nye PSPs for B2B (eksisterende Stripe/Vipps/Klarna dekker).

## Steps
1. **Bedriftskontoer med godkjenningshierarki** — Utvid `business_accounts` med approver-relasjoner, kjøps-grenser pr. medlem, og auto-rute kjøp over grense til godkjenner med e-post + admin-UI.
2. **Kontrakts-priser med volum-trapper** — Nytt skjema for trapper pr. kunde/produkt, volume-tracking pr. kontrakt-periode i `unified_price_lists`, og pris-resolver respekterer trappen ved checkout.
3. **RFQ→tilbud-PDF** — Render-pipeline (Sharp/Puppeteer) som genererer signert tilbuds-PDF med tenant-branding, lagrer i object storage, sender via e-post med aksept-link.
4. **Forfalls-pipeline** — Scheduler-jobb som purrer ubetalte fakturaer på 3/7/14 dager via e-post/SMS, og produserer inkasso-eksport (CSV/Lindorff-format) etter 30 dager.
5. **Oppdater modul-katalogen** — Status "Levert".

## Relevant files
- `shared/schema/b2b.ts`
- `server/routes/storefront-b2b.ts`
- `server/services/pricing/`
- `docs/utvidelser/D-b2b.md`
- `docs/architecture/b2b-credit.md`
- `client/src/pages/admin/_shell/matrixcore/backendModulesCatalog.ts`
