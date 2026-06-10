# Modul G — Søk + anbefalinger fullføres

## What & Why
Søk MVP-1 (#2444) leverte Typesense, did-you-mean, click-tracking og master-sync. Gjenstående er synonym-ordbøker pr. språk + bransje med UI-editor, recommendation engine ("kjøpt sammen", "personlig"), A/B-rammeverk for relevans-tuning og merchandising-regler (boost/bury). Recommendation engine er siste manglende Tier 2-bit med høy konverterings-effekt.

## Done looks like
- Tenant-admin kan redigere synonym-ordbøker pr. språk og bransje i UI, og endringer reflekteres i søke-relevans innen minutter.
- Produktsider og handlekurv viser "Ofte kjøpt sammen" og "Personlig for deg" basert på ordre-historikk og kundens RFM-segment.
- Admin kan A/B-teste ulike relevans-vekter på søk og se konvertering pr. variant.
- Merchandising-regler (boost et produkt på query X, bury produkt Y i kategori Z) kan settes i UI.
- Modul-kortet viser "Levert" for G.

## Out of scope
- Bytte ut Typesense.
- Visuell søk (bilde-til-bilde) — egen utvidelse.

## Steps
1. **Synonym-ordbøker UI** — Editor for synonymer pr. språk + bransje (ny tabell), push til Typesense ved endring, versjonering for rollback.
2. **Recommendation engine** — Co-occurrence-modell ("kjøpt sammen") fra `orderItems`, og personlig modell basert på RFM + tidligere kjøp. Eksponeres via storefront-API + ferdig komponent.
3. **A/B-rammeverk for relevans** — Scheduler tester ulike Typesense-relevans-vekter pr. visitor-bucket, måler konvertering, anbefaler vinner.
4. **Merchandising-regler** — UI for boost/bury-regler pr. query/kategori, applisert i Typesense via custom-ranking-felt.
5. **Oppdater modul-katalogen** — Status "Levert".

## Relevant files
- `server/services/search/`
- `shared/schema/` (search-events, ny synonyms-tabell)
- `docs/utvidelser/G-sok-anbefalinger.md`
- `docs/architecture/15-storefront-search.md`
- `client/src/pages/admin/_shell/matrixcore/backendModulesCatalog.ts`
