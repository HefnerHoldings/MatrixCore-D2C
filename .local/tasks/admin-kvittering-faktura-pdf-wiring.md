# Wire kvittering- og fakturaPDF-mockups til ordre/faktura-flyten

## What & Why

Admin-shellen har to ferdige fullskjerm-mockups som er orphaned i dag — de finnes som `.tsx`-filer men ingen knapp i admin åpner dem:

- `KvitteringMal.tsx` — termisk kvitterings-utskrift (320px bred, RT-10847)
- `FakturaPdfMal.tsx` — A4-faktura PDF-visning (faktura 2026-1248)

Begge er allerede tilgjengelige via den dynamiske ruten `/admin/p/:component` (Page.tsx glob-importerer hele `admin-nerve-variants/`-mappa), men ingenting i ordre- eller faktura-flyten lenker til dem. Samtidig viser eksisterende sider ubundne knapper:

- `OrdreDetalj.tsx` har "Print kvittering ▤" som passive header-knapp.
- `FakturaDetaljDrawer.tsx` har "↧ PDF" i drawer-footeren som passive knapp.
- `OrdreDetaljDrawer.tsx` har ingen kvittering/faktura-snarvei i det hele tatt.

Resultatet: brukeren ser knappen, klikker — ingenting skjer. Det føles ødelagt, og to ferdige mockups ligger og ruster.

## Done looks like

- Klikk på "Print kvittering" i ordre-detalj (både full side og drawer) åpner `KvitteringMal` med korrekt ordre-id i toppen og i kvitterings-headeren.
- Klikk på "↧ PDF" i faktura-drawer åpner `FakturaPdfMal` med korrekt faktura-nr i toppen og i faktura-headeren.
- "Lukk"-knappen øverst i begge mockups går tilbake til der brukeren kom fra (history-back, fallback til respektive listeside).
- Ordre-drawer har en ny "Vis kvittering"-snarvei i sin footer/handlingsrad.
- Begge mockups leser id/nr fra URL-querystring (`?ordre=`/`?nr=`) og viser dem dynamisk istedenfor hardkodet RT-10847 / 2026-1248. Standardverdiene beholdes som fallback når parametren mangler.
- Begge mockups scroller korrekt inni `/admin/p/:component`-rammen — hele faktura-arket (~900px) skal være lesbart selv på 720px viewport.

## Out of scope

- Faktisk PDF-generering eller -nedlasting ("Last ned"/"Skriv ut" forblir passive demo-knapper).
- Faktisk e-post-utsending fra "Send via e-post"-knappen i FakturaPdfMal.
- Endring av selve mockup-designet (kvittering/faktura-utseendet beholdes uendret).
- Wiring av kvittering/faktura til bakgrunnsdata (rader/beløp forblir mock — kun id/nr leses fra URL).
- Hub-aware command palette (#133) og global cmd+K (#134) — separate tasks.

## Steps

1. **Dynamisk id/nr i mockups** — `KvitteringMal` leser `?ordre=` fra URL via wouters `useSearch`-hook (samme mønster som `KundeDetalj` og `MarkedsPlassen`); `FakturaPdfMal` leser `?nr=`. Begge oppdaterer to steder: header-stripa øverst (filnavn-tekst og "ordre-id"-tekst) og inni selve papir-mockupen. Behold eksisterende verdier som default når param mangler.

2. **Lukk-knapp wiring** — "Lukk"-knappen i begge mockups kalles `window.history.back()` med fallback til `/admin/p/Ordre` (kvittering) og `/admin/p/FakturaAbo` (faktura) via wouters `useLocation`.

3. **Trigger-knapper i ordre-flyten** — "Print kvittering ▤" i `OrdreDetalj.tsx` (header-action) wrappes i wouter `<Link href="/admin/p/KvitteringMal?ordre=RT-10847">`. I `OrdreDetaljDrawerOverlay` legges det til en ny `<Link>`-knapp i drawer-footeren (ved siden av "Lukk-footer"-knappen) som åpner kvitterings-mockupen for `r.id`.

4. **Trigger-knapp i faktura-drawer** — "↧ PDF"-knappen i `FakturaDetaljDrawer.tsx` (linje 90) wrappes i `<Link href="/admin/p/FakturaPdfMal?nr={r.nr}">`.

5. **Page.tsx scroll-fix** — Wrapper-en i `Page.tsx` (`h-screen overflow-hidden`) klipper innhold som er høyere enn viewport. Endre til `min-h-screen` (eller la wrapperen beholde `h-screen` men la ytre `<div>` rundt komponenten få `overflow-y-auto`) slik at faktura-arket på 900px+ er fullt scrollbart. Verifiser at NerveShell-baserte sider fortsatt scroller korrekt internt etter endringen.

6. **Skjul "↶ tilbake"-floater for fullscreen-mockups** — Den globale `↶ tilbake`-knappen i `Page.tsx` (fixed bottom-right z-60) overlapper visuelt med "Lukk"-knappen i KvitteringMal/FakturaPdfMal som ligger øverst til høyre. Skjul floateren for en kort allowlist `["KvitteringMal", "FakturaPdfMal"]` siden disse mockupene har sin egen lukke-knapp.

## Relevant files

- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/KvitteringMal.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/FakturaPdfMal.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/OrdreDetalj.tsx:23-41`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/OrdreDetaljDrawer.tsx:318-322,670-685`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/FakturaDetaljDrawer.tsx:48-95`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/KundeDetalj.tsx:1-70`
- `client/src/pages/admin/Page.tsx`
