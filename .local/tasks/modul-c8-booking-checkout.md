# Booking full checkout-flyt + bransje-templates (E)

## What & Why
Booking-fundamentet (kalender, reservering) finnes, men hele sluttbruker-flyten gjennom checkout, betaling, bekreftelser, og bransje-spesifikke templates (restaurant, salong, klinikk) er ikke ferdig.

## Done looks like
- Storefront-bestillings-widget: velg tjeneste/bord/time, velg tid, fyll inn detaljer, betal eller hold
- Bekreftelse via e-post + SMS + valgfri kalender-invitt (.ics)
- Avbestilling/endring via signert lenke, opp til X timer før
- No-show-policy: forhåndstrekk eller belastning ved utelatelse
- Ressurs-kalender for admin (bord, ansatte, rom) med drag-resize
- Bransje-templates: restaurant (bord + meny + tilberedningstid), salong (ansatt + tjeneste + varighet), klinikk (lege + behandling + journal-kobling)
- Integrert med eksisterende membership for medlems-priser

## Out of scope
- Full PMS (hotell-management) — egen oppgave
- Native restaurant-POS (vi har POS-PWA som kan utvides)

## Steps
1. **Booking-flow i storefront-v1** — Endepunkter for availability, hold, confirm, reschedule, cancel. Idempotente.
2. **Storefront-widget** — Bestillings-widget bygd i template, også som modul i drop-in-bundle (A4).
3. **Bekreftelser** — Hekt på eksisterende e-post/SMS-tjeneste + .ics-generator, lenker for endring/avbestilling.
4. **Ressurs-kalender-UI** — Admin-side med dag/uke/måned-visning, drag-resize, konflikt-deteksjon.
5. **Restaurant-template** — Bord-layout-editor, meny-kobling, tilberedningstid, kjøkken-skjerm-integrasjon (egen task tidligere).
6. **Salong-/klinikk-template** — Ansatt-kalender, tjeneste-katalog, journal-felt for klinikk.
7. **No-show-policy** — Konfig pr. tjeneste, automatisk trekk via Stripe-card-hold der støttet.

## Relevant files
- `server/services/booking/`
- `artifacts/storefront-template/`
- `client/src/pages/admin/_shell/`
- `shared/schema/`
