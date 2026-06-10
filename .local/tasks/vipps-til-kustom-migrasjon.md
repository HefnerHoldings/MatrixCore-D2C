# Vipps Checkout → Kustom-migrasjon (tvunget Q2-Q4 2026)

## What & Why
Vipps MobilePay solgte i 2026 sitt Checkout-produkt til svenske Kustom. Migrasjonen ruller ut gradvis fra Q2 2026 og videre utover året. Eksisterende Vipps Checkout-integrasjoner må over til Kustoms løsning, ellers slutter de å virke når Vipps stenger sin gamle plattform.

Dette er en tvunget migrasjon, ikke en valgmulighet. Bør fullføres innen Q3 2026 for å ha buffer før gammel plattform stenger.

Vipps som betalings-protokoll for engangskjøp og Vipps Recurring API for abonnement er IKKE samme produkt som Vipps Checkout — disse fortsetter som før. Kun Checkout-produkt-laget byttes.

## Done looks like
- Alle fronter som i dag bruker Vipps Checkout er migrert til Kustom-checkout.
- Kunde-opplevelsen er minst like god som før: samme antall klikk, samme BankID-flyt, samme kvitterings-mønster.
- Vipps Recurring (abonnement-uttrekk) berøres ikke — verifisert at den fortsatt fungerer parallelt.
- Admin har en helsesjekk-side som viser status per front: hvilken checkout-leverandør den bruker og forrige vellykkede transaksjon.
- Roll-back-strategi dokumentert: hvis Kustom feiler under migrering, kan en front falle tilbake til Vipps Checkout uten kode-endring (kun konfig-endring).
- Komplett før Q3 2026 slutt for å ha 1 kvartal buffer.

## Out of scope
- Bytte av Stripe eller andre ikke-Vipps-leverandører.
- Ny funksjonalitet i checkout — kun migrasjon.
- Vipps Recurring-endringer — uberørt av denne migrasjonen.

## Steps
1. **Kustom-onboarding** — Opprett Kustom-konto, sandbox-nøkler, sammenlign API mot Vipps Checkout for delta-analyse.
2. **Adapter-lag** — Wrapper rundt eksisterende Vipps Checkout-kall i `server/routes/checkout.ts` som kan rute mot Vipps eller Kustom basert på front-konfig.
3. **Migrasjon i sandbox** — Velg én test-front, bytt til Kustom, kjør gjennom hele kjøps- og refunderings-flyten, mål timing og feilrate.
4. **Helsesjekk-side** — Ny admin-side som viser checkout-leverandør og siste vellykket transaksjon per front.
5. **Gradvis utrulling** — Migrer fronter én av gangen i prod, monitorer mislykte forsøk, hold rull-tilbake-bryter klar.
6. **Ferdigstill og dekommisjoner** — Når alle fronter er trygt over, fjern Vipps Checkout-grenen fra adapter-laget.

## Relevant files
- `server/routes/checkout.ts`
- `server/routes/subscriptions-admin.ts` (for å verifisere at Recurring ikke berøres)
- `client/src/pages/admin/_shell/Driftsko.tsx` (helsesjekk-utvidelse)
- `shared/schema/fronts.ts` (front-konfig for checkout-leverandør)
