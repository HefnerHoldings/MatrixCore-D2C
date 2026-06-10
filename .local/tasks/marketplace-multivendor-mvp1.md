# Marketplace / multi-vendor MVP-1 (Kategori M)

## What & Why
Lar tenanter selge på vegne av andre vendors — åpner mediator-virksomheter under "alle vertikaler"-løftet. MVP-1 leverer vendor-onboarding, splittet payout og felles handlekurv på én checkout.

## Done looks like
- Tenant-admin onboarder en vendor: navn, org.nr, bank-konto (IBAN), kontakt, KYC-dokument-upload.
- Vendor får eget login til vendor-portal (`/vendor/...`) der de ser egne ordre, lager og payouts.
- Produkt har `vendor_id`, splittet payout settes per produkt eller per kategori.
- Kunde legger varer fra flere vendors i én handlekurv, betaler én gang via Stripe Connect, hver vendor får sin del + plattform-kommisjon.
- Kommisjons-motor: %-sats per vendor eller per kategori, konfigurerbart i admin.
- Payout-jobb kjører ukentlig: aggregerer salg per vendor minus kommisjon, trigger Stripe Connect-utbetaling.
- Vendor-rapport: månedlig PDF med salg, kommisjon, payout-historikk.

## Out of scope
- Adyen MarketPay (Stripe Connect kun i MVP-1).
- Vendor-rating fra kunder (egen leveranse).
- Cross-vendor refund-fordeling (manuelt for nå).
- Multi-currency-payout (kun NOK i MVP-1).

## Steps
1. **Datamodell** — `vendors`, `vendor_users`, `vendor_kyc_docs`, `vendor_commission_rules`, `vendor_payouts`, `order_items.vendor_id` i `shared/schema/marketplace.ts`.
2. **Stripe Connect-integrasjon** — Onboarding-flow for vendor (Express-account), webhook for utbetalinger, idempotente payout-jobber.
3. **Kommisjons-motor** — Beregner per-line-item splitt ved checkout, lagrer som `order_items.vendor_amount_ore` + `platform_commission_ore`.
4. **Vendor-portal** — Ny route `/vendor/...` med login, dashboard (salg, payout-status), ordre-liste, lager-redigering for egne produkter.
5. **Admin marketplace-side** — Vendor-liste, KYC-godkjennings-kø, kommisjons-regel-editor, payout-oversikt.
6. **Felles handlekurv** — Eksisterende cart-modell utvides: line-items kan ha forskjellig vendor, checkout-pipeline splitter charges via Stripe Connect.
7. **Payout-scheduler** — Ukentlig job som aggregerer + trigger Stripe payouts, audit-logg per payout, varsel ved feil.
8. **Multi-tenant** — Vendors scoped til tenant. Tenant kan se egne vendors, ikke andre tenants'. Tester for isolasjon.

## Relevant files
- `shared/schema/products.ts`
- `server/services/checkout/`
- `server/services/payment/stripe/`
- `server/services/audit/`
- `client/src/pages/admin/_shell/`
