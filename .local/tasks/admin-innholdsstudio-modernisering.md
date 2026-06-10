# Modernisere Innholds-studio-hjemskjermen

## What & Why
Hjemskjermen i Innhold-hub-en (`InnholdsStudio.tsx`) viser i dag en statisk
oversikt: KPI-tall, en pipeline-stripe, et utkast-bord og en topp-presterende-
liste. Den gjør deg ikke smartere — den teller bare det som finnes. Eieren
spør om hvordan vi gjør den **mer moderne, mer automatisk, mer proaktiv**.

Vi skal flytte studio-en fra «liste over artikler» til «redaksjonell co-pilot
som driver flyten selv»: sanntids-oppdatering uten refresh, AI-genererte
forslag øverst, prognose i tomme states, automatisk tildeling av review,
auto-publisering av planlagte utkast, og en handling-stripe som viser hva
AI har gjort i bakgrunnen i dag.

Alle data forblir ekte (ingen mock). Tomme states erstattes med prognose,
forslag eller AI-utkast — aldri med «—».

## Done looks like
- KPI-kortene **tikker live** når en pipeline fullfører eller publisering
  går gjennom (push, ikke 30-sek polling).
- Øverst på siden ligger en **«Redaksjonell brief i dag»** generert av AI:
  hvilke utkast bør prioriteres, hvilke emner mangler dekning, hvilke
  publiserte artikler har fallende trafikk, med direkte handlings-knapper.
- En ny **«AI har gjort i dag»**-stripe viser bakgrunnsautomatikk for innhold
  siste 24 t (artikler skrevet, meta-tagger fylt, oversettelser flagget) med
  «angre»-knapp innen 24 t (eksisterende revert-vindu fra `ai-copilot.ts`).
- Når «Til review»-tabellen er tom, vises i stedet **prognose**: «Forventet
  X nye utkast denne uka basert på aktive pipelines» + en knapp for å starte
  en ny generering.
- KPI-kortet «I AI-KØ» har **anomali-merke** når køen står stille for lenge
  (rødt punktum + tooltip når oldest queued > 2× normalt) — fanger henging
  i pipelines uten at eieren må sjekke selv.
- Ny **«Emne-hull»-widget**: AI peker på søkefraser/kategorier vi mangler
  artikler for, basert på topp-presterende-data og kategori-fordelingen.
- **Auto-tildeling av review**: når et utkast blir til `in_review`, tildeles
  det automatisk neste ledige reviewer (round-robin) hvis ingen er satt
  innen 1 t. Vises som en linje i «AI har gjort i dag».
- **Auto-publisering av planlagte utkast**: en bakgrunns-jobb publiserer
  `scheduled`-artikler når `scheduledAt` er passert. Status og siste run
  vises i en liten pille på pipeline-stripa.
- Kommando-paletten (⌘K) skjønner naturlige innholds-spørsmål: «hvilke
  artikler mangler meta?», «vis utkast eldre enn 7 dager», «generer artikkel
  om X». Disse mappes til konkrete drawers/handlinger.
- Hele siden respekterer eksisterende rødt-varsel-mønster fra Task #799 —
  ingen modernisering skjuler backend-feil.

## Out of scope
- Endringer på andre admin-hub-er (Nettbutikk-hjem dekkes av Task #1135,
  øvrige hub-er får egen runde).
- Ny AI-modell eller ny generator-pipeline — vi bruker eksisterende
  `server/ai-copilot.ts` (inkludert det nye `flag_articles_for_translation`
  fra Task #769) og `useContentVolume`/`useContentTopPerformers`.
- Endringer i artikkel-editoren — kun studio-hjem.
- Mobil-spesifikt layout (desktop-først).

## Steps
1. **Sanntids-strøm for innhold-stats** — Bytt 30-sek polling i `useContentStats`
   /`useContentVolume`/`useArticles` mot SSE-kanal som pusher hendelser
   (artikkel publisert/feilet/ferdiggenerert). Behold polling som fallback.
2. **Redaksjonell brief** — Ny AI-generert oppsummering øverst i `InnholdsStudio`.
   Tekst caches per dag i admin-modul-tabellen og inkluderer 3 prioriteringer
   med klikkbare CTA-knapper.
3. **«AI har gjort i dag»-stripe** — Hent siste 24 t executed copilot-suggestions
   av innhold-typer (`flag_articles_for_translation` mfl.) og vis dem som
   tidslinje med «angre»-knapp som kaller eksisterende revert-endepunkt.
4. **Prognose-fyll i tomme states** — I «Til review» og «Topp-presterende»
   erstatt «Ingen data ennå» med prognose-tall hentet fra `contentVolume`
   + et CTA for å starte ny generering.
5. **Anomali-merke på «I AI-KØ»** — Beregn alder på eldste kø-element fra
   pipeline-runs; legg på rødt punktum + tooltip i `KpiCard` når > 2× normal.
6. **Emne-hull-widget** — Ny seksjon under «Innholds-typer» som henter
   underdekkede emner (manglende kategorier vs. konkurrent-/topp-trafikk-data).
   Foreslår tema med «Generer utkast»-knapp.
7. **Auto-tildeling av review** — Bakgrunns-jobb som tildeler `in_review`-
   artikler til neste ledige reviewer (round-robin) hvis ingen er satt etter
   1 time. Logges via samme audit-mønster som ai-copilot.
8. **Auto-publisering av planlagte utkast** — Bakgrunns-jobb som publiserer
   `scheduled`-artikler når `scheduledAt` er passert. Status og «sist OK»
   vises som pille på pipeline-stripa via `runStatusPill`.
9. **Naturlig-språk i palett** — Utvid global-search-tolkeren med innholds-
   intents («mangler meta», «utkast eldre enn N dager», «generer X»).
10. **Verifisering** — Tester for prognose-fyll, anomali-merke, auto-tildeling,
    auto-publisering og naturlig-språk-mapping. Manuell røyk på tom-data-state.

## Relevant files
- `client/src/pages/admin/_shell/InnholdsStudio.tsx`
- `client/src/pages/admin/_shell/_shell.tsx:2447`
- `client/src/pages/admin/_shell/AiCopilotWidget.tsx`
- `client/src/hooks/useAdminApi.ts`
- `server/ai-copilot.ts`
- `server/routes/intelligence.ts`
- `shared/schema/admin-modules.ts`
