---
title: Konkret innholdsproduksjonsplan og pipeline-optimalisering Q2 2026
---
# Konkret innholdsproduksjonsplan Q2 2026

## What & Why
Ditt Produkt har 26 artikler (21 publisert) med svært skjev fordeling — 42% i "Solbrun uten sol". For å bygge topisk autoritet og bli sitert av AI-søkemotorer trenger vi en balansert, sesongbevisst produksjonsstrategi som dekker hele kundereisen. Målet er 50+ kvalitetsartikler innen Q2 2026 med jevn kategorifordeling og automatisert produksjonsflyt.

## Done looks like
- Pipeline-innstillingene er oppdatert med nye fokusnøkkelord, kategorifordeling, og produksjonstempo tilpasset ROI-drevet strategi
- Automatisk publiseringsplan for april, mai og juni 2026 med sesongbasert innhold
- Kategorifordelingen er balansert: maks 25% per kategori, minimum dekning i underrepresenterte kategorier
- Fokusnøkkelordene er utvidet med kommersielle long-tail søkeord som driver konvertering
- AI-genereringspromptene er oppdatert med "answer-first" format, datatatabeller, og kilde-referanser for bedre AI-siterbarhet

## Out of scope
- Manuell skriving av artikler (vi optimaliserer den automatiserte pipelinen)
- Nye kategorier (bruker eksisterende 6 kategorier)
- Endringer i artikkel-frontend/design

## Tasks

1. **Oppdater pipeline-innstillinger** — Sett artikler per uke til 4, oppdater fokusnøkkelord med 30+ strategiske long-tail termer fordelt på alle 6 kategorier (kommersielle, informasjonelle, og sammenlignings-søkeord), og sett kategorifordeling til: Hudpleie 20%, Kosttilskudd 20%, Solbrun uten sol 15%, Forskning 15%, Skjønnhet fra innsiden 15%, Livsstil 15%.

2. **Generer innholdsplaner for april, mai og juni** — Lag publiseringsplaner med sesongbevisst timing: april = vårhud + forberedelse til sommer, mai = sommerkropp + UV-beskyttelse + bruningsprep, juni = sommerhud + ferie + solbrun glød. Hver plan med 12-16 artikler, jevnt fordelt over måneden.

3. **Oppdater AI-genereringsprompt for "answer-first" format** — Endre systempromptene slik at hver artikkel starter med et direkte, konsist svar (50-80 ord) på hovedspørsmålet, inkluderer minst én proprietær datatabell, og har 3-5 eksplisitte kildehenvisninger til vitenskapelige studier.

4. **Utvid fokusnøkkelord med konverteringsrettede termer** — Legg til nøkkelord som mapper direkte til kjøpsintenjon: "betakaroten tilskudd kjøp", "beste betakaroten tabletter norge", "naturlig brunfarge tilskudd pris", "betakaroten vs selvbruning", og lignende sammenlignings- og kjøpssøkeord.

5. **Sett opp automatisk kannibaliseringssjekk** — Konfigurer pipelinen til å automatisk sjekke mot eksisterende artikler før generering, slik at nye artikler ikke overlapper med allerede publisert innhold (unngå kannibaliseringsproblem som vi allerede ser med "solbrun"-temaet).

## Relevant files
- `server/scheduler/content-jobs.ts`
- `server/anthropic.ts`
- `server/keyword-research.ts`
- `server/seo-scorer.ts`
- `shared/schema.ts:750-770`
- `client/src/components/admin/ContentWorkspace.tsx`