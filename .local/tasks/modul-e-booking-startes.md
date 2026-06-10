# Modul E — Booking, events, tjenester (ny modul)

## What & Why
Kategori E er ikke startet og er eneste store gap som blokkerer "alle vertikaler"-løftet. Åpner klinikker, frisører, restauranter, kursarrangører og gymtimer som SaaS-kunder. Bygger på multi-tenant-fundamentet og gjenbruker checkout-pipeline + reminder-flow.

## Done looks like
- Tenant kan definere kalender-ressurser (rom, ansatt, utstyr) med åpningstider og kapasitet.
- Sluttkunde kan velge tjeneste → tid → ressurs → betale på storefront, og får automatisk bekreftelse + reminder (e-post/SMS).
- No-show-håndtering trekker deposit automatisk via eksisterende PSP-adaptere.
- Event-billetter kan selges som engangs-event, sesongspass eller abonnement.
- Modul-kortet viser "Levert" for E.

## Out of scope
- Restaurant-spesifikk meny-UI / bord-plan (egen utvidelse senere).
- Integrasjon mot eksterne kalender-systemer (Google/Outlook) — eget løft.

## Steps
1. **Kalender-ressurser** — Ny datamodell for ressurser (type, kapasitet, åpningstider, blackout-perioder) scopet pr. tenant + brand. Admin-UI for redigering.
2. **Tilgjengelighetsmotor** — Service som beregner ledige slots gitt ressurs-kapasitet, åpningstider og eksisterende bookinger. Eksponeres via storefront-API.
3. **Booking-flyt på storefront** — Ny komponent-pakke (tjeneste-velger, tid-velger, ressurs-velger, betal-steg) som plugges inn i storefront-template-en. Bruker eksisterende checkout-pipeline.
4. **Reminder-flow** — Scheduler-jobb sender e-post/SMS X timer før booking (konfigurerbart) via eksisterende Resend/Twilio.
5. **No-show-håndtering** — Admin kan markere no-show; system trekker deposit automatisk via PSP og noterer i kundens historikk.
6. **Event-billetter** — Egen produkt-type (engangs/sesong/abo) med billett-utstedelse (QR-kode), validering på dør og kapasitets-tracking.
7. **Oppdater modul-katalogen** — Status "Levert", legg til dokuPath under docs/utvidelser/E-booking-events.md.

## Relevant files
- `docs/utvidelsesmuligheter-backend.md:114-122`
- `shared/schema/` (nytt: booking, resources, events)
- `server/services/email/`, `server/services/sms/`
- `client/src/pages/admin/_shell/matrixcore/backendModulesCatalog.ts`
