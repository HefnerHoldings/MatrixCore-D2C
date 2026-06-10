# Blokk-skall: tom-skinn-versjoner av alle gjenbrukbare blokker i mockup-sandbox

## Mål
Hver gjenbrukbare storefront-blokk skal ha en standard "tom-skinn"-variant tilgjengelig som egen URL i `artifacts/mockup-sandbox`. Designeren jobber én blokk om gangen uten å starte hele butikken.

## Omfang (blokker)
1. `HeroBlokk` (3 varianter: video, bilde, tekst-tung)
2. `USPStripe` (gratis frakt, garanti, support)
3. `ProduktGrid` (4-opp, 3-opp, karusell)
4. `BundleBlokk`
5. `KategoriKort`
6. `SegmentHero` (anonym / returnerende / abonnent)
7. `AnmeldelsesStripe` (siste 3 anmeldelser)
8. `FAQTrekkspill`
9. `LojalitetsWidget`
10. `ExitIntentOverlay`
11. `CookieBanner`
12. `Footer`
13. `MegaMeny` + `MobilMeny`
14. `QuizSteg`
15. `KvitteringsBlokk` (Takk-side)

## Mønster
- Hver blokk har en eksport `<BlokkNavn variant="placeholder" />` som rendrer en standardisert tom-skinn-versjon med stiplet ramme + label "Bytt ut: <feltnavn>".
- Hver blokk har minst én egen rute under `artifacts/mockup-sandbox/src/preview/`:
  - `/preview/hero/video`, `/preview/hero/bilde`, `/preview/hero/tekst`
  - `/preview/produkt-grid/4-opp`, osv.
- Hver blokk eksporteres også i `artifacts/storefront-template/src/components/` for bruk fra sider (Task A).
- Ingen ekstern API-kall i `placeholder`-variant — kun statiske demo-data så previewen alltid fungerer.

## Index-side
- `artifacts/mockup-sandbox/src/preview/index.tsx` — auto-generert grid med thumbnail + lenke til hver preview-URL. Brukes både av designere og av Designer-oversikten (Task C) som iframe-galleri.

## Acceptance
- Alle 15 blokker har minst én preview-URL som rendrer uten feil.
- Mockup-sandbox-workflow starter rent.
- Index-side viser alle preview-rutene gruppert per blokk.
- Eksisterende `hello-front` rendrer fortsatt med blokkene (regresjons-sjekk).
- 15 nye vitest-snapshot-tester (én per blokk) som verifiserer placeholder-DOM.

## Out of scope
- Faktisk visuell design — kun nøytralt "tom-skinn".
- Side-skall (Task A).
- Designer-oversikt-admin-side (Task C).

## Filer som røres
- `artifacts/storefront-template/src/components/blocks/*.tsx` (NY mappe, 15 filer)
- `artifacts/mockup-sandbox/src/preview/*.tsx` (NYE ruter)
- `artifacts/mockup-sandbox/src/preview/index.tsx` (NY)
