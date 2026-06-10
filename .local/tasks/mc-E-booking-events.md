# Booking + events

## What & Why
Åpner tjeneste-virksomheter (klinikker, frisører, restauranter, kursarrangører) og event-arrangører som ny kundekategori for plattformen. Inkluderer kalender-ressurser, tilgjengelighetsmotor, booking-flyt, reminders, no-show-håndtering og event-billetter med QR.

## Done looks like
- Admin kan definere ressurser (rom, ansatt, utstyr) med åpningstider, kapasitet og blackouts
- Tjenester defineres med varighet, buffer og ressurs-krav
- Kunder kan booke time fra storefront: velg tjeneste → ledig tid → kontakt → betal/bekreft
- Reminder-flow sender 24t + 2t e-post/SMS med 1-klikks confirm/cancel
- No-show trackes pr kunde med deposit-policy og auto-debit via Stripe off-session
- Eventer med billett-typer (standard/VIP/tidlig-fugl), QR-billett, scan-app for inngangskontroll
- Sesongspass og abonnements-medlemskap støttes

## Out of scope
- Google/Outlook-kalender-sync for ansatte (V3)
- Walk-in-app for ansatte (V2-utvidelse)

## Steps
1. **Schema + ressurser** — Opprett `resources`, `resource_schedules`, `resource_overrides`, `services`, `service_resource_requirements`. Admin-UI for ressurs- og tjeneste-CRUD.
2. **Tilgjengelighetsmotor** — Slot-beregning ut fra åpningstider, eksisterende bookinger, blackouts og buffer. Cache pr (dag, ressurs) med invalidering ved endring. Tidssone-håndtering.
3. **Booking-flyt** — Storefront-kalender-widget + booking-flow (tjeneste → dato → slot → kontakt → betal). Stripe-forhåndsbetaling og deposit-modi.
4. **Reminders + bekreft/avbestill** — Cron sender 24t (e-post + SMS) og 2t reminders. 1-klikks confirm/cancel-lenker. Auto-avbestill ubekreftede 1 time før.
5. **No-show + auto-debit** — Track no-show pr kunde. Deposit-policy ved historikk. Auto-debit via lagret Stripe PaymentMethod. Black-list-forslag.
6. **Events + billetter + QR-scan** — `events`, `ticket_types`, `tickets`, `season_passes`. Billett-kjøp via storefront. QR-generering. Mobil-vennlig PWA-skann-app for inngang.

## Relevant files
- `docs/utvidelser/E-booking-events.md`
- `shared/schema/`
- `server/services/`
- `server/scheduler/`
- `client/src/pages/admin/`
