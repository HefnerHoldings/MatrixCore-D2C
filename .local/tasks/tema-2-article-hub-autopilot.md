# Article Hub og Autopilot innholdsmotor

## What & Why
Article Hub og Autopilot-pipelinen mangler flere produktivitets-features og har data som forsvinner ved refresh. Denne taskens samler alt arbeidet rundt artikkel-redigering, klyngestyring, planlagte kjøringer og Autopilot-oversikt slik at innholds-redaktører kan jobbe trygt og effektivt.

## Done looks like
- Kvalitetsanalyser på artikler er persistert og overlever sideoppdatering.
- Redaktør kan be AI omskrive én enkelt seksjon i disposisjonen i stedet for hele artikkelen.
- Hver artikkel viser sine koblede kampanjer direkte i Hub-en.
- Bilder, kilder og lenker kan genereres fra Hub-fanene uten å hoppe til Studio.
- Samtidig redigering i Hub og Studio er beskyttet (lås, advarsel eller merge) — ingen tap av endringer.
- Klynger: auto-forslag for klynge-tilhørighet på eksisterende artikler, automatisk pillar-generering fra klynge, og en visuell pillar–spoke-kart-visning.
- Smart widget-anbefalinger foreslås automatisk i artikkel-redigeringen.
- Autopilot Oversikt viser aksepterte kjørings-forslag, planlagte kjøringer i pipeline-oversikten (kø + kalender), og åpner wizarden derfra.
- Forbedrings-motoren kjører automatisk etter hver kjøring; planlagte kjøringer som feiler varsler og prøves på nytt.
- AI-genererte artikler har en "human-pass" som reduserer detector-treff (uten å lyve i innhold).
- Polling pauses for overlays brukeren har scrollet forbi.

## Out of scope
- Ny Article Studio fra scratch.
- Endring av AI-prompts utover det human-pass krever.

## Steps
1. **Persistens for kvalitetsanalyser og samtidighet** — Lagre kvalitetsanalyser server-side; legg til lås/conflict-warning når Hub og Studio (eller to redaktører) jobber på samme artikkel.
2. **Inline-AI per seksjon + Hub-tab-generatorer** — Endepunkt og UI for omskriving av én seksjon; flytt bilde-/kilde-/lenke-generering inn i Hub-fanene.
3. **Kampanje-link i artikkel** — Vis koblede kampanjer i artikkelen, med navigasjon til Kampanje-Hub.
4. **Klynger** — Auto-suggest klynge for eksisterende artikler, generer pillar-artikkel fra klynge, lag visuelt pillar–spoke-kart.
5. **Widget-anbefalinger** — Bygg anbefalings-motor som foreslår widgets basert på artikkelens innhold.
6. **Autopilot-pipeline UI** — Vis aksepterte forslag på Oversikt; legg planlagte kjøringer inn i pipeline-tavle, kø og kalender; åpne wizard fra alle tre visninger.
7. **Auto-forbedring og retry** — Trigger forbedrings-motoren automatisk; bygg varsel + retry-policy for feilede planlagte kjøringer.
8. **Human-pass for AI-tekst** — Etterprosessering som varierer setningslengde/uttrykk for å redusere detector-treff.
9. **Polling-optimalisering** — Pause polling for overlays utenfor viewport.

## Relevant files
- `client/src/pages/admin/article-hub/`
- `client/src/pages/admin/autopilot/`
- `server/services/ai-prompts-store.ts`
- `server/scheduler/`

## Dekker forslag
#13, #16, #17, #18, #19, #20, #21, #43, #52, #53, #54, #56, #64, #65, #68, #122
