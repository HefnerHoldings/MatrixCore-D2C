# VG Native Annonsekampanje — Redaksjonelle kampanjesider med A/B-testing

## What & Why

Native klikk-annonser på VG.no ("Schibsted ReMe-format") ser ut som redaksjonelle artikler fra forsiden. Når en bruker klikker, lander de på vår side — og da er den første opplevelsen avgjørende. Vi bygger to varianter av kampanjesider:

1. **`/lp/vg-artikel`** — Ren redaksjonell artikkelstil (desktop og mobil)
2. **`/lp/vg-video`** — Videoheader + artikkellayout + innebygd ordreskjema

Begge bruker det eksisterende A/B-testing-rammeverket (`useABTest`, `abTests`/`abTestImpressions`) for å teste CTA-tekster og -plasseringer, og kobler seg til eksisterende konverteringssporing (FB Pixel, Google Ads, `trackCTA`).

Et tredje konsept foreslås som en optional tredje variant:

3. **`/lp/vg-kommentarer`** — Sosialbevis-drevet side: starter med kommentarfeed à la FB-ads, deretter produkt

---

## Research og designprinsipper

### VG Annonsorinnhold-regler (Forbrukertilsynet)
- Alltid "Annonsorinnhold" eller "Annonsørinnhold" tydelig merket øverst
- Visuelt adskilt fra redaksjonelt innhold
- Norsk lov krever klar kommersiell identifikasjon

### Konverteringsoptimalisering for norsk native
- VG-trafikk er majoritetsmobil → mobilfirst layout
- Headline i redaksjonell stil ("Nordmenn oppdager..."), ikke hard-sell
- CTA plassert etter første "wow-moment" (ca. 40% nedover siden)
- Produktbilde (Ditt Produkt-flaske) i CTAs for visuell gjenkjenning
- Sosial bevis (kommentarer, stjerner) er avgjørende for norsk tillitsbygging
- Ingen binding, fri frakt → må fremheves tydelig

### A/B-testing — hva vi tester
| Test ID | Element | Variant A | Variant B | Variant C |
|---|---|---|---|---|
| `vg_cta_text` | CTA-knapptekst | "Kom i gang nå" | "Kjøp Ditt Produkt her" | "Prøv i dag — fri frakt" |
| `vg_cta_placement` | Første CTA-posisjon | Etter intro (20%) | Etter kundehistorie (45%) | — |
| `vg_headline` | Artikkelheadline | "Nordmenn oppdager hemmeligheten bak den perfekte, naturlige gløden" | "Jeg kuttet solarium for godt — dette er hva som skjedde" | — |

---

## Done looks like

### `/lp/vg-artikel`
Redaksjonell artikkelside:
- "Annonsorinnhold" label øverst i grå liten tekst (som på vg.no)
- Byline: "Ditt Produkt" med Ditt Produkt-logo
- Stor hero-bilde (strand/glød)
- Headline: A/B-testet (variant A eller B via `useABTest('vg_headline')`)
- Ingress / lead paragraph: redaksjonell tone, ikke salg
- Kundecase 1: Basert på eksisterende Marianne-historien (forkortet) med sitat og bilde
- **CTA-boks #1** — Plassering A/B-testet — inneholder Ditt Produkt-flaske-bilde, "Over 50.000 nordmenn har valgt Ditt Produkt", A/B-testet knapptekst, og liten trust-tekst "Ingen bindingstid · Fri frakt"
- Hva er Ditt Produkt-seksjon: Ingredienser (betakaroten 20mg, Black Carrot, Collagen, Biotin, Zink) i kort format
- Sosiale bevis: 4–6 kommentarer fra Facebook-annonsene (fra vedleggene) som screenshot-lignende kort
- Kundecase 2: Lene-historien (forkortet)
- **CTA-boks #2** — Alltid i midten
- Produktinfo-blokk: "Slik virker det" (3 ikoner + korte tekster)
- **CTA-boks #3** — Alltid i bunnen
- Scroll-til-topp → fører til CTA-boks #1
- Sticky CTA-bar på mobil (liten, nederst på skjerm)
- Ingen navbar/header for å unngå distraksjoner
- Minimal footer: "© Ditt Produkt | betakaroten.plus | Angrerett"

### `/lp/vg-video`
Videoheader + landingsside + ordreskjema:
- "Annonsorinnhold" label øverst
- Autoplay (muted) video-hero i fullscreen med Ditt Produkt-produkt/livsstil
- Overlay-tekst og CTA-knapp oppå video
- Deretter artikkellayout identisk med `/lp/vg-artikel` (gjenbruk av CTA-boks-komponent)
- Bottomseksjon: Innebygd `OrderSection`-komponent (eksisterende to-stegs telefonoppslag + adresseform)
- Anchor-link "Bestill her" scroller direkte til ordreskjema
- Sticky CTA på mobil scroller til ordreskjema

### Delt CTA-boks-komponent: `VGCtaBox.tsx`
- Props: `ctaId: string` (for tracking), `position: "top"|"mid"|"bottom"`
- Innhold: Ditt Produkt-flaske-bilde (128px), heading (hardkodet eller fra props), A/B-testet knapptekst
- Under knappen: "Over 50 000 nordmenn · Ingen bindingstid · Fri frakt"
- Klikk: `trackCTA(ctaId)` → FB Pixel `InitiateCheckout` → scroll til ordreskjema (video-side) eller redirect til `/bestill?utm_source=vg&utm_content={variant}` (artikkel-side)

### Tracking og A/B-testing
- `useABTest('vg_cta_text')` → velger knapptekst (A/B/C)
- `useABTest('vg_cta_placement')` → velger posisjon for CTA #1 (A/B)
- `useABTest('vg_headline')` → velger headline (A/B)
- Eksisterende `abTestImpressions`-logging ved sidevisning
- Konverteringssignal: `convertABTest(testId)` kalles når bruker klikker CTA og fullfører ordre
- UTM-parameter sendes videre til bestill-siden: `utm_source=vg&utm_medium=native&utm_campaign=vg_native&utm_content={variantKey}`
- FB Pixel: `ViewContent` på sidelanding, `InitiateCheckout` ved CTA-klikk

### Admin: Kampanje-ytelse i MatrixCORE
- Ny fane "Kampanjer" (eller seksjon i Analytics-fanen) med:
  - KPI-kort: Visninger, CTA-klikk, Ordre, Konverteringsrate per side
  - A/B-testresultater rett fra eksisterende `ABTestingTab` (ingen ny kode nødvendig)
  - UTM-filtrert ordrevisning: filtrer ordre på `utm_source=vg`

### Kjøring av A/B-tester i admin
- Opprett `vg_cta_text`, `vg_cta_placement`, `vg_headline` som aktive tester i eksisterende `ABTestingTab` via admin-UI (ikke kode, men opprettelse av datarader)

## Out of scope
- Faktisk video-fil (brukes placer/video-URL fra eksisterende assets eller Cloudflare)
- Endringer i `OrderSection`-komponenten
- Endringer i A/B-testing-backend (allerede komplett)
- `/lp/vg-kommentarer` — foreslår som separat oppgave hvis behov

## Tasks

### 1. Delt `VGCtaBox`-komponent
- Opprett `client/src/components/landing/VGCtaBox.tsx`
- Props: `ctaId`, `position`, `forceText?`, `scrollTargetId?`, `href?`
- Bruker Ditt Produkt-flaske-bilde fra `attached_assets` (kopiert til public eller importert via @assets)
- A/B-testet CTA-tekst via `useABTest('vg_cta_text')`
- `onClick`: kaller `trackCTA(ctaId)`, registrerer FB Pixel InitiateCheckout
- Flat design, gull-knapp (`#D4AF37`), hvit bakgrunn, ingen rounded-xl, ingen shadow (admin-design-regler gjelder ikke her — dette er public LP, gull-knapper tillatt)
- Trust-linje under knapp: "50 000+ norske kunder · Ingen bindingstid · Fri frakt"

### 2. `/lp/vg-artikel` — Redaksjonell artikkelside
- Opprett `client/src/pages/landing/VGArtikelPage.tsx`
- Registrer route i `App.tsx` og `darkHeroPages`-liste
- Legg til i `sitemap-landing.xml`
- Struktur: Annonsørinnhold-label, byline, hero-bilde, A/B headline, ingress, Marianne-kundecase (forkortet), CTA-boks #1 (A/B plassert), hva-er-Royal-Tan-seksjon, kommentar-bevis, Lene-kundecase (forkortet), CTA-boks #2, produktinfo, CTA-boks #3, minimal footer
- FB Pixel ViewContent på mount
- Sticky CTA-bar på mobil

### 3. `/lp/vg-video` — Videoheader + ordreskjema
- Opprett `client/src/pages/landing/VGVideoPage.tsx`
- Video-hero: autoplay, muted, loop, med fallback-bilde. Bruk en eksisterende video fra attached_assets, eller en placeholder
- Gjenbruk `VGCtaBox`-komponenten
- Importer og vis `OrderSection` med `id="order"` for anchor-lenker
- Scroll-til-order på CTA-klikk
- Sticky CTA-bar: "Bestill nå — fri frakt" som scroller til #order

### 4. Registrering og sporingsoppsett
- Legg til begge rutene i `App.tsx`
- Legg til begge i `darkHeroPages`-listen
- Legg til begge i `sitemap-landing.xml` (generateLandingSitemap)
- FB Pixel `ViewContent` på mount, `InitiateCheckout` ved CTA-klikk
- UTM-parametere propageres til `/bestill`

## Relevant files
- `client/src/pages/landing/SolklarPage.tsx` — eksisterende LP som referanse
- `client/src/pages/case-study.tsx` — Marianne-historien
- `client/src/pages/story-lene.tsx` — Lene-historien
- `client/src/components/landing/OrderSection.tsx` — eksisterende ordreskjema
- `client/src/hooks/useABTest.ts` — A/B-testing-hook
- `client/src/hooks/useEnhancedTracking.ts` — trackCTA
- `client/src/lib/fbTracking.ts` — FB Pixel-events
- `client/src/App.tsx` — rute-registrering og darkHeroPages
- `server/sitemap.ts` — generateLandingSitemap
- `attached_assets/image_1774789846206.png` — produktbilde (Ditt Produkt-flasker)
- `attached_assets/image_1774789948785.png` — Kaisa med Ditt Produkt-flaske
