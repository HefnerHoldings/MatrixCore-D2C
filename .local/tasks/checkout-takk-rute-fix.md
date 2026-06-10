# Fix Takk-rute Etter PSP-Betaling

## What & Why
Etter Vipps/Klarna/Stripe-betaling redirecter checkout-facaden kunden til `/c/takk/${orderId}`, men den ruten finnes ikke i App.tsx. I stedet matcher den eksisterende `/c/:frontSlug/:orderDraftId`-ruten — så kunden får checkout-skjemaet på nytt med `frontSlug="takk"` og `orderDraftId=UUID`. Dette rammer hver eneste betalt facade-ordre og er en aktiv regresjon fra Task #247.

Den gamle `/takk`-siden leser ordreId fra query-string (`?orderId=…`), ikke fra route-parameter, så den fungerer heller ikke som auto-fallback.

## Done looks like
- Kunde som betaler via Vipps/Klarna/Stripe lander på en faktisk takkeside med ordrenummer, ikke i checkout-skjemaet på nytt.
- Kunde som velger faktura og blir lokalt redirectet etter submit lander samme sted.
- Takkesiden henter og viser ordrebekreftelse for riktig ordre (kundens navn, sum, betalingsmetode, sporings-/abo-info når relevant).
- Eksisterende `?orderId=…`-flyt fra den gamle `/takk`-siden fortsetter å fungere (bakoverkompatibel).

## Out of scope
- Redesign av takkesiden.
- Endringer i selve checkout-pipelinen eller PSP-adapterne.
- Ny e-post-bekreftelse (eksisterer allerede i webhook-flyten).

## Steps
1. **Legg til ruten i App.tsx** — Registrer `/c/takk/:orderId` slik at wouter ikke faller tilbake til `/c/:frontSlug/:orderDraftId`. Unngå wildcard-konflikt med facade-ruten ved å plassere `/c/takk/:orderId` før den generiske ruten.
2. **Gjør takk-siden parameter-aware** — Les `orderId` både fra route-param (ny flyt) og query-string (gammel `/takk?orderId=…` flyt). Når route-paramet er satt, hent ordrebekreftelse fra et eksisterende kunde-endepunkt (gjenbruk det som allerede brukes av `polling`-mekanismen i facaden) i stedet for kun å lese fra `localStorage`.
3. **Verifiser hele kjeden manuelt** — Bekreft at både invoice-flyten (lokal redirect) og PSP-flyten (PSP returnerer til `successUrl`) lander på samme funksjonelle takkeside og viser riktig ordre.

## Relevant files
- `client/src/App.tsx:188-310`
- `client/src/pages/customer-facade/CheckoutFacadePage.tsx:290-410`
- `client/src/pages/takk.tsx:115-170`
- `server/routes/checkout.ts`
- `server/routes/orders.ts:494-520`
