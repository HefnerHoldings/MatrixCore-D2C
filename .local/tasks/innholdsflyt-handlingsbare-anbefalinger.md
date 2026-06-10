# Handlingsbare AI-anbefalinger på Innholds-flyt

## What & Why
«AI-innsikt — Dagens anbefalinger» (`AiInsightRow` i `InnholdsStudio.tsx`)
viser i dag observasjoner som «X elementer venter på review» — brukeren må
selv klikke seg inn og finne ut hva man gjør. Vi gjør raden proaktiv ved at
hvert kort har en **primær-handling** rett i kortet (Godkjenn / Generer /
Planlegg / Republisér), så eieren utfører riktig handling med ett klikk
uten å forlate hjemskjermen.

## Done looks like
- Hvert anbefalingskort har én tydelig primærknapp som utfører handlingen
  in-place (toast-bekreftelse), ikke bare navigerer.
- Nye anbefalingstyper med innebygde handlinger:
  - **Review-kø** → «Godkjenn topp 3 anbefalt av AI» (batch-godkjenning).
  - **Trafikktap** → «Republisér med oppfrisket ingress» (kaller refresh-pipeline).
  - **Cluster-gap** → «Generer spoke-artikkel» (legger i AI-kø).
  - **Kannibaliseringsrisiko** → «Slå sammen artikler» eller «Utsett publisering».
  - **Bilde mangler** → «Generer hero-bilde» (bruker eksisterende bilde-AI).
- Etter handling oppdateres kortet (forsvinner eller bytter til kvitterings-state
  «Gjort — angre») uten reload.
- Hver handling logges i audit-loggen med «foreslått av AI, utført av eier»
  (på linje med Task #1125).
- Anbefalingsraden viser alltid minst 3 forslag — faller tilbake på proaktive
  innsikts-typer (cluster-gap, manglende bilder) når review/AI-kø er tom.
- Sekundærknapp «Vis detaljer» åpner relevant drawer for de som vil se mer
  før de utfører.

## Out of scope
- Selve audit-logg-visningen (dekkes av Task #1125).
- Endringer i `AiInsightRow`-komponentens bruk i andre hub-er (kun
  Innholds-studio her).
- Nye AI-modeller — bruker eksisterende anbefalings-pipeline.

## Steps
1. **Anbefalings-API** — Utvid `/api/admin/content/insights` slik at hvert
   forslag returnerer `{ kind, primaryAction: { label, endpoint, payload },
   secondaryAction? }` i stedet for bare tekst.
2. **Nye anbefalingstyper** — Implementer i `server/services/content-insights.ts`:
   trafikktap, cluster-gap, kannibalisering, manglende hero-bilde. Hver med
   konkret handling-payload.
3. **Handling-endepunkter** — Bygg/gjenbruk endepunkter for batch-godkjenning,
   republisering, spoke-generering, artikkel-sammenslåing, hero-bilde-generering.
   Logg hver med `source: "ai-insight"`.
4. **AiInsightRow utvidelse** — Utvid komponenten med `primaryAction`-knapp
   som kaller endepunktet og oppdaterer kortet til kvitterings-state med
   «Angre» (24 t-vindu).
5. **Fallback til 3** — Sørg for at insights-pipelinen alltid produserer ≥ 3
   forslag ved å syntetisere proaktive typer når køen er tom.
6. **Verifisering** — Spec for hver handling-payload, manuell røyk for hver
   kort-type fra tom-state til utført-state.

## Relevant files
- `client/src/pages/admin/_shell/InnholdsStudio.tsx:103-145`
- `client/src/pages/admin/_shell/_shell.tsx:2624-2688`
- `server/routes/content.ts`
- `server/services/content-insights.ts`
- `server/ai-copilot.ts`
- `shared/schema.ts`
