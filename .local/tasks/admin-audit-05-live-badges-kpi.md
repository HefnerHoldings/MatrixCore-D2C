# Live sidebar-badges og dashbord-KPI

## What & Why
Sidebar viser i dag tjue+ hardkodede tellere som later som de er live:
Abonnementer 312, Sync-logg 1248, Annonser 87, Innholds-automatikk 8,
Kundeservice-innboks 18, Ordre 24, Refusjoner 3, Svindel 6, Gavekort 124,
Lager 2, Anmeldelser 7, Returer 7, Artikler 142, Sider 28, Generering-kø
14, Til-review 12, Kampanjer 14, Studio 12, E-post-flows 8, Butikker 4,
Landingssider 4. I tillegg har `FakturaAbo`, `OrdreDetalj` og `Lager`
hardkodede dashbord-tall ("Enterprise", "kr 18 400", "42 % margin",
"0/1 sync"). Operative beslutninger fattes på fake tall.

## Done looks like
- Ett endepunkt `/api/admin/sidebar-counts` returnerer alle telle-verdier
  i én forespørsel (under 200 ms p95)
- Tellerne er gruppert per hub og kun de relevante hentes per visning
- Sidebar viser "—" mens lasting pågår, faktiske tall etter, og rødt
  punktum hvis kallet feiler
- `FakturaAbo` viser ekte plan + neste fakturadato fra DB
- `OrdreDetalj` regner ut margin fra produkt-cost vs ordre-revenue
- `Lager` viser ekte WooCommerce-sync-status fra `sync_events`-tabellen
- Cache-invalideringer: badges revalideres når mutasjoner skjer i
  relevante hub (f.eks. ny ordre invaliderer ordre+abo+gavekort)

## Out of scope
- Real-time push (bruker polling hvert 60s, ikke websockets)
- Personalisering per admin-bruker av hvilke badges som vises

## Steps
1. **Bygg samlet teller-endepunkt** — `/api/admin/sidebar-counts` kjører
   alle COUNT-queries parallellt med `Promise.all`. Returnerer objekt
   gruppert per hub: `{nettbutikk: {ordre, abo, ...}, innhold: {...}, ...}`.
2. **Fjern hardkodede badge-verdier** — Erstatt alle `badge: 312` osv.
   i `_shell.tsx`-nav-helpers med variabler fra hook
   `useSidebarCounts(hub)`.
3. **Robust feil- og lastestate** — Vis "—" mens lasting, rødt punktum
   ved feil. Polling: 60s når sidebar er synlig, pause når tab er
   bakgrunn.
4. **Live KPI-er i tre konkrete sider** — `FakturaAbo`, `OrdreDetalj`
   og `Lager` får små `useQuery`-kall til eksisterende endepunkter
   (subscriptions, products, sync_events). Erstatt hardkodede strenger.
5. **Cache-invalidering ved mutasjoner** — Ved opprettelse/endring av
   ordre/abo/produkt: invalidér `["sidebar-counts"]`-key.

## Relevant files
- `client/src/pages/admin/_shell/_shell.tsx:72-262`
- `client/src/pages/admin/_shell/FakturaAbo.tsx:104-107`
- `client/src/pages/admin/_shell/OrdreDetalj.tsx:45-47`
- `client/src/pages/admin/_shell/Lager.tsx:80`
- `server/routes/intelligence.ts`
- `shared/schema.ts`
