# Forbedrings-motor (forslag fra siste kjøringer)

## What & Why

Når kjørings-rapporten først er på plass (utvidede `schedule_runs`), kan vi automatisk produsere konkrete, deterministiske forslag til neste kjøring: "bilde-kvalitet falt på 1 artikkel — øk variant-antallet fra 3 til 5", "du redigerte introen manuelt på 2 av 3 artikler — lagre tonen som AI-regel", "cluster X mangler spokes — prioriter spoke-artikler". Forslagene blir senere brukt av wizarden i steg 3, men eksponeres her som et eget endepunkt slik at de kan testes og evt. brukes andre steder.

Forslag som handler om regler skrives til `ai_feedback_rules` med `sourceType="run_suggestion"` og `sourceId=<schedule_run.id>`, slik at AI-minne-fanen kan vise hvor regelen kom fra.

## Sannhets­kilder

- **`schedule_runs`** (med aggregat-feltene fra forrige oppgave): input til forslagsmotoren.
- **`ai_feedback_rules`**: leses for å unngå å foreslå regler som allerede finnes; skrives kun via godkjente forslag.
- **`topic_clusters`**: leses for cluster-dekningsforslag.
- **`pipeline_settings`**: leses for terskler (f.eks. nåværende `image_variant_count`).
- Forslags-utfall lagres på `schedule_runs.suggestions_generated` (alle som ble vist) og `suggestions_accepted` (de som ble huket av).

## Done looks like

- En server-funksjon `computeRunSuggestions({ lastN, contextMode })` returnerer 0–4 forslags-objekter `{ type, label, autoChecked, payload }` basert på siste 1–3 kjøringer. Reglene er deterministiske og dokumenterte i koden (terskler som konstanter).
- Endepunkt `GET /api/admin/automation/suggestions?mode=weekly|campaign|single&context=<id?>` returnerer forslags-listen.
- Endepunkt `POST /api/admin/automation/suggestions/accept` tar imot et sett aksepterte forslag og en `scheduleRunId`, og:
  - For regel-forslag: oppretter ny rad i `ai_feedback_rules` med `sourceType="run_suggestion"` og `sourceId=<scheduleRunId>`.
  - For konfig-forslag (f.eks. "bump variants til 5"): returnerer en oppdatert `settings_snapshot` som kalleren kan bruke ved neste kjøringsstart.
  - Skriver hele aksept-settet til `schedule_runs.suggestions_accepted` for sporbarhet.
- AI-minne-fanen (`AiMemoryTab.tsx`) viser en "Fra kjøring #X"-badge på rader med `sourceType="run_suggestion"`, og badgen lenker til "Siste kjøring"-kortet.
- Forslagsmotoren har enhetstester for de tre kjerne-reglene (bilde-kvalitet, manuell redigering, cluster-gap).

## Out of scope

- Ingen wizard-UI som faktisk presenterer forslagene for brukeren — det skjer i neste oppgave.
- Ingen ML/LLM-baserte forslag — kun deterministiske regler i denne omgang.
- Ingen automatisk anvendelse av forslag uten brukerens godkjenning.

## Steps

1. **Forslags-funksjon** — Bygg `computeRunSuggestions` (ny fil under `server/services/automation/`) som tar siste N `schedule_runs`, aktive `ai_feedback_rules` og cluster-dekning, og returnerer en liste forslag. Hver forslag-type implementeres som en ren funksjon som tar inn rapport-aggregat og returnerer `null` eller et forslag-objekt. Start med tre regler: lav `image_quality_avg`, høy `manual_edits_count` på samme segment, manglende spoke-dekning i et cluster.

2. **Endepunkter** — Eksponer `GET /api/admin/automation/suggestions` og `POST /api/admin/automation/suggestions/accept` i `server/routes/`. Validér input med Zod.

3. **AI-minne-badge** — I `AiMemoryTab.tsx`: vis "Fra kjøring #X"-badge på rader med `sourceType="run_suggestion"`. Klikk lenker til Autopilot Oversikt med "Siste kjøring"-kortet i fokus (anker eller scroll).

4. **Tester** — Enhetstester for de tre kjerne-reglene som bekrefter at de utløses ved riktige terskler og ikke ellers.

## Relevant files

- `shared/schema/content.ts`
- `server/storage.ts`
- `server/routes/blueprints.ts`
- `client/src/components/admin/AiMemoryTab.tsx`
- `client/src/components/admin/AutopilotSeksjon.tsx`
