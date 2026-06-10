# Smart dunning: soft/hard decline + account updater

## What & Why
Dunning-motoren i `subscription-dunning.ts` har allerede 1/3/7-dagers retry, men skiller ikke på soft vs hard decline, og Stripe Account Updater (automatisk kort-oppdatering 5 dager før rebill) er ikke aktivert. Disse to endringene alene forventes å redusere ufrivillig churn med 5–15 %.

## Done looks like
- Stripe Account Updater er aktivert i Stripe-dashbordet og webhook-typen `payment_method.automatically_updated` håndteres — abonnementet oppdateres stille uten at kunden gjør noe.
- `subscription-dunning.ts` leser `decline_code` fra Stripe og klassifiserer: hard declines (`do_not_honor`, `stolen_card`, `card_velocity_exceeded` o.l.) → hopper direkte til `hard_cancel` uten 3 retry-forsøk. Soft declines (insufficient funds, expiry) → kjører vanlig retry-cascade.
- Retry-cadence er endret fra 1/3/7d til 1/3/5d (i tråd med bransjestandard og FastSpring).
- Admin-panelet for abonnement-detalj viser siste `decline_code` og om dunning er i soft eller hard mode.
- Ny `card_updated_automatically`-hendelse legges i `subscription_dunning_notifications` for auditspor.

## Out of scope
- Vipps/Klarna account updater (disse PSP-ene har egne mekanismer — vurder i eget task).
- Endringer i dunning-konfigurasjonen per tenant (global config er tilstrekkelig i første omgang).

## Steps
1. **Aktiver Stripe Account Updater** — gå gjennom Stripe-adapter og webhook-handler for `payment_method.automatically_updated`; koble til abonnement-oppslagstabellen og oppdater lagret kortinfo.
2. **Soft/hard decline-klassifikasjon** — definer en lookup-tabell over Stripe `decline_code`-verdier som anses som "hard", og endre `subscription-dunning.ts` til å bruke `BillingAdapterResult.error` for å lese ut koden og bestemme om hard_cancel skal gå direkte.
3. **Endre retry-cadence til 1/3/5d** — oppdater `DEFAULT_PIPELINE` i `subscription-dunning.ts`.
4. **Admin-UI** — vis `decline_code`, dunning-stage og "soft/hard"-klassifikasjon på subscription-detalj-siden.

## Relevant files
- `server/services/subscription-dunning.ts`
- `server/services/billing-adapter.ts`
- `server/services/payments/stripe-adapter.ts`
- `server/services/payments/stripe-webhook-handler.ts`
- `shared/schema/subscription-dunning.ts`
