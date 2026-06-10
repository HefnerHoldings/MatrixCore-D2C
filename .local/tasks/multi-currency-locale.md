# Multi-currency og multi-locale

## What & Why
I dag er hele plattformen hardkodet til NOK / `nb-NO`. Skjemaene har riktignok `currency`-felt, men ingen kurs-tabell, ingen omregning og ingen UI-velger. For å åpne for nordisk og europeisk salg trenger vi et **valuta- og språk-lag** som ikke endrer hvordan ordrer lagres (fortsatt minor units i ordre-valuta), men som lar fronten vise pris og UI på flere språk og valutaer.

## Done looks like
- Ikke-teknisk admin kan på en ny **"Valuta og språk"**-side per front velge støttede valutaer (NOK, SEK, DKK, EUR, USD), basis-valuta og hvordan kurs hentes (manuell eller dagskurs fra ECB/Norges Bank).
- Admin kan velge støttede språk per front (`nb-NO`, `nn-NO`, `sv-SE`, `da-DK`, `en-GB`) og laste opp eller redigere oversettelser for storefront-tekster.
- Storefront viser en valuta- og språkvelger i header; valg lagres i cookie og brukes til å formatere alle priser og UI-tekster.
- Pris vises konvertert i valgt valuta med liten "≈"-indikator når det ikke er front-basis-valuta; checkout viser **alltid** ordre-valuta (front-basis) som autoritativ pris ved bekreftelse.
- Eksisterende ordrer er uendret. Nye ordrer lagres med `display_currency` (det kunden så) og `order_currency` (det vi tar betalt i) for revisjon.
- Daglig kron-jobb henter ECB-kurser og oppdaterer `currency_rates`-tabell; admin kan overstyre manuelt med audit-logg.

## Out of scope
- Multi-valuta-betaling (kunden betaler alltid i front-basis-valuta i denne runden).
- Automatisk MVA-beregning per land (eksisterer delvis i `sales-engine`; ikke utvidet her).
- RTL-språk eller ikke-latinske alfabeter.

## Steps
1. **Schema:** `currency_rates` (base, quote, rate, fetchedAt, source), `front_locales` (frontId, supportedLocales[], defaultLocale, supportedCurrencies[], baseCurrency, rateMode), `i18n_strings` (frontId, locale, key, value).
2. **Kurs-tjeneste** med ECB-adapter og manuell-overstyring; cache på 6 timer; daglig scheduler-jobb.
3. **Pris-helper** server- og client-side som tar `{ amountMinor, currency, displayLocale, displayCurrency, rates }` og returnerer formatert streng + autoritativ pris.
4. **Admin-side** "Valuta og språk" med tab for støttede valutaer, basis-valuta, kurs-mode, og en oversetter-tab med diff mellom default-engelsk og lokal versjon.
5. **Storefront-velger** i header; lagrer valg i cookie `loc` og `cur`; oppdaterer alle pris-rendreringer via en React-context.
6. **Storefront-i18n-loader** som henter `/api/storefront/v1/i18n?locale=...` og fyller en in-memory map; fallback til norsk Bokmål.
7. **Checkout-bekreftelse** viser display-pris pluss "Du blir belastet X NOK" når display-valuta != front-basis.
8. **Lagre `display_currency` på ordre** og inkluder i ordrekvitteringen.
9. **Tester:** kurs-omregning rounding, locale-fallback, checkout-autoritativ pris-test, admin-CRUD-authz, daglig kurs-jobb idempotens, regresjon på eksisterende NOK-ordrer.

## Relevant files
- `shared/schema/orders.ts`
- `shared/schema/payments.ts`
- `shared/schema/sales-engine.ts`
- `shared/schema/fronts.ts`
- `shared/contracts/storefront-v1.ts`
- `artifacts/portal/src/lib/format.ts`
- `artifacts/storefront-template/src/components/blocks/_demoData.tsx`
- `server/services/checkout-pipeline.ts`
- `server/scheduler/index.ts`
- `client/src/pages/admin/_routes.ts`
