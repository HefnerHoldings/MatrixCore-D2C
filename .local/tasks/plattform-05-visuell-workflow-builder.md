# Visuell workflow-builder (vår iPaaS-motor)

## What & Why
Dagens automatiserings-motor er regelbasert og kan kun konfigureres av utvikler. For at admin skal kunne bygge integrasjoner mellom kanaler uten kode (f.eks. "når ordre betalt i Stripe → opprett kunde i HubSpot → send Slack-melding"), trenger vi en visuell node-graf-editor der trigger-noder, action-noder, betingelser og transformasjoner kan dras sammen og kjøres som en workflow.

## Done looks like
- Ny side "Workflows" under MatrixCore med node-graf-canvas (drag-and-drop)
- Trigger-noder: webhook-mottatt (per connector), ordre-betalt, kunde-opprettet, abonnement-fornyet, schedule (cron), manuell start
- Action-noder: én per installert connector sin tilgjengelige operasjon (oppdaget via BaseConnector sin `actions`-katalog)
- Branch-noder: betingelse (hvis-så), splitt (A/B-prosent), filter (kun matchende rader)
- Transform-noder: mapping (felt-til-felt), beriking (slå opp i annen connector), aggregering
- Hver node har konfigurasjons-panel når valgt; data-flyten mellom noder vises som koblinger
- Workflows lagres som versjonert JSON-graf
- "Test-kjør" knapp lar admin sende inn eksempel-payload og se hver node sin in/out i sanntid
- Kjøre-historikk per workflow viser siste 100 kjøringer med drill-down per node-kjøring (tid, suksess, payload)
- Workflows kan aktiveres/pauses uten å slettes
- Feilende workflow-noder havner i drift-konsoll-køen med kobling tilbake til workflow-step

## Out of scope
- Embedded-iPaaS (sluttkunder bygger egne workflows) — egen bolk
- AI-assistert mapping ("foreslå hvordan deres felt mapper til våre") — egen bolk
- Versjonering med rollback til vilkårlig tidligere versjon (kun siste-versjon-aktiv)

## Steps
1. **Datamodell** — Nye tabeller `workflows` (id, front_id, name, version, is_active, graph: JSONB), `workflow_versions` (workflow_id, version, graph, published_at), `workflow_runs` (workflow_id, started_at, status, trigger_payload), `workflow_node_runs` (run_id, node_id, status, input, output, duration_ms, error).
2. **Workflow-engine** — Kjøre-tjeneste som tar en workflow-graf og en trigger-payload og walker grafen via edges. Stott condition-, splitt-, filter-, transform- og action-noder. Hver node-kjøring lagres i `workflow_node_runs`. Bygges over eksisterende automation-service.
3. **Action-katalog fra connectors** — Utvid BaseConnector med `actions`-felt (action-navn, input-skjema, output-skjema). Workflow-builder leser katalogen for å vise tilgjengelige action-noder per connector.
4. **Frontend node-graf-editor** — React-komponent med dra-og-slipp-canvas (vurder `reactflow` / `@xyflow/react`), node-bibliotek-sidepanel, node-konfig-overlay, edge-tegning. Lagre-knapp persisterer graf til backend.
5. **Test-kjør-modus** — Ved knapp åpnes panel der admin kan lime inn eksempel-payload (eller velge fra siste reelle webhook-events). Run kjøres i "dry-run"-modus og viser per-node in/out i sanntid på canvas.
6. **Kjøre-historikk-side** — Tabell over kjøringer med filter (workflow, status, dato), drill-down til kjørings-detalj med per-node-payload og feilmelding.
7. **Schedule og webhook-trigger-binding** — Webhook-trigger-node binder seg til generisk webhook-ingestor (fra connector-fundament-bolk); schedule-trigger registrerer cron-jobb.
8. **Tester** — Dekk: graf-walker (alle node-typer), schedule-kjøring, condition-evaluering, error-håndtering med retry, node-katalog-lasting fra connectors.

## Relevant files
- `client/src/pages/admin/_shell/AutomatiseringsBygger.tsx`
- `client/src/pages/admin/_routes.ts`
- `client/src/pages/admin/_shell/_shell.tsx`
- `server/services/automation/`
- `server/scheduler/index.ts`
- `shared/schema/system.ts`
