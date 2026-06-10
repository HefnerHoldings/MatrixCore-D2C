# Returportal, GDPR-portal og CMP

## What & Why
Kunden har i dag bare en informasjonsside om angrerett (`/angrerett-retur`) og må kontakte support for å starte en faktisk retur. Vi har heller ingen front-flyt for "last ned mine data" eller "slett konto" — som er lovkrav under GDPR. Cookie-banneret er hardkodet uten en redaktør i admin. Denne bolken bygger selvbetjent retur, GDPR-portal og en CMP-redaktør slik at både kunde og admin slipper manuelle epost-runder, og slik at vi etterlever personvernlovgivningen i alle fronter.

## Done looks like
- Kunden kan på `/min-side → Returer` velge en levert ordre, krysse av varelinjer, oppgi grunn, og få fraktlapp på epost
- Returer-status oppdateres automatisk når PostNord/Bring melder mottak, og refusjon foreslås i admin
- Kunden kan på `/min-side → Mine data` laste ned alt vi har om dem som JSON, eller be om sletting med 30 dagers verifisering
- Ny admin-kø Nettbutikk → Returer viser åpne saker med foreslåtte refusjonsbeløp
- Ny admin-kø MatrixCore → GDPR-saker viser DSAR-forespørsler med 30-dagers SLA-nedtelling
- Ny admin-side Innhold → Cookie-banner lar redaktør definere kategorier, scripts og banner-tekst per front
- Cookie-samtykke lagres per kunde med historikk og kan eksporteres på forespørsel

## Out of scope
- Refusjon av frakt-kostnader utenfor norsk angrerett-lov (manuell vurdering fortsatt)
- Geo-spesifikk samtykke-logikk utover EU/EØS (kommer senere ved internasjonal lansering)
- Automatisk sletting av PII fra eksterne systemer (Tripletex, Resend) — første versjon merker bare som slettet

## Steps
1. **Datamodell** — Tabeller `return_requests` (ordreId, linjer, status, refusjonsforslag, fraktlapp-id), `dsar_requests` (kundeId, type, status, frist), `consent_log` (kundeId, kategori, samtykke, tidspunkt, kilde). Bygg på eksisterende `withdrawal_requests`-felt der mulig.
2. **Front: returportal** — Ny side `/min-side/retur` med ordrevalg, linjevalg, grunn, opplasting av bilde, og automatisk frakt-label-bestilling via Bring/PostNord-API.
3. **Front: GDPR-portal** — Ny side `/min-side/mine-data` med "Last ned mine data" (JSON-eksport av alle relaterte tabeller) og "Slett konto" (med 30-dagers angre-vindu og endelig anonymisering).
4. **Admin: Returer-kø** — Ny side under Nettbutikk med liste, detalj-drawer, status-overgang, integrasjon mot eksisterende refusjons-flyt.
5. **Admin: GDPR-saker** — Ny side under MatrixCore med kø, SLA-nedtelling, manuell godkjenning, og audit-logg av hva som ble sendt/slettet.
6. **CMP-redaktør** — Ny side Innhold → Cookie-banner med kategorier (nødvendig/funksjonell/analyse/marked), script-tagger per kategori, banner-tekst per front, og samtykke-historikk per kunde.

## Relevant files
- `client/src/pages/angrerett-retur.tsx`
- `client/src/pages/integritetspolicy.tsx`
- `client/src/pages/min-side/MinSideApp.tsx`
- `client/src/pages/portal`
- `shared/schema/orders.ts`
- `shared/schema/system.ts`
- `shared/schema/billing.ts`
- `server/routes/customer-portal.ts`
- `server/routes/orders.ts`
- `client/src/pages/admin/_routes.ts`
