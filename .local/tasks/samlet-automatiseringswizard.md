# Samlet automatiseringswizard

## What & Why

I dag finnes det fire fragmenterte måter å starte automatisering på (Generer ukens artikler, Generer ny plan, Generer nå pr. rad, Blueprint), og lærdommen fra hver kjøring ligger spredt i fire ulike tabeller uten å bli foreslått tilbake til brukeren. Resultatet er at redaktøren må gjette hvilken inngang som er riktig, og at AI-minnet bare oppdateres manuelt.

Vi samler alt i én "Start automatisering"-wizard som lever som et **verktøy inne i eksisterende Autopilot-side** (ingen ny side), kobler eksisterende inngangs­punkter til samme wizard, utvider `schedule_runs` til å holde aggregert kjørings-rapport, og lar wizarden foreslå forbedringer som skrives tilbake til `ai_feedback_rules`. Eksisterende sider (Autopilot Oversikt, Søkeord & Planer, Blueprint Editor, AI-minne) endres lokalt slik at hver av dem behandler sitt eget område konsistent — men alle peker til samme wizard og samme kjørings-rapport.

## Sannhets­kilder (én kilde pr. ting)

- **Globale standarder** (tone, lengde, målgruppe, artikler-pr-uke, bilde-stil): `pipeline_settings`. Wizarden **leser** disse for forhåndsutfylling, men skriver ikke tilbake — det er fortsatt `ProductionWizard` som eier globale standarder.
- **Aktive AI-regler**: `ai_feedback_rules`. Wizarden leser for å vise badges i steg 2, og skriver nye rader **kun** via godkjente forslag i steg 3.
- **Per-kjøring-konfig + utfall**: `schedule_runs` utvides til å holde et komplett snapshot (settings brukt) og aggregerte resultater (kvalitet, kost, manuelle redigeringer). Ingen ny tabell.
- **Manuelle redigeringer**: `ai_audit_logs` (uendret) — aggregator-jobben joiner på `articleId`.
- **Kvalitet**: `ai_quality_reports` (artikkel) + `image_variants.brand_fit_score`/`relevance_score` (bilde) (uendret).
- **Faktisk kostnad**: `content_costs` (uendret).
- **Cluster-prioritering / gap**: `topic_clusters` + eksisterende gap-logikk i `blueprints/aggregate` (uendret).

## Forenklet løp

Én knapp → én wizard med fire korte steg → bakgrunnsjobb skriver én rapport → neste gang vises forslag basert på rapporten.

```
Start automatisering (knapp i Autopilot-header)
        │
        ▼
Steg 1: Hva vil du gjøre?  ── Ukentlig batch | Kampanje-serie | Én artikkel
        │
        ▼
Steg 2: Auto-utfylt brief  ── prefill fra pipeline_settings + aktive regler (badges)
        │                     + foreslått keyword/cluster + estimert kost/tid
        │                     "Tilpass detaljert →" deeplinker til Blueprint Editor
        ▼
Steg 3: Forslag fra forrige (1–3) kjøring(er)  ── 2–4 forhåndskryssede forslag
        │                                          (godkjenning = ny rad i ai_feedback_rules
        │                                           ELLER justering av denne kjøringens config)
        ▼
Steg 4: Bekreft → Start nå / Planlegg
        │
        ▼
schedule_runs (utvidet) ← bakgrunns-aggregator joiner ai_audit_logs +
                          ai_quality_reports + image_variants + content_costs
```

## Done looks like

- Én tydelig "Start automatisering"-knapp øverst i Autopilot-seksjonen åpner wizarden.
- De tre eksisterende inngangene (`Generer ukens artikler`, `Generer ny plan`, `Generer nå` pr. rad) åpner samme wizard, forhåndsutfylt med riktig modus og kontekst — ingen av dem trigger lenger generering direkte.
- Wizarden viser hvilke AI-regler som er aktive som badges i steg 2, uten at brukeren må åpne AI-minne-fanen.
- Etter en fullført kjøring lagres aggregert rapport (kvalitet, kost faktisk vs. estimert, antall manuelle redigeringer, bilde-snitt) på `schedule_runs`-raden — synlig som "Siste kjøring"-kort i Autopilot Oversikt.
- Neste gang wizarden åpnes, viser steg 3 mellom 0 og 4 konkrete, forhåndskryssede forslag basert på siste 1–3 rapporter. Godkjente forslag som er regel-aktige skrives som nye rader i `ai_feedback_rules` med `sourceType="run_suggestion"` og `sourceId=<schedule_run.id>`.
- AI-minne-fanen viser hvilke regler som kom fra en kjøring (badge "Fra kjøring #X").
- Blueprint Editor er uendret som verktøy, men kan åpnes som "deep-dive" fra wizardens steg 2 og returnere kontekst tilbake til wizarden.

## Out of scope

- Ny side eller ny topp-meny — alt skjer som modal/utvidelse inne i `/admin/innhold` → Autopilot.
- Endringer i `ProductionWizard` (globale standarder) utover at wizarden leser fra samme `pipeline_settings`.
- Ny tabell for kjørings-rapporter — vi utvider `schedule_runs` i stedet.
- Ekstern A/B-testing av wizardens forslag — kommer evt. senere.
- Endringer i selve generator-pipelinen (LLM-kall, bilde-kall) — wizarden kaller eksisterende endepunkter uendret.

## Endringer i eksisterende sider

| Side / komponent | Endring |
|---|---|
| `AutopilotSeksjon.tsx` (Oversikt) | Erstatt `WeekSummary`-knappen "Generer ukens artikler" med "Start automatisering" som åpner wizarden i `weekly`-modus. Legg til "Siste kjøring"-kort som leser de nye aggregat-feltene fra `schedule_runs`. |
| `ContentPlanTab-plans.tsx` (Søkeord & Planer) | Knappen "Generer ny plan" åpner wizarden i `weekly`-modus med måned/år forhåndsvalgt. Rad-knappen "Generer nå" åpner wizarden i `single`-modus med planpunktets keyword/blueprint forhåndsvalgt. |
| `BlueprintEditor.tsx` | Uendret som side, men aksepterer en `?from=wizard&runDraftId=…` querystring og returnerer brukeren tilbake til wizarden (steg 4) med oppdatert blueprint-snapshot. |
| `AiMemoryTab.tsx` | Vis "Fra kjøring #X"-badge på rader med `sourceType="run_suggestion"`. Klikk på badge åpner Oversikt med "Siste kjøring"-kortet i fokus. |
| `SchedulesTab.tsx` | Uendret. Cron-baserte kjøringer skriver til samme utvidede `schedule_runs` slik at "Siste kjøring"-kortet også dekker dem. |

## Steps

1. **Datamodell + sannhets­kilder** — Utvid `schedule_runs` i `shared/schema/content.ts` med feltene `mode` (weekly/campaign/single), `settings_snapshot` (jsonb — tone/lengde/målgruppe/keywords brukt), `cost_estimated_nok`, `cost_actual_nok`, `quality_avg`, `image_quality_avg`, `manual_edits_count`, `suggestions_generated` (jsonb), `suggestions_accepted` (jsonb). Utvid `ai_feedback_rules.sourceType`-enum med `"run_suggestion"`. Skriv migrasjon. Oppdater Drizzle insert/select-typer.

2. **Bakgrunns-aggregator** — Bygg en server-funksjon som etter en fullført kjøring joiner `schedule_runs.articleId` → `ai_audit_logs` (for `manual_edits_count`), `ai_quality_reports` (for `quality_avg`), `image_variants` (for `image_quality_avg`), `content_costs` (for `cost_actual_nok`), og oppdaterer raden. Trigges fra eksisterende fullførings-hooks i generator-pipelinen og fra cron-baserte schedule-runs.

3. **Forslags­motor** — Server-funksjon `computeRunSuggestions(lastN)` som leser de siste 1–3 `schedule_runs` (med aggregat-feltene) + aktive `ai_feedback_rules` + cluster-dekning, og returnerer 0–4 forslags-objekter `{type, label, autoChecked, payload}`. Reglene er deterministiske og dokumenterte i koden: f.eks. `image_quality_avg < terskel → bump variants`, `manual_edits_count > N → "lagre tone som regel"`, `cluster.spokes_missing > 0 → prioriter spoke`. Eksponert som `GET /api/admin/automation/suggestions`.

4. **Wizard-skall (4 steg)** — Bygg `AutomationWizard.tsx` som modal-dialog (samme visuelle språk som `ProductionWizard`, men separat komponent — dette er en run-trigger, ikke en globale-innstillinger-wizard). Steg 1 = tre store kort. Steg 2 = brief-skjema som leser `pipeline_settings` + viser aktive regler som badges + henter foreslått keyword/cluster fra eksisterende `blueprints/aggregate` for `single`-modus eller gap-analyse for `weekly`/`campaign`. Steg 3 = forslag fra forslags-motoren, hver med checkbox. Steg 4 = sammendrag + "Start nå"/"Planlegg".

5. **Wizard-submit kobler til eksisterende endepunkter** — Wizarden kaller IKKE et nytt endepunkt. Den oversetter sin tilstand til riktig eksisterende kall: `weekly` → `POST /api/admin/content-plan/generate-week`, `campaign` → planlegger flere `POST /api/admin/content-plan-items/:itemId/generate-now` for cluster-medlemmer, `single` → `POST /api/admin/content-plan-items/:itemId/generate-now`. Før kallet skrives en `schedule_runs`-rad med `settings_snapshot` og `cost_estimated_nok`. Aksepterte regel-forslag persisteres til `ai_feedback_rules`.

6. **Endre eksisterende inngangs­punkter** — I `AutopilotSeksjon.tsx`, `ContentPlanTab-plans.tsx` (begge "Generer ny plan" og rad-knappen "Generer nå"): bytt direkte trigger med åpning av wizarden, forhåndsutfylt riktig modus og kontekst. Behold `BlueprintEditor` som "Tilpass detaljert"-deeplink fra wizardens steg 2.

7. **"Siste kjøring"-kort + AI-minne-badge** — I `AutopilotSeksjon` Oversikt: nytt kort som leser siste `schedule_runs` (med aggregat-feltene) og viser "X/Y publisert", snitt-kvalitet, kost faktisk vs. estimert, og en "Åpne wizard for å se forslag"-CTA. I `AiMemoryTab.tsx`: vis "Fra kjøring #X"-badge på rader med `sourceType="run_suggestion"`, lenker til kortet.

8. **Live-progresjon** — Etter "Start nå" lukkes wizarden og brukeren får en toast + Autopilot Oversikt-kanban viser de nye radene med samme visuelle språk som i dag (ingen ny visning trengs — kanban eksisterer allerede).

## Relevant files

- `client/src/components/admin/AutopilotSeksjon.tsx`
- `client/src/components/admin/ContentPlanTab-plans.tsx`
- `client/src/components/admin/AiMemoryTab.tsx`
- `client/src/components/admin/SchedulesTab.tsx`
- `client/src/components/admin/ProductionWizard.tsx`
- `client/src/components/admin/ProductionWizard-steps.tsx`
- `client/src/components/admin/ProductionWizard-types.tsx`
- `client/src/pages/admin/BlueprintEditor.tsx`
- `client/src/pages/admin/ArticleHub.tsx`
- `client/src/components/admin/article-hub/QualityReport.tsx`
- `client/src/components/admin/shared/SubNav.tsx`
- `client/src/pages/admin/index.tsx`
- `server/routes/blueprints.ts`
- `server/routes/content-experiments.ts`
- `shared/schema/content.ts`
- `server/storage.ts`
