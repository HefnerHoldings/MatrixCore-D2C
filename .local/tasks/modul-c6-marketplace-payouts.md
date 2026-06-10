# Marketplace vendor-onboarding + Stripe Connect payouts (M + N)

## What & Why
Modul M (multi-vendor marketplace) og modul N (app marketplace) trenger begge utbetalings-rør. Vi løser begge med samme Stripe Connect-fundament. M trenger i tillegg vendor-onboarding-UI og kommisjons-rapport.

## Done looks like
- Vendor (produkt-leverandør) og app-utvikler kan koble på Stripe Connect-konto via OAuth
- Vi splitter automatisk pr. ordre/abonnement: vendor får salgsbeløp - kommisjon - gebyrer
- Utbetalings-schedule (daglig/ukentlig/månedlig) pr. mottaker
- KYC-status synlig i admin, blokk for utbetaling hvis ikke fullført
- Vendor-onboarding-UI: katalog-publisering, bilder, beskrivelser, frakt-policy, retur-vilkår
- Kommisjons-engine: pr. vendor, pr. kategori, eller pr. produkt; kan ha minimums-beløp og staffing
- Månedlig payout-rapport pr. vendor (PDF + CSV), tilgjengelig i deres portal
- App-marketplace-utviklere får samme payout-mekanisme for kjøp og abonnement på deres apper

## Out of scope
- Egen kortbehandling (vi bruker Stripe Connect)
- Komplett vendor-CRM (vi har CDP for vanlige kunder)

## Steps
1. **Stripe Connect-grunnmur** — Connect Express-konto-oppretting, OAuth-flow, webhook-håndtering for konto-status-endringer.
2. **Split-payment ved checkout** — Application fee + transfer i checkout-pipeline, idempotent.
3. **Kommisjons-engine** — Tabell `commission_rules`, evaluerer pr. ordre, lagrer beregning som audit-trail.
4. **Vendor-onboarding-UI** — Egen portal (`/vendor/...`) der vendor kan registrere seg, fullføre KYC, publisere produkter.
5. **App-marketplace-tilkobling** — Samme Connect-konto for app-utviklere, hekt på install-/subscribe-events fra N-modulen.
6. **Payout-rapport** — Månedlig generator, PDF + CSV, synlig i vendor-/utvikler-portal.
7. **Compliance-hekt** — KYC-status, blokk-flagg, audit-logg for utbetalinger.

## Relevant files
- `server/services/marketplace/`
- `server/services/app-marketplace/`
- `server/services/payments/`
- `shared/schema/`
