# Modul M — Marketplace / multi-vendor (ny modul)

## What & Why
Hele kategorien gjenstår. Åpner mediator-virksomheter under "alle vertikaler"-løftet. Lar tenanter selge på vegne av andre vendors med splittet payout, kommisjon og felles handlekurv.

## Done looks like
- Vendor kan onboardes med KYC + bank-sjekk, får egen vendor-portal med ordrer/lager/payouts.
- Sluttkunde kan kjøpe fra flere vendors i én checkout med felles handlekurv.
- Payout splittes automatisk via Stripe Connect / Adyen MarketPay; plattform-eier får kommisjon.
- Kommisjons-motor beregner % pr. kategori eller pr. vendor.
- Modul-kortet viser "Levert" for M.

## Out of scope
- Adyen MarketPay i første runde (kun Stripe Connect).
- Tvist-håndtering mellom vendor og kunde (egen runde senere).

## Steps
1. **Vendor-onboarding** — UI for vendor-registrering, KYC via Stripe Connect Onboarding, bank-konto-verifisering, admin-godkjenning.
2. **Vendor-portal** — Ny shell under storefront eller egen subdomene-route; vendor ser egne ordrer, lager, payouts.
3. **Splittet payout via Stripe Connect** — Hver produkt-rekord har vendor-id; checkout-pipeline splitter PaymentIntent via destination charges; payout-skedulering pr. vendor.
4. **Kommisjons-motor** — Regel-motor (% pr. kategori, pr. vendor, faste avgifter) brukt ved payout-beregning, audit-spor.
5. **Felles handlekurv** — Handlekurv-laget aksepterer items fra flere vendors; checkout produserer flere fulfillment-ordrer.
6. **Oppdater modul-katalogen** — Status "Levert".

## Relevant files
- `shared/schema/` (vendors, payouts, commission)
- `server/services/payment/stripe-adapter.ts`
- `docs/utvidelsesmuligheter-backend.md:183-189`
- `client/src/pages/admin/_shell/matrixcore/backendModulesCatalog.ts`
