# Quick-wins for konvertering og operatør-effektivitet

## What & Why
Fem små grep som hver for seg er små men sammen flytter mye: gjør checkout-flyten raskere på fronter uten faktura, fanger opp 1 av 4 abonnenter som ville sagt opp, gir bonus-omsetning på takk-siden via "legg til i samme ordre", samler dagens reelle gjøremål i én admin-widget, og lukker meldings-gapet mellom annonse og landingsside.

Bygger alle på systemer som allerede finnes — minimal ny infrastruktur.

## Done looks like
- På fronter der faktura ikke er aktivert / tillatt for produktet, vises Vipps- og Apple Pay-knapper øverst på produktside og handlekurv som "kjøp nå"-snarvei. På fakturafronter er flyten uendret (skjema med navn/adresse/postnr/sted).
- I kunde-portalens oppsigelses-flyt vises "Sett på pause i stedet"-valg ved siden av "Si opp". Velger kunden pause, settes abonnementet til pause uten datatap.
- På takk-siden vises 1-2 anbefalte produkter med "Legg til i denne ordren"-knapp. Klikk → ordren oppdateres i samme fakturagrunnlag, ingen ny kasse.
- Admin-dashbord-toppen har en "Det som krever handling i dag"-widget: mislykte abonnement-betalinger, ordre med SLA-risiko, ute-av-lager, ferske refusjons-saker, drift-varsler. Klikk → direkte til riktig drawer.
- Landingsside-bygger har et "Annonse-tilpasning"-felt: når UTM-source/campaign matcher en regel, byttes hero-tittel og knapp-tekst med kampanje-spesifikk variant.

## Out of scope
- Vipps-til-Kustom-migrasjonen (egen task — den er tvunget av Vipps i 2026).
- Lojalitets-poeng (egen task).
- Stjerne-rating over hero på produktside (eksplisitt avvist av bruker).
- Exit-intent-popup (egen task i konvertering-pakken).

## Steps
1. **Express-betaling på ikke-faktura-fronter** — Vipps-knapp og Apple Pay-knapp på produktside og handlekurv, kun synlig når frontens betalings-policy ikke er "kun faktura". Hopper rett til Stripe/Vipps express-flyt med wallet-data.
2. **Pause-valg i oppsigelse** — Utvid kunde-portalens kanselleringsflyt med "Pause i stedet" som primær-CTA, "Si opp" som sekundær. Pause-API finnes — kun UI-arbeid + tekstvalg.
3. **Same-order-add på takk-side** — Anbefalings-modul + "Legg til i ordren"-knapp som kaller en ny endepunkt-variant som mutere eksisterende ordre i stedet for å starte ny kasse. Krever endring i ordre-modellen for å tillate add-after-confirm i fakturavindu.
4. **Issues Inbox-widget** — Ny widget på admin-dashbord-topp som puller fra (a) abonnement med failed_payment-status, (b) ordre med SLA-frist innen 24 t, (c) lavt lager / OOS, (d) refusjon-saker, (e) drift-varsler. Hver linje er klikkbar til riktig drawer.
5. **Message-match-felt i landingsside-bygger** — Nytt seksjon under sidens "innstillinger": liste av regler {UTM-mønster → tittel-override + knapp-override}. Render-laget velger riktig variant basert på query-parametere ved sidelasting.

## Relevant files
- `server/routes/checkout.ts`
- `server/routes/subscriptions-admin.ts:124-150`
- `server/routes/orders.ts`
- `artifacts/storefront-template/src/pages/Product.tsx`
- `artifacts/storefront-template/src/pages/Checkout.tsx`
- `artifacts/storefront-template/src/pages/Takk.tsx`
- `client/src/pages/admin/_shell/AbonnementsMotoren.tsx`
- `client/src/pages/admin/_shell/LandingsBygger.tsx`
- `client/src/pages/admin/PageStudio.tsx`
- `shared/schema/fronts.ts`
