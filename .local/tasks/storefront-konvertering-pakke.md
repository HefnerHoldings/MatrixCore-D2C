# Storefront-konvertering: exit-intent, synlige bundles og segment-personalisering

## What & Why
Tre konverterings-tiltak som bor i storefront-laget og deler infrastruktur (front-konfig, blokk-system, kunde-segmenter):

1. **Exit-intent-popup** — fanger besøkende som er på vei ut. Tilbyr rabatt-kode på e-post eller veileder til AI-assistent.
2. **Bundles synlig på produktside og kasse** — admin-siden `Bundles.tsx` finnes, men bundles vises ikke i selve butikken.
3. **Personalisering per segment** — førstegangs-besøkende, returnerende kunder og abonnenter ser ulike hero-tekster og anbefalinger på samme landingsside.

## Done looks like
- Forsøk på å forlate side (mus mot lukke-knapp, mobil scroll-up + tilbake-knapp) trigger en konfigurerbar overlay én gang per økt: "Trenger du å tenke litt? Få 10 % rabatt-kode på e-post" eller "Spør AI-assistenten". Avvist eller akseptert lagres i økten — vises ikke igjen.
- Produktside har "Kjøpes ofte sammen"-blokk som viser konfigurerte bundles med samlet pris og rabatt-prosent. Klikk på bundle → alle produkter legges i samme ordre med bundle-pris.
- Landingsside-render-laget velger hero-variant basert på besøker-segment: ny besøkende ser velkomst + tillit-vinkling, returnerende ser "velkommen tilbake" + nytt produkt, aktive abonnenter ser oppgradering / krysssalg-vinkling.
- Admin kan konfigurere segment-regler og koble varianter i landingsside-byggeren uten kode.

## Out of scope
- A/B-test-rammeverket eksisterer allerede.
- Quiz-modul eksisterer allerede.
- Anbefalings-motor for "kjøpes sammen" — bruk eksisterende eller enkel manuell konfigurering.

## Steps
1. **Exit-intent-utløser** — Liten klient-modul som overvåker mus-bevegelse og scroll-mønster, trigger overlay én gang per økt, lagrer status i `sessionStorage`.
2. **Exit-intent-overlay-konfig** — Felter i front-admin: aktivér/deaktivér, overskrift, knapp-tekst, rabatt-kode eller AI-handler-link. Re-bruk styling fra cookie-banner-systemet.
3. **Bundle-render i storefront** — Hent bundles via API, vis "Kjøpes ofte sammen"-blokk på produktside, "Legg til alle"-knapp som oppretter ordrelinjer med bundle-pris. Kasse-side viser også suggested bundle-tillegg.
4. **Segment-deteksjon** — Logikk på server-render som klassifiserer besøker (anonym, returnerende kunde, aktiv abonnent) basert på cookie/JWT, eksponerer som flagg til render-laget.
5. **Segment-varianter i landingsside-bygger** — Ny faneliste per blokk: "Standard / Returnerende / Abonnent" — admin redigerer hver variant, render velger riktig basert på segment-flagget.

## Relevant files
- `artifacts/storefront-template/src/pages/Product.tsx`
- `artifacts/storefront-template/src/pages/Home.tsx`
- `artifacts/storefront-template/src/components/CookieBanner.tsx` (mønster for overlay-styling)
- `client/src/pages/admin/_shell/Bundles.tsx`
- `client/src/pages/admin/_shell/LandingsBygger.tsx`
- `client/src/pages/admin/_shell/CookieBannerEditor.tsx`
- `server/routes/campaign-pages.ts`
- `shared/schema/fronts.ts:556-650`
