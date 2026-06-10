---
title: Klarere skille mellom Produksjon og Innhold
---
# Klarere skille mellom Produksjon og Innhold

## What & Why
Admin-panelet har to faner — "Innhold" og "Produksjon" — men grensene mellom dem er uklare. Begge viser artikler, begge har kalender, og utkast dukker opp i Innhold der de egentlig hører til produksjonsprosessen. Målet er å gi fanene tydelige roller:

- **Produksjon** = alt som er under arbeid. Pipeline (idé → struktur → skriving → review), søkeord, planer, strategi, AI-minne, oppsett, og alle artikler som ennå ikke er publisert (utkast/review).
- **Innhold** = ferdig innhold. Publiserte artikler, kalender over publisert/planlagt, statiske sider, og innholdsytelse (views, SEO-score, inntekt).

## Done looks like
- **Innhold-fanen** viser kun artikler med status "published" (og eventuelt "scheduled"). Utkast og arkiverte artikler vises ikke her. Tittelen og konteksten gjenspeiler "ditt publiserte innhold". Sub-faner: Artikler | Kalender | Sider.
- **Produksjon-fanen** viser pipeline-prosessen pluss en oversikt over utkast/upubliserte artikler som er under arbeid. Sub-faner: Pipeline | Utkast | Planer | Strategi | AI-minne | Oppsett. Utkast-sub-fanen viser artikler med status "draft"/"review" med redigerings- og publiseringshandlinger.
- "La AI skrive"-knappen i Innhold fjernes (den hører til Produksjon). "Skriv selv"-knappen er i Produksjon sin Utkast-fane.
- Kalendervisningen i Innhold viser kun publiserte/schedulerte artikler. Pipeline-kalenderen i Produksjon viser proposals under arbeid.
- Statusfilteret i Innhold-tabellen fjernes eller reduseres til "publisert"/"planlagt". Draft-filter flyttes til Produksjon.
- Navigasjonslenker mellom fanene oppdateres (f.eks. "Gå til Produksjon" fra Innhold når man vil lage nytt).

## Out of scope
- Redesign av Pipeline-komponenten internt
- Backend-API-endringer (filtreringen skjer i frontend)
- Endringer i artikkel-editoren (ArticleStudio)

## Tasks
1. **Filtrér Innhold-fanen til kun publisert innhold** — Innhold sin artikkel-tabell viser kun published/scheduled artikler. Fjern draft/archived fra visningen. Fjern "La AI skrive"-knappen. Oppdater statusfilter og tomme-tilstander.
2. **Legg til Utkast-sub-fane i Produksjon** — Ny sub-fane "Utkast" i ContentWorkspace som viser artikler med status draft/review. Inkluder rediger/publiser/slett-handlinger og "Skriv selv"-knapp for manuelle artikler.
3. **Rydd opp i kalenderoverlapp** — Innhold-kalenderen viser kun publiserte/planlagte artikler. Pipeline-kalenderen forblir uendret (viser proposals).
4. **Oppdater navigasjon og kontekst** — Oppdater titler, tomt-tilstand-tekster og kryss-navigasjon mellom fanene slik at rollene er tydelige.

## Relevant files
- `client/src/pages/admin/index.tsx`
- `client/src/components/admin/InnholdTab.tsx`
- `client/src/components/admin/ContentWorkspace.tsx`
- `client/src/components/ContentPipeline.tsx`
- `client/src/components/ContentCalendar.tsx`