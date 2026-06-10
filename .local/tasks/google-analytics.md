# Legg til Google Analytics (G-H46Z4LCQT5)

## What & Why
Legg til Google Analytics 4-sporing (målings-ID: G-H46Z4LCQT5) på alle offentlige sider og utløs en kjøpshendelse på takk-siden, slik at trafikk og konverteringer kan måles i GA4.

## Done looks like
- GA4 gtag-skriptet lastes på alle sider (inkludert forsiden, landing pages, produktsider og takk-siden)
- På `/takk`-siden utløses en `purchase`-hendelse i GA4 automatisk når siden lastes, med ordre-ID fra sessionStorage/URL-parametere
- Admin-sider (under `/admin`) er ikke ekskludert — GA lastes globalt via `<head>`, men siden admin er bak innlogging er dette akseptabelt

## Out of scope
- Egendefinerte hendelser på andre sider enn takk-siden
- Google Tag Manager oppsett
- Samtykke-banner / GDPR-dialog

## Tasks
1. **Legg til GA4-skript i `<head>`** — Sett inn det offisielle Google Analytics gtag.js-skriptet med ID `G-H46Z4LCQT5` øverst i `<head>`-seksjonen i `client/index.html`, rett etter charset/viewport-metatagene.

2. **Kjøpshendelse på takk-siden** — I `client/src/pages/takk.tsx`, bruk en `useEffect` til å kalle `gtag('event', 'purchase', { transaction_id, ... })` med ordre-ID (hentet fra sessionStorage eller URL-parametere) når siden monteres.

## Relevant files
- `client/index.html`
- `client/src/pages/takk.tsx`
