# Affiliates og Live Shopping operativisering

## What & Why

Affiliates- og Live Shopping-sidene har UI-skjeletter på 500+ linjer, men mangler de operative funksjonene som gjør dem brukbare i produksjon: postback-validering og fraud-flagging for affiliates, og overlay-cue-publisering til faktisk video-spiller for live shopping. Vi lukker hullene slik at sidene gir reell verdi.

## Done looks like

- Affiliate-portalen kan registrere konverteringer via postback med validering (signatur eller delt nøkkel), og affiliates får sin commission-rad i en utbetalings-batch klar til godkjenning.
- Mistenkelige konverteringer (klikk uten visnings-fotavtrykk, samme IP som affiliate selv, høy konvertering-rate) flagges automatisk og venter på manuell gjennomgang før utbetaling.
- Live Shopping-overlays publisert i admin pushes til storefront i sanntid via WebSocket, slik at en cue (produkt-spotlight, rabattkode) faktisk dukker opp på riktig sekund i live-strømmen.
- Audit-logg på begge områder.

## Out of scope

- Bygge selve affiliate-rekrutteringen / public sign-up-flyten.
- Bygge live-stream-spiller (vi pusher kun cues; eksisterende HLS-spiller forutsettes).

## Steps

1. **Postback-endepunkt + validering** — endepunkt som tar konvertering fra affiliate, validerer signatur/nøkkel, idempotent på ekstern-id, lagrer commission-rad.
2. **Fraud-flagging for affiliates** — gjenbruk eksisterende fraud-score-mønster og flagg konverteringer som passer mistenkelige signaturer.
3. **Utbetalings-batch-UI** — vis ventende commissions per affiliate, godkjenn-knapp som oppretter utbetalings-batch og setter status.
4. **Live overlay-cue WebSocket-kanal** — admin POSTer en cue, server pusher til alle tilkoblede storefront-klienter på riktig live-event-id.

## Relevant files

- `client/src/pages/admin/_shell/Affiliates.tsx`
- `client/src/pages/admin/_shell/LiveShopping.tsx`
- `server/routes/partner.ts`
- `shared/schema/marketing.ts`
- `server/index.ts`
