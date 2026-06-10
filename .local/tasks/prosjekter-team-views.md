# Team-prosjekter + multi-view + samarbeid

## What & Why
Utvid fundamentet til fullt team-prosjekt-verktøy: medlemmer/roller per prosjekt, buckets/seksjoner, fire view-modi (liste / kanban / matrix / gantt) som deler samme datamodell, kommentarer + @mentions, dependencies (blokkeres-av), recurring-regler, milepæler og tidsestimat. Dette er det som gjør systemet brukbart for et team som faktisk jobber sammen, og som matcher Planner + Linear + Priority Matrix i ett.

## Done looks like
- Inne i et prosjekt kan bruker bytte mellom Liste / Kanban / Matrix / Tidslinje uten å miste data.
- Oppgaver kan dras mellom buckets i kanban og mellom kvadranter i matrix.
- Bruker kan invitere andre tenant-brukere som member/contributor/viewer; tilgang sjekkes på alle endepunkter.
- Kommentarer med @mention sender notifikasjon (gjenbruker eksisterende notification-system).
- Oppgaver kan ha checklist, vedlegg (gjenbruker object-storage-flyten fra Studio), dependency-grafer ("Bilde-design venter på Tekst-utkast"), recurring-regel (daglig/ukentlig/månedlig/cron).
- Tidslinje viser milepæler og critical path (basert på dependencies + estimat).
- Aktivitets-feed per prosjekt med audit-spor.
- Tastaturpalette med Cmd+K: hopp til prosjekt, lag oppgave, tilordne, sett due.

## Out of scope
- PM-agenten som planlegger automatisk — egen task.
- Auto-ingestion fra helpdesk/e-post/lager — egen task.
- Cross-tenant prosjekter / SaaS-deling.
- Innebygd time-tracking-timer (kun manuelt estimat + faktisk for nå).

## Steps

1. **Medlemmer + roller per prosjekt**: utvid `project_members` med rolle ('owner'|'contributor'|'viewer'). Invite-flyt via admin-bruker-velger (gjenbruk eksisterende komponenter). Tilgangs-sjekk i alle prosjekt/task-endepunkter.
2. **Buckets/seksjoner**: API + UI for å lage, omdøpe, sortere buckets. Drag-and-drop sortering med server-persist (samme mønster som Moduler-pinning #2956–#2957).
3. **Liste-view**: tabell med kolonne-velger, sort, filter, gruppering. Inline edit av tittel, status, due, prioritet, assignee.
4. **Kanban-view**: kolonner = buckets (eller status hvis prosjektet ikke har buckets). Drag-and-drop med optimistic update + server-persist.
5. **Matrix-view (Eisenhower)**: 2x2 grid på `priority_urgent` × `priority_important`. Drag-and-drop bytter de to flaggene. Inneholder også "Ikke-prioritert"-pool.
6. **Tidslinje-view**: enkel Gantt med dependencies + milepæler. Beregn critical path server-side når prosjektet leses.
7. **Kommentarer + @mentions**: API for å poste/redigere/slette kommentarer per oppgave; render markdown; @-trigger viser bruker-velger; mention oppretter notification via eksisterende kanal.
8. **Vedlegg + checklist**: gjenbruk object-storage `uploads/`-prefiks for vedlegg (følg Studio-konvensjon #2605/#2609 så orphan-cleanup tar dem). Checklist er bare en JSONB-array med {id, text, done}.
9. **Dependencies**: API for å koble `blocked_by_task_id`; UI viser pil i tidslinje + advarsel når blokker-oppgaven ikke er ferdig.
10. **Recurring-regler**: enkel rrule-lignende struktur lagret som JSONB; nattlig scheduler-jobb materialiserer neste instans.
11. **Aktivitets-feed**: audit_logs-rad pr endring (status, assignee, due, dependency); feed-endepunkt per prosjekt.
12. **Cmd+K-palette**: utvid eksisterende command-palette med oppgave-/prosjekt-handlinger.

## Architectural constraints
- Bruk eksisterende notification-pipeline; ikke lag en ny.
- Vedlegg MÅ ligge under `uploads/...` for orphan-cleanup.
- Recurring-materialisering må være idempotent (idempotency-key i `automation_runs` med kind=`project_task_recurring`).

## Relevant files
- `server/routes/admin-projects.ts` (opprettes i fundament-tasken)
- `shared/schema/` (utvid eksisterende tabeller fra fundament-tasken)
- `client/src/components/admin/CommandPalette.tsx` (om finnes — ellers bygg)
- `server/services/notifications.ts`
- `server/scheduler.ts`
