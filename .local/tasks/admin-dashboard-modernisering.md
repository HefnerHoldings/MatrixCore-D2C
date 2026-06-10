# Modernisere admin-hjemskjermen

## What & Why
Hjemskjermen i admin (Nettbutikk-dashboard, rendret av `EcomKommandoSentral`) føles
i dag død og passiv når det ikke er ordrer: KPI-kortene viser «0 / —», «Det som
krever handling i dag» sier «ALT KLART», og «AI-prioritert» sier «Ingen AI-signaler».
Eieren ser et tomt skall i stedet for en proaktiv kommandobro.

Vi skal gjøre dashbordet **moderne** (sanntid uten refresh, levende visuelle signaler),
**automatisk** (AI gjør jobben i bakgrunnen og rapporterer det som er gjort),
og **proaktivt** (foreslår og forutser i stedet for å bare vise tall i etterkant).

Alle data er ekte — ingen mock-felt. Tomme states erstattes med prognose,
benchmark eller AI-genererte forslag, aldri med «—» eller «0».

## Done looks like
- Tallene på KPI-kortene tikker live uten at brukeren må refreshe siden (push, ikke polling).
- Når det er «0 ordre i dag», vises i stedet **«Forventet i dag: X ordre / Y kr»** basert på
  prognose for ukedag/sesong, samt en peker på når første ordre vanligvis kommer.
- Øverst på siden ligger en **«Morgen-brief»** generert av AI: 2–3 setninger som
  oppsummerer natten + 3 konkrete prioriteringer for dagen, med direkte handlings-knapper.
- En ny **«AI har gjort i dag»**-stripe viser bakgrunnsautomatikk som faktisk har
  kjørt (capture, refusjons-forslag, lager-bestillinger, kampanje-justeringer) med
  «angre»-knapp innen 24 t (eksisterende revert-vindu).
- KPI-kortene har **anomali-merker**: rødt punktum + tooltip når dagens verdi
  avviker > 2 standardavvik fra forventet for ukedagen.
- «AI-prioritert»-raden viser alltid minst 3 forslag ved å falle tilbake på
  proaktive innsikts-typer (prognose-avvik, lavt lager-fremover, mistenkelig
  kanal-skifte) når copilot-køen er tom.
- Kommando-paletten (⌘K) tar **naturlig språk**: «vis ordre fra Vipps siste uke»,
  «opprett kampanje 20% solbriller fredag», «hvor mange Klarna-saker venter?».
- Hjemskjermen er **personaliserbar**: eier kan dra/skjule kort og rekkefølgen
  huskes per bruker.
- Hele siden respekterer eksisterende «rødt varsel» fra Task #799 — ingen
  modernisering skjuler backend-feil.

## Out of scope
- Endringer på andre admin-hub-er enn nettbutikk-hjem (Logistikk, Kunder osv.
  får egen runde senere).
- Nye AI-modeller — vi bruker eksisterende `server/ai-copilot.ts`-suggestions,
  `server/services/income-forecast.ts` og innsikts-pipeline.
- Skifte av visuelt rammeverk (vi blir i samme NerveShell-stilen).
- Mobil-spesifikt layout (hjemskjermen er desktop-først per i dag).

## Steps
1. **Sanntid-strøm** — Bytt 60-sek polling for KPI/snapshot/aktivitet ut med
   en SSE-kanal som pusher endringer fra ordre/kasse-tabellen. Behold polling
   som fallback når SSE faller.
2. **Prognose-fyll for tomme tall** — Når dagens KPI er 0, vis prognose for
   ukedagen (bruk eksisterende income-forecast) som «forventet»-verdi i samme
   kort, med tydelig label «prognose».
3. **Morgen-brief** — Ny AI-generert oppsummering øverst på siden (`EcomKommandoSentral`),
   tekst genereres én gang pr morgen og caches i admin-modul-tabellen. Knapper
   i briefen utfører eller åpner relevant drawer.
4. **«AI har gjort i dag»-stripe** — Hent siste 24 t executed copilot-suggestions
   og vis dem som tidslinje-kort med «angre»-knapp som kaller eksisterende
   revert-endepunkt.
5. **Anomali-merker på KPI-kort** — Beregn z-score mot rolling 28-dagers snitt
   per ukedag; legg på rødt punktum + tooltip i `KpiCard` når |z| > 2.
6. **Proaktive fallback-innsikter** — Utvid `useDashboardInsights` slik at den
   alltid returnerer ≥ 3 innsikter ved å syntetisere prognose-avvik /
   lager-fremover / kanal-skifte når copilot-køen er tom.
7. **Naturlig-språk kommandopalett** — Utvid `useGlobalSearch` med en
   AI-tolknings-route som mapper fri tekst til en konkret palette-action
   (åpne drawer, opprett ressurs, naviger). Behold dagens fuzzy-søk som
   primær-treff, AI-tolkning som ekstra «forslag»-gruppe.
8. **Personaliserbar layout** — Lagre eier-preferanser
   (kort-rekkefølge, skjulte kort) i `userPreferences`-tabellen og rendre
   hjemskjermen ut fra dette. Dra/slipp via `@dnd-kit` (allerede i bundle).
9. **Verifisering** — Spec-tester for prognose-fyll, anomali-merker, naturlig
   språk-mapping og personaliserings-rekkefølge. Manuell røyk på tom-data-state.

## Relevant files
- `client/src/pages/admin/_shell/EcomKommandoSentral.tsx`
- `client/src/pages/admin/_shell/HjemskjermRouter.tsx`
- `client/src/pages/admin/_shell/AiCopilotWidget.tsx`
- `client/src/pages/admin/_shell/_shell.tsx:2447`
- `client/src/hooks/useAdminApi.ts`
- `server/ai-copilot.ts`
- `server/services/income-forecast.ts`
- `server/routes/intelligence.ts`
- `shared/schema/admin-modules.ts`
