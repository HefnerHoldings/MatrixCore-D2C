# Samlet automatiseringswizard (4 steg)

## What & Why

Når kjørings-rapport og forbedrings-motor er på plass, samler vi de fire eksisterende inngangs­punktene ("Generer ukens artikler", "Generer ny plan", "Generer nå" pr. rad, "Blueprint") til én wizard med tre tydelige nivåer av kontroll: **Ukentlig batch**, **Kampanje-serie**, **Én artikkel**. Wizarden lever som en modal inne i Autopilot-seksjonen — ingen ny side. Eksisterende sider endres lokalt slik at hver inngang åpner samme wizard, forhåndsutfylt med riktig modus.

## Sannhets­kilder

- **`pipeline_settings`** (uendret): wizarden **leser** for forhåndsutfylling i steg 2, men skriver ikke tilbake. `ProductionWizard` eier fortsatt globale standarder.
- **`ai_feedback_rules`** (uendret): wizarden leser aktive regler og viser som badges i steg 2.
- **Forbedrings-motor**: wizardens steg 3 kaller `GET /api/admin/automation/suggestions` og bruker `POST .../accept` ved bekreftelse.
- **Generer-endepunkter** (uendret): wizardens submit kaller eksisterende `POST /api/admin/content-plan/generate-week` (weekly), `POST /api/admin/content-plan-items/:itemId/generate-now` (single og campaign — sistnevnte løkker over cluster-medlemmer).
- **`schedule_runs`** (utvidet i første oppgave): wizarden skriver `mode`, `settings_snapshot`, `cost_estimated_nok` ved kjøringsstart og `suggestions_accepted` ved bekreftelse.
- **Blueprint Editor** (uendret): wizarden deeplinker hit fra steg 2 for power users.

## Done looks like

- Én tydelig "Start automatisering"-knapp øverst i Autopilot Oversikt åpner wizarden i `weekly`-modus.
- Knappen "Generer ny plan" i `ContentPlanTab-plans.tsx` åpner samme wizard i `weekly`-modus med måned/år forhåndsvalgt.
- Rad-knappen "Generer nå" i `ContentPlanTab-plans.tsx` åpner wizarden i `single`-modus med planpunktets keyword/blueprint forhåndsvalgt.
- Den eksisterende "Generer ukens artikler"-knappen i `WeekSummary` er erstattet med "Start automatisering" som åpner wizarden.
- Wizarden har 4 steg: (1) tre store kort for modus, (2) auto-utfylt brief med `pipeline_settings`-prefill og aktive regler som badges + "Tilpass detaljert →" deeplink til `BlueprintEditor`, (3) 0–4 forhåndskryssede forslag fra forbedrings-motoren, (4) sammendrag + "Start nå" / "Planlegg til [tidspunkt]".
- Ved bekreftelse: wizarden persisterer aksepterte regel-forslag via `POST .../suggestions/accept`, skriver `schedule_runs`-rad med `settings_snapshot`/`cost_estimated_nok`/`suggestions_accepted`, og kaller riktig eksisterende generer-endepunkt. Etterpå lukkes wizarden, brukeren får en toast, og Autopilot Oversikt-kanban viser de nye radene.
- `BlueprintEditor` aksepterer en `?from=wizard&runDraftId=…` querystring og returnerer brukeren tilbake til wizarden steg 4 med oppdatert blueprint-snapshot.

## Out of scope

- Endringer i `ProductionWizard` (globale standarder) — den lever videre side om side.
- Live-progresjon-visning ut over eksisterende kanban — vi lager ikke en ny progress-side.
- A/B-test av wizardens forslag — kommer evt. senere.
- Endringer i selve generator-pipelinen.

## Endringer i eksisterende sider

| Side / komponent | Endring |
|---|---|
| `AutopilotSeksjon.tsx` | "Generer ukens artikler"-knapp i `WeekSummary` byttes med "Start automatisering" som åpner wizarden i `weekly`-modus. |
| `ContentPlanTab-plans.tsx` | "Generer ny plan"-knapp åpner wizarden i `weekly`-modus med måned/år. Rad-knappen "Generer nå" åpner wizarden i `single`-modus med rad-kontekst. |
| `BlueprintEditor.tsx` | Aksepterer `?from=wizard&runDraftId=…` og har en "Tilbake til wizard"-CTA som returnerer kontekst. |

## Steps

1. **Wizard-skall** — Bygg `AutomationWizard.tsx` som modal-dialog (samme visuelle språk som `ProductionWizard`, men separat komponent). Implementér 4-stegs-flyt med "Tilbake"/"Neste"/progress-bar. State holdes lokalt i wizarden.

2. **Steg 1 — Modus-valg** — Tre store kort: Ukentlig batch (default), Kampanje-serie (krever cluster-valg), Én artikkel (krever planpunkt-valg eller fritekst-keyword).

3. **Steg 2 — Auto-utfylt brief** — Skjema som leser `pipeline_settings` for prefill (tone, lengde, målgruppe) og viser aktive `ai_feedback_rules` som badges ("Disse reglene følges"). For `single`/`campaign`: hent foreslått keyword/cluster/sources fra eksisterende `GET /api/admin/blueprints/aggregate/:planItemId`. Vis estimert kost (basert på `pipeline_settings` + historisk snitt). "Tilpass detaljert →"-knapp åpner `BlueprintEditor` med `?from=wizard&runDraftId=…`.

4. **Steg 3 — Forslag fra forrige kjøring** — Kall `GET /api/admin/automation/suggestions?mode=…` (fra forrige oppgave). Vis hvert forslag som en checkbox med beskrivelse, `autoChecked` etter motorens anbefaling. Tomt panel (med en kort "Ingen forslag denne gangen"-melding) hvis motoren returnerer 0.

5. **Steg 4 — Bekreft og start** — Sammendrag av modus, brief og aksepterte forslag. To CTA-er: "Start nå" og "Planlegg til [tidspunkt]". Ved klikk: opprett `schedule_runs`-rad (`mode`, `settings_snapshot`, `cost_estimated_nok`, `suggestions_accepted`), kall `POST /api/admin/automation/suggestions/accept` for regel-forslagene, kall riktig eksisterende generer-endepunkt (weekly/single/campaign-løkke), lukk wizarden, vis toast.

6. **Endre eksisterende inngangs­punkter** — I `AutopilotSeksjon.tsx`: bytt `WeekSummary`-knappen med "Start automatisering". I `ContentPlanTab-plans.tsx`: la "Generer ny plan" og rad-knappen "Generer nå" åpne wizarden med riktig modus og kontekst i stedet for å trigge generering direkte.

7. **Blueprint-deeplink** — I `BlueprintEditor.tsx`: håndter `?from=wizard&runDraftId=…` og legg til "Tilbake til wizard"-CTA som returnerer brukeren med oppdatert blueprint-snapshot (lagret midlertidig i samme `runDraftId`).

## Relevant files

- `client/src/components/admin/AutopilotSeksjon.tsx`
- `client/src/components/admin/ContentPlanTab-plans.tsx`
- `client/src/components/admin/ProductionWizard.tsx`
- `client/src/components/admin/ProductionWizard-steps.tsx`
- `client/src/components/admin/ProductionWizard-types.tsx`
- `client/src/pages/admin/BlueprintEditor.tsx`
- `client/src/pages/admin/ArticleHub.tsx`
- `client/src/components/admin/article-hub/QualityReport.tsx`
- `server/routes/blueprints.ts`
- `server/routes/content-experiments.ts`
- `shared/schema/content.ts`
