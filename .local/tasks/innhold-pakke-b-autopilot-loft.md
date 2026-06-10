# Innhold/SEO Pakke B — Autopilot-løft

## What & Why
Autopilot kjører nattlige looper, finner topic gaps og genererer innholds-utkast — men operatøren må fortsatt manuelt grave i resultatene for å forstå hva som har skjedd og hva som bør gjøres. Denne pakken gjør Autopilot-flyten levende og handlingsbar: ett klikk fra forslag til handling, sanntids-pulsband, neste-24-timer-tidslinje og to klare moduser (AI-først vs menneske-først).

## Done looks like
- Hver Autopilot-anbefaling på dashbordet har en primær-knapp som utfører handlingen direkte ("Publiser utkast", "Lag artikkel om dette gapet", "Avvis forslag")
- "Live pulsband" øverst på Innholds-studio viser sanntids-aktivitet (ny artikkel generert, kvalitets-score endret, publisert) som en horisontal stripe med fargede prikker
- "Neste 24 timer"-tidslinje viser planlagte publiseringer, AI-jobber og review-frister på en tidsakse
- Operatøren kan velge "AI-først" (Autopilot publiserer automatisk over kvalitets-terskel, menneske ser kun avvik) eller "Menneske-først" (alt går til review-kø) — valget er per innholds-pipeline

## Out of scope
- Multi-bruker arbeidsflyt med roller (designer, redaktør, godkjenner) — egen oppgave
- Pipeline-bygger med drag-and-drop (eksisterer allerede i annen form)
- AI-modell-bytting per pipeline

## Steps
1. **Handlingsbare anbefalinger** — Konverter alle Autopilot-anbefalinger til ett-klikks-handlinger med tydelig bekreftelse. Følg `.local/tasks/innholdsflyt-handlingsbare-anbefalinger.md`.
2. **Live pulsband** — Bygg sanntids-aktivitets-stripe over Innholds-studio-headeren. Følg `.local/tasks/innholdsflyt-live-pulsband.md`.
3. **Neste-24t-tidslinje** — Visualiser kommende publiseringer og jobber. Følg `.local/tasks/innholdsflyt-neste-24t-tidslinje.md`.
4. **Dual-mode** — Implementer AI-først vs menneske-først per pipeline. Følg `.local/tasks/innholdsproduksjon-dual-mode.md`.
5. **Tester** — End-to-end-tester for hver ny flyt, og en røyk-test som verifiserer at en ny pipeline kan settes opp i begge modus.

## Relevant files
- `client/src/pages/admin/_shell/InnholdsAutomatikk.tsx`
- `client/src/pages/admin/_shell/InnholdsStudio.tsx`
- `client/src/pages/admin/_shell/innholds-studio/`
- `client/src/pages/admin/_shell/innholds-studio/AiTodayStripe.tsx`
- `client/src/pages/admin/_shell/innholds-studio/Next24Timeline.tsx`
- `client/src/pages/admin/_shell/innholds-studio/PipelineStages.tsx`
- `client/src/pages/admin/_shell/innholds-studio/EditorialBriefCard.tsx`
- `client/src/pages/admin/_shell/innholds-studio/TopicGapsCard.tsx`
- `server/storage/content.ts`
- `.local/tasks/innholdsflyt-handlingsbare-anbefalinger.md`
- `.local/tasks/innholdsflyt-live-pulsband.md`
- `.local/tasks/innholdsflyt-neste-24t-tidslinje.md`
- `.local/tasks/innholdsproduksjon-dual-mode.md`
- `.local/tasks/innholdsflyt-ai-ko-autofyll.md`
