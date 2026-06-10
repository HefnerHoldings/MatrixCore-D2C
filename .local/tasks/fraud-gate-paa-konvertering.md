# Fraud-gate på konverterings-relay

## What & Why
MatrixCORE har allerede fraud-scoring i checkout (`composite_fraud_score` på ordrer, behavioral engine, cross-front-graf) og en tracking-firewall som kan suspendere klient-pixel-firing. Men CDP-relayet (Task #3014) publiserer i dag `purchase`-event til Meta CAPI, TikTok Events, Google Enhanced og Klaviyo **uavhengig** av fraud-status. Resultatet er at ad-algoritmene optimerer på dårlige kunder: hver chargeback-ordre teller som positiv konvertering helt til chargeback faktisk skjer, og når den skjer trekker vi ikke konverteringen tilbake.

Vi må gjøre fraud-status til en førsteklasses gate på relayet, holde tilbake usikre konverteringer til de er godkjent, og — viktigst — sende **negative signaler** (exclude/opt-out) til ad-nettverkene når en kunde viser seg å være svindel. Det er det som vrir targeting-algoritmene bort fra dårlige kunder.

## Done looks like
- Ordrer med composite fraud-score over terskel går automatisk til en hold-back-kø i stedet for å fyre `purchase` mot ad-nettverkene umiddelbart.
- Manuell godkjenning i admin frigjør relayet og fyrer konverteringen med original event_id (slik at Meta/TikTok-dedupe stemmer).
- Manuell avvisning, chargeback fra PSP, eller medlemskap i en fraud-graf-cluster fyrer en `purchase_excluded`-event mot alle relevante destinasjoner (Meta CAPI `action_source=other` + custom event, TikTok `OptOut`, Google Ads konverterings-tilbakekall, Klaviyo profile-suppress).
- Faktura-kjøp får automatisk strengere terskel og holdes tilbake til faktura er betalt — først da fyres `purchase` mot ad-nettverkene. Annullert/inkasso fyrer `purchase_excluded`.
- Admin har en "Hold-back"-kø som viser alle pending konverteringer, fraud-grunnlaget, og knapper for godkjenn/avvis. Lønnsomhets-konsollen viser andel hold-back per uke.
- Telemetri viser tre nye tellere per destinasjon: `held_back`, `released`, `excluded` (i tillegg til eksisterende `sent/dropped/failed`).

## Out of scope
- Endring av selve fraud-scoring-modellen (vi bruker score som-er).
- Sentralisering av tracking til single-pixel (egen task — denne avhenger av at relayet er den autoritative kilden, men vi krever ikke at klient-pixels er fjernet).
- Nye ad-plattform-adaptere (Snapchat/Pinterest/LinkedIn — egen task).

## Steps
1. **Hold-back-tabell** — Ny tabell `cdp_pending_conversions` (id, tenant_id, order_id, customer_id, event_id, event_payload jsonb, fraud_score, reason, status, created_at, decided_at, decided_by). Indeks på (tenant_id, status, created_at).
2. **Fraud-gate i activation-relay** — Før `purchase` publiseres: les ordre-fraud-score og payment_method. Hvis over terskel eller faktura-kjøp som ikke er betalt → skriv til `cdp_pending_conversions` med status `pending` i stedet for å publisere. Terskel per front via `fronts.settings.FRAUD_SCORE_THRESHOLD`.
3. **Release-flyt** — Manuell godkjenning eller automatisk frigi (faktura betalt, fraud-review klarert) publiserer eventet på relayet med original event_id og setter status `released`. Sikre at relay-dedupe ikke blokker re-publiseringen (eventId er fortsatt unik).
4. **Exclude-event** — Nytt event-navn `purchase_excluded` i `shared/contracts/cdp-activation.ts`. Hver adapter (Meta CAPI, TikTok Events, Google Enhanced, Klaviyo) får en `mapExclude`-grein som sender korrekt negativ-signal-format. Klaviyo gjør `profile-suppress`, Meta sender `event_name=PurchaseExcluded` med samme `event_id` så det matcher original konverteringen, TikTok bruker `OptOut`, Google Ads gjør `conversion adjustment` av typen `RETRACTION`.
5. **Triggere for exclude** — Wire opp i: (a) manuell avvisning fra hold-back-kø, (b) PSP-webhook chargeback (Stripe `charge.dispute.*`, Vipps tilsvarende), (c) fraud-cluster-medlemskap fra cross-front-graf, (d) faktura-inkasso fra Tripletex.
6. **Faktura-spesifikk policy** — Faktura-kjøp publiserer `lead`-event (eller `InitiateCheckout`-ekvivalent) umiddelbart, og holder `purchase` tilbake til betaling registrert. Dette gir ad-nettverkene signal om interesse uten å lære at "denne profilen kjøpte" før vi vet at de faktisk betaler.
7. **Admin hold-back-kø** — Ny side under nettbutikk-seksjonen som viser pending konverteringer, fraud-grunnlag, og knapper for godkjenn/avvis. Bulk-aksjoner: godkjenn alle under en viss alder med score under en viss terskel.
8. **Telemetri-utvidelse** — Legg til `held_back`, `released`, `excluded` i `cdp_activation_telemetry`-buckets. Drift-alarm fra #3018 utvides med terskel for "held_back-rate over X %" som varsel om at fraud-modellen er for streng.
9. **Lønnsomhets-konsoll-integrasjon** — Vis andel hold-back per uke og hvor mye konverterings-verdi som ble ekskludert. Hjelper å rettferdiggjøre fraud-policy mot CFO.
10. **Test** — Enhetstester pr. adapter for exclude-mapping, integrasjonstest for hele flyten (ordre → hold-back → manuell godkjenn → relay → telemetri), og en test for chargeback → exclude.

## Relevant files
- `server/services/cdp/activation-relay.ts`
- `server/services/cdp/activation-telemetry.ts`
- `server/services/cdp/consent-gate.ts`
- `server/services/cdp/destinations/meta-capi.ts`
- `server/services/cdp/destinations/tiktok-events.ts`
- `server/services/cdp/destinations/google-enhanced.ts`
- `server/services/cdp/destinations/klaviyo-events.ts`
- `server/services/cdp/destinations/events-registry.ts`
- `server/services/cdp/destinations/types.ts`
- `server/services/cdp/ensure-tables.ts`
- `server/services/checkout-pipeline.ts`
- `server/fraud-engine.ts`
- `server/order-background-processor.ts`
- `server/delayed-conversion.ts`
- `server/scheduler/cdp-destination-drift-alert.ts`
- `shared/schema/cdp-activation.ts`
- `shared/schema/cdp.ts`
- `shared/schema/orders.ts`
- `shared/schema/fronts.ts`
- `shared/contracts/cdp-activation.ts`
- `client/src/pages/admin/_shell/nettbutikk/SvindelSenter.tsx`
- `client/src/pages/admin/_shell/nettbutikk/LonnsomhetsKonsoll.tsx`
- `client/src/pages/admin/_shell/nettbutikk/Ordre.tsx`
- `docs/architecture/25-cdp-activation.md`
- `docs/architecture/08-fraud-cross-front.md`
