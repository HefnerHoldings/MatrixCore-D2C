# Prosjekter & Oppgaver — fundament

## What & Why
Bygg fundamentet for et internt prosjekt- og oppgave-system i MatrixCORE — datamodell, multi-tenant-scoping, base-API og admin-shell — pluss en MVP for "Mine oppgaver" (personlig To-Do-stil). Dette er forutsetningen for alt videre arbeid med team-prosjekter (egen task) og PM-agent (egen task).

Hierarkiet er **personlig oppgave** (eier-bruker) eller **prosjekt-oppgave** (knyttet til et prosjekt). Alt scopes per tenant; team-prosjekter kommer i påfølgende task.

## Done looks like
- Et nytt hub "Prosjekter" finnes i admin-navigasjonen med to undersider: "Mine oppgaver" og "Prosjekter".
- "Mine oppgaver" viser brukerens egne oppgaver gruppert i "I dag", "Denne uka", "Senere", "Ferdig", med quick-add (én linje skriver tittel + valgfri due-dato).
- Bruker kan markere oppgave som ferdig, endre forfallsdato, prioritet (urgent/important — Eisenhower-akser) og slette.
- "Prosjekter"-listen viser tomme prosjekter med "Nytt prosjekt"-knapp (full prosjekt-CRUD og kanban/views kommer i påfølgende task).
- Alle data scopes per tenant via `req.tenantContext`; en bruker ser kun egne personlige oppgaver og prosjekter de er medlem av.
- Schemaet er ferdig nok til at påfølgende tasks ikke trenger å endre kjerne-tabeller.

## Out of scope
- Multi-view-renderere (kanban/matrix/gantt) — kommer i team-prosjekter-task.
- Kommentarer, vedlegg, dependencies, recurring-rules — kommer i team-prosjekter-task.
- PM-agenten og auto-ingestion fra helpdesk/e-post/lager — egen task.
- Mobil-spesifikk UI (lar standard responsive duge i denne fasen).

## Steps

1. **Schema-design**: Definér tabellene `projects`, `project_members`, `project_buckets`, `tasks`, `task_dependencies`, `task_comments`, `task_attachments`, `task_checklist_items`, `task_agent_runs`, `agent_capabilities` i `shared/schema/`. Inkluder alle tenant/org/brand/front-FKer + status, priority_urgent (bool), priority_important (bool), kind enum ('personal'|'team'|'agent_run'), source_kind enum (manual, helpdesk, email, low_stock, connector_health, fraud, autopilot, …) selv om de fleste verdier blir tomme i denne fasen. Bruk Drizzle for alt slik at db:push ikke dropper noe (jf. #2381).
2. **db:push + ensure-funksjon**: Kjør `ALLOW_DESTRUCTIVE_DB_PUSH=1 npm run db:push -- --force` om nødvendig. Legg eventuelle indekser i en `ensureProjectsExtras`-funksjon kalt fra bootstrap.
3. **Base-API** (`server/routes/admin-projects.ts`): CRUD for prosjekter (kun owner kan slette i denne fasen), CRUD for oppgaver (egne + i prosjekter man er medlem av), endre status/prioritet/due. Alt under `/api/admin/projects` og `/api/admin/tasks`, beskyttet av `requireAdmin` og scopet via `req.tenantContext`. Bruk `withTenantScope` for transaksjoner.
4. **Admin-shell-scaffold**: Nytt hub i `client/src/pages/admin/_shell/` (f.eks. `prosjekter/`) med navigasjon i `navBridge.ts`. To routes: `/admin/prosjekter/mine` og `/admin/prosjekter/`. Bruk NerveShell.
5. **"Mine oppgaver"-UI**: Quick-add (tekst-input som parser "i morgen", "fredag", "kl 9" via en enkel norsk dato-parser i `client/src/lib/`), seksjoner (i dag/uka/senere/ferdig), inline-edit av tittel + due, sjekkboks for ferdig, hover-actions for slett. Tastatursnarvei: Enter for å lagre, j/k for å bla mellom oppgaver.
6. **"Prosjekter"-listen**: Tabell/kort-grid over prosjekter brukeren har tilgang til + "Nytt prosjekt"-modal som lager et tomt prosjekt med owner = innlogget bruker. Detalj-siden for prosjekt er en stub som sier "kommer i neste task" + viser dets oppgaver i en flat liste.
7. **data-testid-er**: Alle interaktive elementer (quick-add, sjekkboks, slett, sortering, ny-prosjekt) merkes med stabile test-id-er etter konvensjonen i `replit.md`.
8. **e2e-røyktest**: Kjør hele flyten manuelt + en kort vitest/playwright-test som lager oppgave, markerer ferdig og slett.

## Architectural constraints
- `tasks` har INGEN `updated_at` på MVP-nivå — bruk `status_changed_at` der det trengs. Følg samme mønster som `orders` (#2381).
- Alle prisfelt (om noen — f.eks. `estimated_cost_ore` for agent-runs) i ØRE.
- Hold ensure-only-objekter ute av tabellen — alt skal være i Drizzle.

## Relevant files
- `shared/schema/multi-tenant.ts`
- `shared/schema/core.ts`
- `server/middleware/tenant-scope.ts`
- `server/db-scope.ts`
- `client/src/pages/admin/navBridge.ts`
- `client/src/pages/admin/_shell/shared/_shell.tsx`
- `client/src/pages/admin/_shell/matrixcore/Moduler.tsx`
