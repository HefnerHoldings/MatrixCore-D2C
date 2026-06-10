# Tilbud — Public side + e-postutsending (Spor B)

## What & Why
Hele kunde-flyten er broken: lenken `/tilbud/:token` har ingen frontend-route (404), og "Send"-knappen i admin sender ingen e-post. Kunden får ingen informasjon i dag. Denne lukker hele e2e-flyten fra "send tilbud" til "kunde aksepterer".

## Done looks like
- Kunde som åpner `/tilbud/{token}` ser et lesbart tilbud (kunde-info, linjer, totalbeløp, betalings-knapp/lenke, evt. utløpsdato)
- "Aksepter"-knappen kaller eksisterende `POST /api/sales/offers/by-token/:token/accept` og viser kvittering
- Utløpte/kansellerte tilbud viser tydelig melding (ikke 410-rå)
- "Send"-knappen i admin trigger en faktisk e-post til `customerEmail` via Resend, med public-lenken og kort sammendrag
- E-postsending feiler ikke `/send`-endepunktet (logges, status settes uansett til `sent`)

## Out of scope
- Faktisk integrasjon med Stripe/Vipps/Klarna betalingslenker (`paymentLinkUrl` brukes hvis allerede satt)
- SMS-utsending (egen runde)
- Public-siden bygges som enkel React-side i samme app — ikke i decoupled storefront
- Audit-logging av send-handling (Spor C)

## Steps
1. **Public-side `PublicOffer.tsx`** — Lag enkel side under `client/src/pages/` som henter `/api/sales/offers/by-token/:token`, viser kunde, linjer (qty/pris/MVA), subtotal/MVA/total, utløpsdato, og "Aksepter"/"Betal"-knapper. Håndter 404, 410 (utløpt), og `accepted`-tilstand (vis "allerede akseptert").
2. **Wouter-route** — Registrer `/tilbud/:token` i `client/src/App.tsx` (utenfor admin-shell — kunden er ikke innlogget). Sørg for at den ikke fanges av storefront-routes.
3. **E-postmal `offer-sent`** — Legg til ny mal i `server/email-templates-defaults.ts` med variabler `{customerName, totalKr, expiresAt, publicUrl, notes}`. Hold den i samme stil som eksisterende ordre-bekreftelses-mal.
4. **`sendOfferEmail(offerId)`-tjeneste** — Lag `server/services/sales/offer-notifications.ts` som bygger public-URL via `buildOfferPublicUrl`, kaller `getResendClient()` med malen, og logger feil uten å kaste.
5. **Hook inn i `/send`-endepunktet** — Kall `sendOfferEmail` etter at status er satt til `sent`. Hvis kunden mangler e-post: returner status `sent` men feedback-felt `{warning: "no_email"}` så frontend kan vise det.
6. **Smoke** — Opprett tilbud, trykk Send, sjekk at en e-post går (eller at warning vises hvis ingen e-post), klikk lenken og verifiser at PublicOffer-siden lastes.

## Relevant files
- `client/src/App.tsx`
- `server/routes/sales-engine.ts:256-264,344-379,381-450`
- `server/services/sales/offers.ts:107-112`
- `server/email-templates-defaults.ts`
- `server/email.ts`
- `shared/schema/sales-engine.ts:109-161`
