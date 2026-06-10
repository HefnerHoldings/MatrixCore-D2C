# BNPL — Klarna og Vipps Senere

## What & Why
Vi har Klarna-adapter med `enabledProducts: ["pay_now", "pay_later", "pay_over_time"]` og en Vipps-adapter, men UI-laget viser ikke pay_later/pay_over_time som tydelige valg, og policy-laget har ingen flagg som forteller "denne fronten har BNPL aktivert". Bransje-data: BNPL i checkout løfter konvertering 10–20 % på 500 kr+-ordrer. Vi vil eksponere Klarna pay_later og pay_over_time samt forberede Vipps Senere når Vipps åpner det offentlig.

## Done looks like
- Ikke-teknisk admin kan på en ny **"Delbetaling og senere"**-side per front aktivere/deaktivere: Klarna nå-betal, Klarna delbetaling 14 dager, Klarna delbetaling i avdrag, Vipps Senere (placeholder med "venter Vipps-godkjenning"-merke).
- Hver BNPL-metode har min/maks-ordre-grense (i øre), tillatte segmenter (alle / kun returnerende / kun authed) og evt. min ordrelinjer.
- Storefront-checkout viser BNPL-valg som likestilt med kort/Vipps når policy tillater det og ordresum er innenfor grense; viser estimert månedlig beløp for avdrags-valget.
- Klarna-adapter passer riktig `allowed_payment_methods`-liste til Klarna-sesjon basert på admin-konfig.
- `credit-policy` returnerer BNPL som **fallback-providers** når intern faktura-kreditt avslås for kunden, slik at kunden ikke møter "kassen er stengt".
- Admin-rapport viser BNPL-andel av ordrer, snittordre per metode, og avvist-rate (hvis Klarna avslår).
- Funksjonen er gated bak feature-toggle `bnpl_methods` med setup-key for at Klarna API-nøkler er konfigurert.

## Out of scope
- Egen kreditt-vurdering på vår side; vi delegerer til Klarna.
- Refusjon-håndtering for BNPL utover det Klarna-adapteret allerede gjør.
- Reell Vipps Senere-integrasjon (kun stub + admin-toggle som er klar når API-et åpner).

## Steps
1. **Schema:** `front_bnpl_config` (frontId, method, enabled, minOrderMinor, maxOrderMinor, allowedSegments[]). Audit-logg ved endring.
2. **Utvid checkout-policy** med `bnplMethods`-liste utledet fra konfig + segment-utleder; returneres i `resolveCheckoutPolicy`.
3. **Klarna-adapter:** lag `allowed_payment_methods` dynamisk basert på enabled BNPL-metoder.
4. **Vipps Senere stub:** registrer ny `vipps_senere` provider som returnerer 501 `not_implemented` ved sesjons-opprettelse, men dukker opp i admin med "kommer snart"-merke.
5. **credit-policy-fallback:** når intern faktura blir avvist, returner liste over aktive BNPL-metoder kunden er kvalifisert for.
6. **Storefront-checkout-UI**: ny PaymentMethod-radio for BNPL med ikon, tagline og estimert månedlig beløp; bruker Klarna-widget der det allerede er.
7. **Admin-side** "Delbetaling og senere" med toggles, grenser, segment-velger, og "Hva ser kunden?"-forhåndsvisning.
8. **Admin-rapport-widget** "BNPL-puls" på Marked-hubben.
9. **Feature-toggle og setup-checks** for Klarna API-nøkler; route gating.
10. **Tester:** policy returnerer riktig metode-liste per segment + ordre-størrelse, Klarna-adapter sender riktig allowed_payment_methods, fallback fra avvist faktura, admin-CRUD-authz, gating når Klarna ikke konfigurert.

## Relevant files
- `server/services/checkout-pipeline.ts`
- `server/services/payments/klarna-adapter.ts`
- `server/services/payments/vipps-adapter.ts`
- `server/services/payments/registry.ts`
- `server/services/credit-policy.ts`
- `server/checkout/policy.ts`
- `server/routes/payments.ts`
- `shared/schema/admin-modules.ts`
- `shared/feature-catalogs/admin-pages.ts`
- `shared/feature-catalogs/admin-modules.ts`
- `artifacts/storefront-template/src/pages/Checkout.tsx`
- `client/src/pages/admin/_routes.ts`
