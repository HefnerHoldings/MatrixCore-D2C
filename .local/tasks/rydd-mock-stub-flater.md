# Rydd mock og stub-flater i admin

## What & Why
Analysen før lansering fant tre flater som fortsatt har hardkodet eller
demo-data. De er ikke kritiske blokkere, men de gir et uprofesjonelt
inntrykk og kan forvirre admin-brukere som tror tallene er ekte.

## Done looks like
- MCP-klienter-siden er enten gjemt bak en feature-flag (default OFF) i
  produksjon, eller eksplisitt merket "Eksperimentell" øverst med
  rød banner. Hardkodet klientliste fjernet — viser tom liste hvis
  ingen ekte data.
- RefusjonsWizard har ingen placeholder-linjer; den henter alltid
  ekte ordrelinjer eller viser "Velg ordre først".
- MatrixCorePanel sparkline-fallback er fjernet — når API returnerer
  tomt, vises et stille "Ingen data ennå"-merke i stedet for falske
  bevegelser.

## Out of scope
- Bygge ekte MCP-klient-administrasjon (egen oppgave hvis vi vil
  satse på agentic-handel).
- Endre datamodellen for refusjoner.

## Steps
1. **MCP-klienter** — Gjem bak `MCP_CLIENTS_UI_ENABLED` feature-flag og
   fjern hardkodet liste, eller flytt siden til "Eksperimentelt"-
   seksjon med tydelig advarsel.
2. **RefusjonsWizard** — Fjern placeholder-data-stien; bruk kun ekte
   ordrelinjer fra valgt ordre.
3. **MatrixCorePanel sparklines** — Erstatt fallback-array med "ingen
   data"-tilstand; sparkline rendres kun når ekte timeseries finnes.

## Relevant files
- `client/src/pages/admin/_shell/matrixcore/McpKlienter.tsx`
- `client/src/pages/admin/_shell/matrixcore/MatrixCorePanel.tsx`
- `client/src/pages/admin/_shell/nettbutikk/RefusjonsWizard.tsx`
