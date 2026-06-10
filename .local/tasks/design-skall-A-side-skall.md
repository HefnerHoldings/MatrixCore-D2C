# Side-skall: standardiserte tom-skinn-versjoner av alle storefront-sider

## Mål
Hver side i `artifacts/storefront-template/src/pages/` skal ha tydelige design-slots med stiplet ramme + label i preview-modus, slik at en vibe-coder umiddelbart ser hva som må designes.

## Omfang (sider)
1. `Home.tsx` (eksisterer — utvid med slot-markering)
2. `Product.tsx` (eksisterer — utvid)
3. `Category.tsx` (eksisterer — utvid)
4. `Checkout.tsx` (eksisterer — utvid)
5. `Portal.tsx` (eksisterer — utvid)
6. `Takk.tsx` (eksisterer — utvid)
7. `Vilkar.tsx` (eksisterer — utvid; statisk)
8. `Quiz.tsx` (NY — quiz-flyt med 3-7 steg, lagrer svar mot kunde)
9. `Landing.tsx` (NY — generisk kampanje-landingsside, separat fra Home)
10. `OmOss.tsx` + `Kontakt.tsx` (NYE — statiske skall)

## Design-slot-mønster
- Hvert slot er en React-komponent `<DesignSlot id="hero" label="Hero-banner" />` som:
  - I `import.meta.env.DEV` eller når `?design=1` er i URL: rendrer stiplet ramme + label.
  - Ellers: rendrer faktisk innhold fra `front_conversion_config` eller fallback "tom-skinn".
- Hver slot har `data-design-slot="<id>"` og `data-design-status="placeholder|configured"` som DOM-attributt så Designer-oversikten (Task C) kan plukke dem opp via en lett HTML-parse.

## Preview-modus
- `?design=1` i URL aktiverer:
  - Stiplet ramme + label på alle slots.
  - En liten checklist øverst på siden: "Du må designe: hero (placeholder), USP-stripe (placeholder), produkt-grid (konfigurert ✓), footer (placeholder)".
  - Antall designet vs totalt synlig i headeren.

## Acceptance
- Alle 10 sider rendrer uten feil i `hello-front` (både med og uten `?design=1`).
- Alle slots eksponerer riktig `data-design-slot` og `data-design-status`.
- Quiz-flyt persisterer svar via nytt endepunkt `POST /api/storefront/v1/quiz/answers` (gated på ny feature `quiz`).
- 9 nye/oppdaterte vitest-tester i `artifacts/storefront-template`.
- Hello-front contract smoke fortsatt grønn.

## Out of scope
- Faktisk design av blokkene (kommer i Task B).
- Designer-oversikt-admin-side (Task C).
- Drag-and-drop-editor (LandingsBygger eksisterer allerede).

## Filer som røres
- `artifacts/storefront-template/src/pages/*.tsx` (eksisterende + nye)
- `artifacts/storefront-template/src/components/DesignSlot.tsx` (NY)
- `artifacts/storefront-template/src/components/DesignChecklistOverlay.tsx` (NY)
- `shared/contracts/storefront-v1.ts` (quiz-skjema)
- `server/routes/storefront-v1.ts` (quiz-endepunkt)
- `shared/schema/admin-modules.ts` (quiz_answers-tabell)
