# Rabatt R-3: Promotion-paraply + segment-targeting

## What & Why
I dag har vi tre fragmenterte rabatt-systemer (kupong-koder, abo-kampanjer, multi-abo-rabatt) uten felles audience-, schedule- eller prioritets-modell. Innfør en `promotion`-paraply som forener trigger-modellen, og legg til segment-targeting (firstOrderOnly, RFM-tier, har/ikke abo, customerTags), schedulert aktivering, og applies-to-flagg (subscription/one-time/begge).

## Done looks like
- En kode kan begrenses til "kun førstegangskunder" eller "kun VIP-segment" (uten kodefri admin-jobb)
- En automatisk rabatt (uten kode) kan utløses av regler (f.eks. "10 % på første kjøp", "gratis frakt over 500 kr")
- En kode kan flagges som "kun abonnement" eller "kun engangskjøp"
- Schedulert aktivering: koden flippes automatisk på/av ved `startsAt`/`expiresAt`
- Prioritet styrer hvilken rabatt som vinner når flere matcher
- Stackable-matrise: kan kombinere kupong med lojalitet, men ikke med multi-abo
- Admin ser i drawer hvilke regler som er aktive og hvorfor de matcher en gitt kunde (debug-modus)

## Out of scope
- BOGO/Bundle/Trapp-rabatter (egen task hvis ønsket senere)
- A/B-testing og LTV-attribusjon (egen task hvis ønsket senere)
- Sammenslåing med `subscription_campaigns` til samme tabell — vi forener trigger-modellen, ikke landingsside-domenet

## Steps
1. **Felles `promotion_audience_rules`-modell** — JSONB-felt på `discount_codes` (og senere `multi_subscription_discount_rules`) med strukturert regelsett (firstOrderOnly, customerTags, customerSegmentId, rfmTier, hasActiveSubscription, geoCountry, minOrderCount).
2. **Segment-resolver** — Tjeneste som tar en kunde + rabatt-regler og returnerer match/ingen-match med begrunnelse. Kalles fra både `apply`-endepunkt og checkout-pipeline.
3. **Automatiske rabatter** — Nytt felt `trigger_kind: 'code' | 'auto'`. Auto-rabatter har ingen kode, men matches mot kurv+kunde i estimat-fasen og applisert uten brukerinput.
4. **Applies-to-flagg** — Nytt felt `applies_to: 'all' | 'subscription' | 'one_time'`. Pricing-engine respekterer ved abo-fornyelse; checkout-pipeline ved engangskjøp.
5. **Scheduler-job for auto-aktivering** — Hekt på eksisterende `runQuickTasks` (5 min): finn koder hvor `isActive=false` men `startsAt<=now<=expiresAt` og flipp. Tilsvarende auto-pause ved utløp.
6. **Prioritet + stackable-matrise** — Nye felter `priority` (int, høyest vinner) og `stack_with` (text[] av andre promotion-typer som kan kombineres). Pricing-engine sorterer matchende rabatter etter prioritet og evaluerer stack-matrise før kombinasjon.
7. **Debug-modus i drawer** — Knapp "Test mot kunde" i drawer; velg kunde fra søk og se hvilke regler som matcher/ikke matcher med begrunnelse.
8. **UI for segment-regler** — Visuell regel-builder i RabattSkaper (gjenbruk fra KampanjeWizard hvis mulig, ellers ny komponent). Forhåndsvisning viser estimert antall matchende kunder.
9. **Tester** — Dekker matrix av kombinasjoner (kupong+lojalitet+multi-abo), prioritets-vinner, applies-to-respekt, segment-match med edge-cases (gjest uten kunde-id).

## Constraints
- `multi_subscription_discount_rules` (M-5) skal kunne inkluderes i prioritets-matrisen senere, men endre ikke skjemaet i denne tasken — kun forbered API-flaten.
- Stackable-matrise må være eksplisitt og deterministisk; aldri "alle som er stackable kombineres".
- Auto-rabatter må ha rate-limit per kunde slik at samme rabatt ikke logges 100 ganger per session.
- Behold bakoverkompatibilitet: eksisterende rabatter uten `audience_rules`/`trigger_kind` defaulter til "alle kunder, code-trigger".

## Relevant files
- `shared/schema/system.ts:1227-1262`
- `shared/schema/orders.ts`
- `server/routes/admin-discount-codes.ts`
- `server/services/checkout-pipeline.ts:645-700`
- `server/services/subscription-pricing.ts:200-235`
- `server/storage/subscriptions.ts`
- `server/scheduler/index.ts`
- `client/src/pages/admin/_shell/RabattSkaper.tsx`
- `client/src/pages/admin/_shell/KampanjeWizard.tsx`

## Dependency note
Bygger oppå R-1 (datamodell + use-tabell). Kan starte schema-design parallelt, men implementasjon må vente på R-1 sin migrasjon.
