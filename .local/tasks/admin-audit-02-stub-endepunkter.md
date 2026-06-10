# Erstatt stub-endepunkter med ekte data

## What & Why
Auditen fant ti backend-endepunkter som returnerer hardkodet eller tom
respons og dermed lyver til frontend om at "alt er greit". To av dem er
spesielt kritiske: `/api/admin/badge-counts` og `/api/admin/action-items`
svelger alle feil og returnerer null/tom, slik at sidebar viser "0 ordrer
til behandling" selv når DB er nede. Dette skjuler reelle problemer og
gjør operativ overvåking ubrukelig.

## Done looks like
- Sidebar-badges viser ekte tall fra DB, og hvis DB-kallet feiler vises
  visuell feil-indikator (ikke "0")
- `/api/admin/action-items` returnerer faktisk pending review-artikler
  og fraud-held ordrer fra databasen
- `/api/marketing/matrix` returnerer faktisk eksperiment-matrise når
  eksperiment-id er gyldig, og 400 ellers (ikke alltid tom)
- `/api/admin/users/content-template` slår opp mot `users` og
  `seo_storage` istedenfor å returnere `null`
- `/api/media/redirect-check` sjekker faktisk redirects-tabellen
- `/api/reviews/supplement` henter pris fra `payment_providers` eller
  konfig-tabell (ikke hardkodet 399)
- Admin-tracking aktiveres slik at admin-trafikk faktisk telles
  (med eget `is_admin`-flagg slik at det kan filtreres ut i rapporter)
- `POST /api/marketing/sync`, `POST /api/seo/analyze`,
  `POST /api/ai/creative/feedback` returnerer 501/202 med ærlig status
  hvis worker eller leverandør-implementasjon mangler — ikke `success:true`

## Out of scope
- Bygge nye providers/workers (kun ærlig statusrapportering når de mangler)
- Refaktor av hele intelligence-modulen (kun fjerne error-swallowing)

## Steps
1. **Stopp error-swallowing i intelligence** — Bytt try/catch som
   returnerer hardkodet zero-respons med skikkelig `res.status(500)` +
   strukturert feilmelding. Frontend kan vise rødt punktum i sidebar.
2. **Implementer manglende DB-oppslag** — `/api/marketing/matrix`,
   `/api/admin/users/content-template`, `/api/media/redirect-check`,
   `/api/reviews/supplement` skal alle gjøre faktiske queries.
3. **Slipp admin-tracking gjennom** — Fjern early-return i
   `POST /api/track` for admin-sesjoner. Lagre `is_admin: true` på
   sporingsraden så analytics-rapporter kan filtrere bort.
4. **Ærlig status på fire-and-forget-endepunkter** — `/api/marketing/sync`,
   `/api/seo/analyze`, `/api/ai/creative/feedback` skal sjekke at
   worker/queue er konfigurert. Returnér 202 med job-id hvis queued,
   501 hvis ikke implementert. Aldri `{success:true}` hvis ingenting
   ble gjort.
5. **Verifisering** — Skriv en kort smoke-test som treffer alle ti
   endepunktene med både gyldige og ugyldige parametre og bekrefter
   at responsen reflekterer faktisk DB-tilstand.

## Relevant files
- `server/routes/intelligence.ts:509`
- `server/routes/marketing-center.ts`
- `server/routes/admin-users.ts`
- `server/routes/media-seo.ts`
- `server/routes/reviews.ts:102`
- `server/routes/tracking.ts`
- `server/routes/marketing-platform.ts`
- `server/routes/seo-tools.ts`
- `server/routes/creative-intelligence.ts`
- `server/routes/partner.ts`
- `server/routes/ads-partner-reports.ts`
