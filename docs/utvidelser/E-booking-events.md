# E. Booking, events, tjeneste-salg

## Mål + verdi
Åpner tjeneste-virksomheter som klinikker, frisører, restauranter, kursarrangører, treningsstudioer, eventbyråer. Disse kjøper i dag spesialiserte verktøy (Fresha, Resy, Eventbrite) — vi kan dekke det som en modul i samme plattform som deres web og marketing.

## Funksjoner

### E1. Kalender-ressurser
- Definerbare ressurs-typer: `room`, `staff`, `equipment`.
- Hver ressurs har åpningstider, kapasitet, blackouts.
- Tjeneste-til-ressurs-mapping: "klipp" krever "stol + stylist" i 45 min.
- Multi-ressurs (en tjeneste opptar flere ressurser samtidig).

### E2. Tilgjengelighetsmotor
- Beregn ledige slot ut fra: åpningstider, eksisterende bookinger, ferier, manuelle blokkeringer, buffer mellom timer.
- Cache pr (tenant, dag, ressurs) — invalidert ved endring.
- Tidssoner pr lokasjon (viktig for kjede-virksomheter).

### E3. Booking-flyt
- Frontend-flow: velg tjeneste → velg dato → velg slot → kontaktinfo → betal/bekreft.
- Multi-step kalender-widget for storefronts.
- Walk-in vs forhåndsbestilling.
- Betalings-modi: full forhåndsbetaling, deposit, betaling på stedet.

### E4. Reminder-flow
- E-post + SMS før timen (24t, 2t).
- Confirm/Cancel-lenker (1-klikks).
- Auto-avbestill hvis ikke bekreftet 1 time før.

### E5. No-show-håndtering
- Track no-show pr kunde (statistikk).
- Deposit-policy (kreve forskudd hvis tidligere no-show).
- Auto-debiter no-show-gebyr (krever lagret kort fra Stripe).
- Black-list for gjentatte forseelser (manuelt + auto-forslag).

### E6. Event-billetter
- Eventer med faste tider + maks-kapasitet.
- Billett-typer (standard, VIP, tidlig-fugl).
- Sesongspass (gjelder for X eventer i Y periode).
- Abonnements-medlemskap (alle eventer i en kategori).
- QR-kode-billett + scan-app for inngangskontroll.

## Verktøy + tredjeparts-tjenester
- **`luxon` eller `date-fns-tz`** for tidssoner
- **`rrule.js`** for gjentakende tilgjengelighet
- **`qrcode`** for billett-QR
- **`ical-generator`** for "legg til i kalender"
- **Resend** (har) for e-post-bekreftelser
- **Twilio** (har) for SMS-reminders
- **Stripe** for forhåndsbetaling og no-show-debit (off-session)
- Valgfritt: integrasjon mot **Google Calendar / Outlook** for ansatte

## Backend vi setter opp selv
- `server/services/booking/` — kjerne:
  - `resources.ts` — ressurs-definisjoner
  - `availability.ts` — slot-beregning + cache
  - `bookings.ts` — opprett, endre, kansellere
  - `reminders.ts` — scheduler + sender
  - `no-show.ts` — deteksjon + auto-debit
- `server/services/events/` — kjerne:
  - `events.ts` — event + billett-typer
  - `tickets.ts` — utstedelse + scan
- `server/scheduler/booking-jobs.ts`:
  - Daglig: send 24-timers reminders
  - Hver time: send 2-timers reminders
  - Hvert 15. min: avbestill ubekreftede

## Datamodell-skisse

```ts
// shared/schema/booking.ts
resources (id, tenant_id, type, name, capacity, settings_jsonb)
resource_schedules (resource_id, day_of_week, opens_at, closes_at)  -- ukentlig oppsett
resource_overrides (id, resource_id, date, opens_at, closes_at, blocked_reason)
services (id, tenant_id, name, duration_minutes, buffer_before_minutes, buffer_after_minutes, price_ore, deposit_ore)
service_resource_requirements (service_id, resource_type, quantity)

bookings (id, tenant_id, customer_id, service_id, scheduled_for, end_at, status, deposit_paid_ore, total_paid_ore, no_show_at)
booking_resource_allocations (booking_id, resource_id, allocated_from, allocated_to)
booking_reminders_sent (booking_id, reminder_type, channel, sent_at)

// shared/schema/events.ts
events (id, tenant_id, name, starts_at, ends_at, venue_id, capacity, status)
ticket_types (id, event_id, name, price_ore, max_quantity, sold_quantity)
tickets (id, ticket_type_id, customer_id, qr_code, status, scanned_at, scanned_by_user_id)
season_passes (id, tenant_id, customer_id, name, valid_from, valid_to, included_event_filter_jsonb)
```

## Public API-endepunkter
- `GET /api/v1/services` — list tjenester
- `GET /api/v1/services/:id/availability?from=...&to=...` — ledige slots
- `POST /api/v1/bookings` — opprett booking
- `POST /api/v1/bookings/:id/cancel`
- `POST /api/v1/bookings/:id/confirm`
- `GET /api/v1/events`
- `POST /api/v1/events/:id/tickets` — kjøp billett
- `POST /api/v1/tickets/:id/scan` — scan ved inngang

## UI-overflater i admin
- **Kalender** (under `/admin/booking/kalender`):
  - Dag/uke/måned-visning pr ressurs
  - Drag-drop for å flytte bookinger
  - Manual-walk-in-opprettelse
- **Tjenester** (under `/admin/booking/tjenester`):
  - CRUD + ressurs-krav + buffer-tider
- **Events** (under `/admin/events`):
  - Eventer, billett-typer, salg-statistikk
  - Skann-app (mobil-vennlig PWA)
- **No-show-overvåking** (under `/admin/booking/no-show`):
  - Liste, statistikk, auto-policy

## Avhengigheter
- **A. BaaS** — booking-flyt går via API.
- Stripe-integrasjon (har) for off-session no-show-debit.
- E-post + SMS-system (har).

## Milepæler

| Steg | Innhold | Estimat |
|---|---|---|
| **MVP-1** | Ressurser + tjenester + tilgjengelighetsmotor (uten betaling) | 2.5 uker |
| **MVP-2** | Booking-flyt med Stripe-forhåndsbetaling | 1.5 uker |
| **V1** | Reminder-flow (e-post + SMS) + bekreft/avbestill | 1 uke |
| **V1.1** | No-show-tracking + auto-debit | 1.5 uker |
| **V2** | Event + billett + QR-scan | 2 uker |
| **V2.1** | Sesongspass + abonnements-medlemskap | 1.5 uker |
| **V3** | Google/Outlook-kalender-sync for ansatte | 1.5 uker |

## Risiko + åpne valg
1. **Tidssone-komplikasjoner** — multi-lokasjon kjede med forskjellige soner. Lagre alt UTC, vis i lokal sone.
2. **Avbestillings-policy-fleksibilitet** — pr tjeneste, pr lokasjon, eller global? Pr tjeneste anbefales.
3. **Billett-bedrageri** — QR kan deles. Bygge en-gangs-scan eller tillate flere scans?
4. **Integrasjon mot eksterne kalendere** — bygge selv (kompleks OAuth-dans) eller bruke Cronofy/Nylas?
5. **Walk-in-flyt** — egen ansatt-app eller bare admin-UI på tablet?
