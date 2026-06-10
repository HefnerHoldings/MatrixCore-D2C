# Slå sammen Innhold og Produksjon til én fane

## What & Why
Admin-panelet har to separate faner for innholdsarbeid — "Innhold" (artikkelbibliotek, kalender, sider) og "Produksjon" (pipeline, planer, strategi, AI-minne, oppsett). Disse viser overlappende data (begge har kalendervisning, begge henter artikler), og oppdelingen er forvirrende for brukeren. Målet er å slå dem sammen til én fane "Innhold" med alle sub-faner samlet.

## Done looks like
- Én sidebar-meny-item "Innhold" som åpner en samlet innholdsfane
- Sub-navigasjon med: Artikler | Pipeline | Kalender | Planer | Strategi | AI-minne | Sider | Oppsett
- "Kalender"-fanen kombinerer publiserte/planlagte artikler (fra ContentCalendar) og pipeline-proposals (fra CalendarView) i én samlet kalendervisning
- Pipeline-fanen beholder sin nåværende kalender-underfane som en del av pipeline-visningen (inbox/søkeord), men den separate kalender-sub-fanen viser den samlede oversikten
- Sidebar-item "Produksjon" fjernes helt
- Alle eksisterende navigasjonslenker (onNavigateToPipeline, tab-routes) oppdateres
- Ingen funksjonalitet mister — alt fra begge faner er tilgjengelig fra det nye samlede grensesnittet

## Out of scope
- Redesign av Pipeline-komponenten internt (den beholder sin inbox/søkeord/kalender-veksling)
- Redesign av artikkel-tabellen eller -filtrene
- Endringer i backend-API-ene

## Tasks
1. **Utvid InnholdTab med alle sub-faner** — Legg til Pipeline, Planer, Strategi, AI-minne og Oppsett som sub-faner i InnholdTab ved å integrere de relevante komponentene fra ContentWorkspace.
2. **Slå sammen kalendervisningene** — Kombiner ContentCalendar (artikler med publishedAt/scheduledAt) og pipeline CalendarView (proposals med scheduledDate) i én samlet kalender-sub-fane. Bruk farger/ikoner for å skille artikler fra proposals.
3. **Fjern Produksjon fra sidebar** — Fjern "produksjon" fra sidebar-navigasjon og tab-typer i admin/index.tsx. Oppdater alle navigasjonsreferanser (onNavigateToPipeline, tab-routes) til å peke på riktig sub-fane innenfor Innhold.
4. **Oppdater Kaptein-chat og andre referanser** — Sørg for at Kaptein-chatten og eventuelle andre komponenter som refererer til "produksjon"-fanen oppdateres til den nye strukturen.

## Relevant files
- `client/src/pages/admin/index.tsx`
- `client/src/components/admin/InnholdTab.tsx`
- `client/src/components/admin/ContentWorkspace.tsx`
- `client/src/components/ContentPipeline.tsx:1312-1500`
- `client/src/components/ContentCalendar.tsx`
