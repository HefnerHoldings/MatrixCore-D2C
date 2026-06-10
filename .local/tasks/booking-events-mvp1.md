# Booking & events MVP-1 (Kategori E)

## What & Why
Åpner MatrixCORE for klinikker, frisører, restauranter, kursarrangører og event-bedrifter — en av "alle vertikaler"-løftene fra strategi-beslutningen. MVP-1 dekker tids-booking + event-billett-salg som to separate produkt-typer i samme katalog.

## Done looks like
- Admin kan opprette ressurser (rom, ansatt, utstyr) med åpningstider, blackout-perioder og kapasitet.
- Tjeneste-produkt har varighet + kobling til ressurs-pool. Event-produkt har dato/tid + antall billetter.
- Kunde booker tid på storefront: velger tjeneste → tid → ressurs → betaler via PSP.
- Kunde kjøper event-billett: velger event → antall → betaler. Får QR-kode på e-post + i `/min-side`.
- Reminder-flow: e-post 24t før + SMS 1t før (per-tenant on/off).
- No-show: hvis booking ikke aktivert innen 30 min etter tid → markeres som no-show, deposit beholdes.
- Booking + event-ordre vises i samme ordre-listen som varer, med type-tag.

## Out of scope
- Resepsjons-skjerm med live-kø.
- Drop-in vs. timeplan-kurs som separat produkt-type (kun "event").
- Recurring booking (samme tid hver uke) — manuell for nå.
- Sesongkort / abonnements-medlemskap (overlap med Kategori F).

## Steps
1. **Datamodell** — `resources`, `resource_schedules`, `resource_blackouts`, `bookings`, `events`, `event_tickets` i `shared/schema/booking.ts`.
2. **Produkt-type-utvidelse** — `products.product_type` får verdiene `service` og `event` (ved siden av `physical`/`digital`). Bookings/events refererer til product.
3. **Tilgjengelighets-motor** — Server-funksjon som regner ut ledige slots gitt ressurs + dato + varighet, respekterer åpningstider + blackout + eksisterende bookings.
4. **Storefront API** — `GET /products/:id/availability?date=...`, `POST /bookings`, `POST /events/:id/tickets`. Bygger på eksisterende checkout-pipeline.
5. **Admin booking-kalender** — Ny side under "Nettbutikk" med ressurs-velger, ukentlig kalender-visning, drag-drop omplanlegging.
6. **QR-billetter** — PDF + e-post-mal med QR-kode (kobler til `event_tickets.id`). Scan-endepunkt for inngangskontroll.
7. **Reminder-flow** — Scheduler-job som sender e-post + SMS via eksisterende kanaler basert på booking-tid.
8. **Multi-tenant** — Alle tabeller har `tenant_id` + `front_id`. Ressurser scoped til front. Tester for cross-front-isolasjon.

## Relevant files
- `shared/schema/products.ts`
- `server/services/scheduler/`
- `server/services/email/`
- `server/services/sms/`
- `client/src/pages/admin/_shell/`
- `artifacts/storefront-template/`
