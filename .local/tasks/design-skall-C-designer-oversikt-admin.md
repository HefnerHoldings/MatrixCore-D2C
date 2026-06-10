# Designer-oversikt: admin-side som viser hva som mangler design per front

## Mål
Én ny admin-side som viser per front (butikk) hvor langt design-arbeidet har kommet, med direkte lenker til mockup-sandbox-preview for hver mangel.

## Innhold på siden
1. **Topp-kort:** total ferdig-andel på tvers av alle fronter (f.eks. "67 % designet").
2. **Front-liste:** én rad per front med:
   - Frontnavn + URL
   - Ferdig-andel (12/14 blokker designet)
   - Status-pill: "Klar for produksjon" (≥90 %), "Trenger arbeid" (50-89 %), "Tom-skinn" (<50 %)
   - Klikk → drawer med detaljer.
3. **Drawer per front:**
   - Sjekkliste: "Hero ✓", "Produkt-grid ✗ (placeholder)", osv.
   - Liste over landingssider bygget i `LandingsBygger` med samme sjekkliste per side.
   - Hver mangel har "Åpne i designer"-knapp som åpner riktig mockup-sandbox-URL i ny fane.

## Datakilde
Ny tabell `front_design_progress`:
- `id`, `frontId`, `surface` (`page:home` | `page:product` | `block:hero` osv.), `slotId`, `status` (`placeholder` | `configured`), `updatedBy`, `updatedAt`.

Oppdateres på to måter:
- **Ved publisering** av en konfigurert blokk via `LandingsBygger` eller `ConversionConfigEditor`: skriv `configured`.
- **Ved batch-skann** (et nytt cron-job `scanDesignProgress`): laster `hello-front` med `?design=1`, parser DOM-en for `data-design-slot`/`data-design-status`-attributter, og oppdaterer raden. Kjøres ved deploy + manuelt fra admin-knapp "Skann nå".

## Endepunkter
- `GET /api/admin/design-progress` → liste pr front
- `GET /api/admin/design-progress/:frontId` → detaljert sjekkliste
- `POST /api/admin/design-progress/scan` → trigger skann (admin only)

## Acceptance
- Admin-side `Designer-Oversikt.tsx` registrert i admin-rutene.
- Tabell + endepunkter implementert med per-front-tilgang (front-scoped admin ser kun sine fronter).
- Skann-jobb kjører uten feil mot `hello-front` og produserer rader.
- 8+ server-tester: tilgang, scan-idempotens, rapport-aggregering.
- Side rendrer korrekt med 0 fronter (tom-tilstand) og med ≥1 front.

## Out of scope
- Faktisk design-arbeid (Task A og B).
- Tema-/fargesystem.
- WYSIWYG-editor.

## Avhengigheter (myke)
- Task A og Task B trenger ikke være ferdige for at C kan bygges. Når A/B er tomme viser C "0/0 designet" med en hjelpetekst om at fronten ikke er skannet ennå. Det er bevisst at C kan kjøre i parallell.

## Filer som røres
- `client/src/pages/admin/_shell/DesignerOversikt.tsx` (NY)
- `client/src/pages/admin/_routes.ts` (registrer ny rute)
- `server/routes/design-progress-admin.ts` (NY)
- `server/services/design-progress-scanner.ts` (NY)
- `shared/schema/admin-modules.ts` (front_design_progress-tabell)
- `server/scheduler.ts` (cron-registrering)
