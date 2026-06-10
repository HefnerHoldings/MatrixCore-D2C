# Designregel-opprydding i admin

## What & Why
Admin-panelet (MatrixCORE) har etablerte designregler: ingen rounded-xl/lg/2xl/full, ingen shadows, kun stone-palett + gull (#D4AF37). Men nesten alle admin-komponenter bryter disse reglene fordi de bruker standard shadcn UI-defaults og Tailwind-klasser. Dette skaper visuell inkonsistens og undergraver det profesjonelle, flate designet.

## Done looks like
- Alle shadcn UI base-komponenter (card, button, input, select, dialog, dropdown) i `client/src/components/ui/` bruker `rounded-none` eller `rounded-sm` (maks) og ingen `shadow-*`
- Alle admin-komponenter bruker kun stone-palett (#D4AF37 gull, stone-50 til stone-900, #1C1C1C/#0C0C0C for Orb/notifikasjoner) — ingen blue, purple, violet, pink, indigo klasser
- Status-indikatorer (aktiv/inaktiv/pause) bruker stone + gull — ikke emerald/amber/red
- Runde progressbarer og statusdotter bruker `rounded-full` KUN der det er geometrisk nødvendig (sirkler), ikke for kort eller knapper
- Login-side kan beholde noe visuell eleganse, men uten rounded-2xl
- Offentlige (public-facing) sider er IKKE berørt — kun admin-komponenter

## Out of scope
- Redesign av hele admin-layouten eller navigasjon
- Endringer i public-facing sider (butikk, magasin, anmeldelser)
- Endringer i OrbWidget (tillatt å bruke #1C1C1C)
- Funksjonsendringer — kun visuell opprydding

## Tasks
1. **Oppdater shadcn UI base-komponenter** — Endre `client/src/components/ui/card.tsx`, `button.tsx`, `input.tsx`, `select.tsx`, `dialog.tsx`, `dropdown-menu.tsx` til å bruke `rounded-none` og fjerne `shadow-*`.
2. **Fiks rounding i admin-sider** — Søk etter og erstatt `rounded-lg`, `rounded-xl`, `rounded-2xl` med `rounded-none` eller fjern dem i alle filer under `client/src/components/admin/` og `client/src/pages/admin/`.
3. **Fiks shadows i admin** — Fjern `shadow-sm`, `shadow-md`, `shadow-lg` fra admin-komponenter (dropdowns, navigasjon, kort).
4. **Fiks farge-palett** — Erstatt `blue-`, `purple-`, `violet-`, `pink-`, `indigo-` klasser med stone-ekvivalenter eller gull for aktive/spesielle tilstander. Behold emerald/amber kun der det er rent funksjonelt nødvendig (f.eks. feilmeldinger kan bruke stone-600 i stedet for red).
5. **Verifiser visuelt** — Sjekk at dashboard, salg, innhold, marketing, og system-seksjonene ser korrekte ut etter endringene.

## Relevant files
- `client/src/components/ui/card.tsx`
- `client/src/components/ui/button.tsx`
- `client/src/components/ui/input.tsx`
- `client/src/components/ui/select.tsx`
- `client/src/components/ui/dialog.tsx`
- `client/src/components/ui/dropdown-menu.tsx`
- `client/src/components/admin/AutopilotReviewQueue.tsx`
- `client/src/components/admin/AutopilotDashboardWidget.tsx`
- `client/src/components/admin/AiMemoryTab.tsx`
- `client/src/components/admin/CustomersTab.tsx`
- `client/src/components/admin/KampanjerDashboard.tsx`
- `client/src/components/admin/KreativIntelligensTab.tsx`
- `client/src/components/admin/OrdersTab.tsx`
- `client/src/components/admin/ABTestingTab.tsx`
- `client/src/components/admin/CommandChat.tsx`
- `client/src/pages/admin/index.tsx`
- `client/src/pages/admin/login.tsx`
- `client/src/pages/admin/ArticleStudio-editor.tsx`
