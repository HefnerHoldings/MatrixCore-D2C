# Live pulsbånd på Innholds-flyt

## What & Why
Toppen av Innholds-studio (`InnholdsStudio.tsx`) viser i dag fire statiske
KPI-kort («ARTIKLER TOTALT», «PUBLISERT», «VENTER REVIEW», «I AI-KØ») som ser
døde ut når tallene står stille — og «—» under lasting. Vi gjør seksjonen
moderne ved å erstatte de fire kortene med ett kompakt **pulsbånd** som viser
status, fart (artikler/dag) og helse i én linje, sanntidsoppdatert via
push i stedet for refresh, med skeleton-states i stedet for «—».

## Done looks like
- Øverst på Innholds-flyten ligger et pulsbånd som i én rad viser:
  totalt-antall, publisert-i-dag, utkast-trend, review-kø og AI-kø-aktivitet,
  hver med en mikro-sparkline for siste 14 dager.
- Tallene tikker live uten at brukeren må refreshe (SSE/websocket fra
  artikkel-tabellen, polling-fallback).
- Når et tall endres, lyser cellen kort opp med en myk highlight (≤ 600 ms)
  så brukeren ser hva som beveget seg.
- Under lasting vises shimmer-skeletons i samme dimensjon som tallene —
  ingen «—» eller hopp i layout.
- De fire gamle `KpiCard`-ene fjernes til fordel for pulsbåndet, men hvert
  segment er fortsatt klikkbart og navigerer til samme undersider som før.
- Pulsbåndet respekterer eksisterende fargesystem (`ACCENTS.violet`) og
  passer inn i NerveShell uten ny avhengighet.

## Out of scope
- Endringer i andre seksjoner enn topp-pulsbåndet (pipeline-strip,
  Innholds-pipeline-kort osv. er urørt).
- Ny mobil-layout (desktop-først, samme bredde-antakelser som i dag).
- Endringer i `KpiCard` for andre hub-er — komponenten beholdes for resten av
  admin.

## Steps
1. **Sparkline-data** — Utvid `useContentStats`/`useContentVolume` slik at de
   returnerer 14-dagers daglig serie pr metrikk (totalt, publisert, utkast,
   review, AI-kø). Bruk eksisterende artikkel-historikk fra databasen.
2. **PulseBand-komponent** — Bygg ny komponent som rendrer fem segmenter på
   en rad, hver med label, stort tall, sparkline og klikk-handler. Skeleton
   shimmer mens data lastes, soft highlight når verdi endres.
3. **Live push** — Etabler SSE-kanal fra serveren som pusher endringer i
   artikkel-status. Wrap i en hook `useContentStatsLive` som faller tilbake
   til polling hvis SSE feiler. Gjenbruk eksisterende auth.
4. **Bytte ut KPI-rad** — Erstatt `<div className="grid grid-cols-4 gap-4">`
   med fire `KpiCard` med `<PulseBand />` i `InnholdsStudio.tsx`. Behold
   `data-testid`-konvensjonen (`pulse-totalt`, `pulse-publisert`, …).
5. **Verifisering** — Manuell røyk: åpne siden uten data → ser skeletons;
   publiser en artikkel i en annen fane → ser tallet tikke + highlight.

## Relevant files
- `client/src/pages/admin/_shell/InnholdsStudio.tsx:153-180`
- `client/src/pages/admin/_shell/_shell.tsx:2586-2622`
- `client/src/hooks/useAdminApi.ts`
- `server/routes/intelligence.ts`
- `shared/schema.ts`
