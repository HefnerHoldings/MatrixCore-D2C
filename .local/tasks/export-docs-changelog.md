# Utvidet eksport, brukerdokumentasjon og changelog

## What & Why
Tre relaterte mangler: (1) Eksport er begrenset til CSV for ordrer — PDF-rapporter og andre formater mangler. (2) Det finnes ingen brukerdokumentasjon, hjelpeartikler eller tooltips. (3) Brukere vet ikke hva som er nytt — ingen changelog eller release notes.

## Done looks like
- **PDF-rapporter:**
  - "Eksporter PDF"-knapp på dashboard, ordrelisten, og kampanjeoversikten
  - PDF inneholder header med logo, tittel, dato, KPI-oppsummering, og relevante tabeller
  - Genereres server-side med ren formatering
- **Brukerdokumentasjon (tooltips):**
  - Info-ikon (ⓘ) ved siden av hver seksjonsoverskrift i admin
  - Hover/klikk viser en kort forklaring av hva seksjonen gjør og hvordan den brukes
  - Tooltip-innhold lagres i en sentral fil (ikke hardkodet i hver komponent)
  - Første gangs besøk viser en kort velkomstmelding med oversikt over hovedfunksjonene
- **Changelog:**
  - "Hva er nytt"-knapp i admin-header (med badge for nye endringer)
  - Klikk åpner en modal med changelog-poster: dato, tittel, kort beskrivelse
  - Changelog-data lagres i en JSON-fil som oppdateres manuelt ved nye endringer
  - Siste leste changelog-versjon lagres i localStorage

## Out of scope
- Interaktive tutorials/walkthrough
- Video-dokumentasjon
- Automatisk changelog-generering fra git
- Flerspråklig dokumentasjon (kun norsk)

## Tasks
1. **PDF-rapport-generator** — Installer `pdfkit` eller tilsvarende. Opprett `GET /api/admin/export/report-pdf?type=dashboard|orders|campaigns&period=7|30|90`. Generer PDF med header, KPI-sammendrag, og tabelldata. Legg til "Eksporter PDF"-knapp i dashboard, ordreliste, og kampanjeseksjon.
2. **Tooltip-system** — Lag en sentral `admin-tooltips.ts` fil med alle hjelpetekster, organisert per seksjon. Opprett en `HelpTooltip` komponent som viser ⓘ-ikon med popover. Legg til ved alle seksjonsoverskrifter i admin.
3. **Velkomstmelding** — Ved første besøk (sjekk localStorage) vis en kort modal med oversikt: "Velkommen til MatrixCORE — her er en rask oversikt over hovedfunksjonene".
4. **Changelog-system** — Opprett `changelog.json` med poster (dato, tittel, beskrivelse). Lag "Hva er nytt"-knapp i admin-header med badge. Modal viser poster sortert etter dato. Lagre siste leste versjon i localStorage.

## Relevant files
- `client/src/pages/admin/index.tsx:470-500`
- `client/src/components/admin/DashboardTab.tsx`
- `client/src/components/admin/OrdersTab.tsx`
- `server/routes/analytics.ts`
