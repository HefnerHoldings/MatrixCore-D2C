# Nettbutikk-hub komplett + salgs-sentrert kommandobro

## What & Why
Fullfør Nettbutikk-huben slik at alle sider bruker ekte data, og redesign Butikk-puls
(EcomKommandoSentral) til en salgs-sentrert kommandobro — slik canvas-skissen
"Dashboard-redesign — salgs-sentrert kommandobro" viser. Dette er hovedopplevelsen i
admin-platformen; den må være ferdig før vi flytter alt inn i hovedappen (N7).

## Done looks like
- **Butikk-puls (EcomKommandoSentral)** redesignet og driftet av ekte data:
  - Topp-strip: 4 KPIer (omsetning i dag, ordre i dag, konverteringsrate, aktive
    handlekurver) med delta vs i går.
  - Salgs-graf: 12-måneders omsetning (current vs forrige år) fra ordre-tabellen.
  - Ukens ordre: 7-dagers stolpegraf.
  - Top-produkter-tabell: drevet av `/api/analytics/top-products`.
  - Live-aktivitet: drevet av `/api/admin/activity-stream` med poll hvert 15s.
  - Kanal-split: 4-kort-grid drevet av `/api/analytics/channel-split`.
  - AI-insights gates på `isSuccess` (ikke vis "alt er rolig" når en query feiler).
- **Resten av Nettbutikk-sidene** migrert til ekte data via eksisterende hooks +
  ev. nye endepunkter fra N1:
  - Anmeldelser — `/api/reviews` (eller eksisterende reviews-route).
  - AbonnementsMotoren — abonnement-data (best-effort: hvis ikke aktivert, vis
    transparent disclaimer som Lager).
  - KundeserviceInnboks — `/api/support`-meldinger eller communication-log.
  - Returbehandling — returner-data (best-effort med disclaimer).
  - Rabatter, Gavekort — admin-lister fra DB.
  - SvindelSenter, Refusjoner — drevet av ordre med `status=disputed/refunded`.
  - SegmentBygger — `customerStats`-baserte fordelinger.
  - Lojalitetsprogram — kunde-tier-fordeling fra `customers`-tabellen.
  - RapportBygger — liste over tilgjengelige rapport-typer + sist generert.
- Strikt fail-loud overalt: hver KPI/query har eksplisitt loading/error/data-grein.
- A11y-mønsteret fra runde 10 brukes på alle nye klikkbare rader (`role=button`,
  Enter+Space, `aria-label`, focus-styling).
- Bokmål-only og kun tillatt Unicode (`◧ ≡ ◎ ↻ ▤ ✓ ✉ ◐ ★ ◈ $ ⊕ ⌕ ⌂ ⚙ ◉ ◇ ◔ ⊙ ▦ ▣ → ✎ ◯ ● ! % ↶`).

## Out of scope
- Endelig flytting til `client/src/pages/admin/` (gjøres i N7 etter alle hub-er er
  ferdig).
- WooCommerce-lagersynk-jobb (eksplisitt utelatt fra denne sprinten).
- Sub-pages som ikke er listet over (drawer-detaljer, modaler — kan migreres ad-hoc
  senere).

## Steps
1. **Redesign Butikk-puls** — bytt hardkodede arrays med hooks fra N1, juster layout
   til salgs-sentrert (KPI-strip øverst, salgs-graf og top-produkter dominerer, kanal-
   og live-aktivitet langs siden). Bruk canvas-skissen som referanse.
2. **Migrer 11 Nettbutikk-sider** — gå gjennom hver side og bytt mock-arrays med
   API-data. Bruk samme mønster som Kundeverkstedet/Ordre/Produkter/Lager fra runde 10.
3. **Best-effort med disclaimer** — for sider hvor backend-data ikke er rikt nok ennå
   (Abonnementer, Returbehandling, Lojalitetsprogram), behold layout men vis tydelig
   disclaimer-tekst og minimum 1–2 reelle aggregat-tall.
4. **Verifisér visuelt og a11y** — naviger gjennom alle Nettbutikk-sidene i sandkassen,
   sjekk at ingen viser hardkodet mock, og at klikkbare rader fungerer med tastatur.

## Relevant files
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/EcomKommandoSentral.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/Anmeldelser.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/AbonnementsMotoren.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/KundeserviceInnboks.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/Returbehandling.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/Rabatter.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/Gavekort.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/SvindelSenter.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/Refusjoner.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/SegmentBygger.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/Lojalitetsprogram.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/RapportBygger.tsx`
- `artifacts/mockup-sandbox/src/hooks/useAdminApi.ts`
- `replit.md`
