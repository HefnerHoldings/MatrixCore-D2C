# RR-2 Auto-godkjennelses-motor og abo-regel

## What & Why
Bygge motoren som umiddelbart vurderer hver innsendt retur fra RR-1 og avgjør auto-approve / manual_review / auto_reject basert på hard- og soft-gates. I dag må alt godkjennes manuelt — køen vil eksplodere når storefront-skjemaet kommer live. Motoren må også håndheve den abo-spesifikke regelen om at angrerett bare gjelder første leveranse.

## Done looks like
- Ny tjeneste `server/services/return-auto-decision.ts` evaluerer hver `withdrawal_request` rett etter innsending og returnerer `{ decision, reasons[] }` som lagres i `auto_decision_reason`.
- Hard-gates som må passere for auto-approve: ordre eksisterer + tilhører kunde, tracking = `delivered`, levert + 14 dg ≥ nå, type = `angrerett`, beløp ≤ konfigurert grense, < N returer siste 90 dg, ingen pågående reklamasjon på samme ordre.
- For abo-ordrer: blokkeres med mindre `subscriptions.firstDeliveryOrderId === order.id`. Andre/tredje leveranse rutes til kundeservice.
- Soft-gates flagges (stor ordre, > 3 returer historisk, tracking-status mangler) men blokkerer ikke.
- Manglende tracking-status snoozer requesten; ny scheduler-job retry-er hver 6 t (maks 4 retries før manuell rute).
- Type B/C/D (reklamasjon/bytt/annet) går alltid til manual review og oppretter automatisk en `support_thread` med all kontekst (forberedt for RR-5).
- Ny status `received_inspecting` legges inn mellom `received` og `refunded` i status-flyten — brukes av RR-3.
- Alle terskler (beløp, fraud-grense, snooze-intervall) leses fra `system_settings.return_policy` (definert i RR-1) — admin kan justere uten redeploy.
- Audit-log per beslutning (kunde, regel som trigget, verdi).

## Out of scope
- Selve inspeksjons-skjermen og kreditering-gate (RR-3).
- E-post-mal-valg etter approve (RR-4).
- Bytte-ordre-opprettelse (RR-5).

## Steps
1. **Subscriptions-utvidelse** — Ny denormalisert kolonne `subscriptions.firstDeliveryOrderId` (FK) + `firstDeliveryDeliveredAt`. Backfill-script som setter feltene fra eksisterende `orders` + `shipments`. Sett feltet automatisk når første shipment går til `delivered`.
2. **Decision-motor** — Implementer `return-auto-decision.ts` med hard-gates og soft-gates som rene funksjoner (testbare). Trigges fra submit-endepunktet (RR-1) og fra snooze-jobben.
3. **Tracking-gate + snooze-job** — Slå opp tracking-status via eksisterende `tracking-dispatcher`. Hvis ikke `delivered` ennå, sett `decision='snoozed'`, lagre retry-teller. Scheduler-job under `server/scheduler/` som plukker snoozede hver 6 t.
4. **Abo-rute** — Når retur av første leveranse auto-godkjennes, marker `subscription` med flagg `pending_first_delivery_withdrawal` (selve cancel-trigger settes i RR-4). For andre/tredje leveranse: rute til manual review med eksplisitt grunn.
5. **Manual-review → support-thread** — For type B/C/D og soft-flagg: opprett `support_thread` automatisk med kontekst (ordre, kunde, grunn, foto). Forbered hook for AI-utkast (selve AI-svaret kommer i RR-5).
6. **Admin-UI** — Vis decision + reasons i `Returbehandling.tsx`-drawer. Filter for "auto-godkjent / manuell / auto-avvist / snoozet". Knapp for å overstyre auto-beslutning.
7. **Tester** — Enhetstester for hver gate, integrasjonstester for hele submit→decision-flyten, abo-regel-test (første vs. andre leveranse), snooze-retry-test.

## Relevant files
- `server/routes/withdrawals-admin.ts`
- `server/routes/storefront-v1.ts`
- `server/services/tracking-dispatcher.ts`
- `server/services/tracking`
- `server/scheduler`
- `shared/schema/billing.ts`
- `shared/schema/orders.ts`
- `shared/schema/checkout.ts`
- `client/src/pages/admin/_shell/Returbehandling.tsx`
- `server/storage/subscriptions.ts`
