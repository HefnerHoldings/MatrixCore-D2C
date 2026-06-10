# Samlet aktivitetslogg

## What & Why
Admin har i dag flere separate audit-tabeller (`audit_logs`, `admin_audit_log`, `connector_audit_log`, `bundle_audit_log`, `ai_audit_logs`, `orders`-historikk, `ai_action_suggestions.executedBy`) men ingen felles sted å se "hva har skjedd, av hvem, når". Vi vil bygge én samlet aktivitetslogg som viser alt som skjer i systemet — admin-handlinger, AI-kjøringer, publiseringer, innholds-endringer, kunde-/ordre-hendelser, scheduler-jobber, integrasjon-kall, verktøybruk i Studio/Hub — slik at en redaktør, drift eller eier raskt kan svare på "hvem gjorde hva, når, og på hvilket objekt".

## Done looks like
- Ny side under admin (f.eks. `Innsikt → Aktivitet`) med en kronologisk feed av alle hendelser, nyeste først.
- Hver rad viser: tidspunkt, aktør (admin-bruker, "system", "AI", partner, kunde), handling (publiserte, endret, slettet, kjørte verktøy, sendte SMS osv.), objekt (artikkel, kampanje, kunde, ordre, bilde, faktura …) med klikkbar lenke til objektet, og en kort beskrivelse av endringen.
- Filtre: aktør, type aktør (menneske/AI/system/partner/kunde), handling, objekt-type, tidsrom, fritekst-søk, og front (multi-front).
- Drilldown: klikk på en rad åpner en sidepanel med full detalj-payload (gammel vs ny verdi der det finnes, IP, request-id, kjede til relaterte hendelser).
- Per-objekt historikk: på artikkel-, kampanje-, kunde-, ordre- og bilde-detaljsider vises en "Historikk"-fane som viser kun hendelser som gjelder akkurat dette objektet, hentet fra samme feed.
- Eksport av filtrert feed til CSV.
- Dekning utvidet slik at disse også havner i loggen (i dag mangler eller er spredt):
  - Innholds-Studio: lagring, publisering, override, AI-verktøykjøring (bilde-AI, kvalitetsanalyse, kilder, lenker), kvalitets-godkjenning.
  - Artikkel-/Kampanje-Hub: duplisering, pause, sletting, cluster-tilordning.
  - Storefront-deploy: bygg, deploy, rollback.
  - Marketing-flow: aktivering, pause, edit av noder.
  - Kunde-Hub: manuell SMS/e-post, sammenslåing, profil-endring, refusjon, retur-godkjenning.
  - Scheduler-jobber: start, fullført, feilet (kun "interessante" jobber, ikke hver minutt-tick).
  - Orb/MCP-verktøybruk: hvilket verktøy som ble kalt, av hvilken agent/admin, mot hvilket objekt.
- Retensjon: konfigurerbar via `system_settings` (default 365 dager) med nattlig prune-jobb, på linje med eksisterende prune-mønster.
- Tilgang: kun admin-roller med `audit:read` ser feeden; sensitive felter (IP, e-post-innhold) maskeres for lavere roller.

## Out of scope
- Erstatte eksisterende spesialiserte audit-tabeller (`connector_audit_log`, `bundle_audit_log`, `ai_audit_logs`, `orders`-statushistorikk). Disse beholdes som sannhetskilde for sine domener; aktivitetsfeeden leser fra dem via en samlet view/union eller ved å speile en kort oppsummering inn i hoved-feed-tabellen. Detaljvisning kan dyplinke til spesial-tabellen.
- Sanntids-WebSocket-push av nye hendelser (kan komme senere — første versjon polling/refresh).
- Endring av eksisterende Orb-event-buss eller telemetri.
- Logg av ren lese-trafikk (GET-requests uten endring) utover det `admin_audit_log` allerede fanger ved avslag.

## Steps
1. **Kartlegg dekning og definer event-modell** — Gå gjennom alle eksisterende audit-/historikk-tabeller og `logAudit`/`logAuditSystem`-callsites, og lag en liste over hendelses-typer som mangler dekning (Studio-verktøy, Hub-handlinger, deploy, scheduler, MCP-verktøy, kunde-Hub-handlinger). Definer en felles event-form: `occurredAt`, `actorType`, `actorId`, `actorLabel`, `action`, `entityType`, `entityId`, `entityLabel`, `frontId`, `summary`, `diff`, `requestId`, `sourceTable`, `sourceId`.

2. **Samlet lese-lag** — Bygg en server-side aggregator (view eller union-spørring) som leser fra `audit_logs`, `admin_audit_log`, `connector_audit_log`, `bundle_audit_log`, `ai_audit_logs`, `orders`-statushistorikk, `ai_action_suggestions`-eksekvering osv. og normaliserer dem til felles event-form. Eksponer `/api/admin/activity` med paginering, filtre (aktør, handling, entitet, tidsrom, front, søk) og per-entitet-spørring (`?entityType=...&entityId=...`).

3. **Fyll dekningshullene** — Legg til `logAudit`-kall (eller domenespesifikk historikk-skriving) på alle handlinger fra step 1 som mangler i dag: Studio lagre/publiser/override/AI-verktøy, Hub duplisere/pause/slette, storefront deploy/rollback, marketing-flow aktiver/pause/edit, kunde-Hub SMS/e-post/merge/profil/refusjon/retur, scheduler "interessante" jobber, MCP-verktøykall (aktør = agent + admin-bruker som trigget). Pass på at `entityLabel` (f.eks. artikkel-tittel, kunde-navn) settes så feeden er lesbar uten oppslag.

4. **Aktivitetsside i admin** — Ny rute under Innsikt med en virtualisert tidslinje, filtre i header, fritekst-søk, front-velger og CSV-eksport. Hver rad viser ikon for aktør-type, aktør-navn, handlings-tekst, objekt-chip med lenke, og relativ tid (hover = full timestamp). Sidepanel for full detalj inkl. diff-visning og dyplink til relatert spesialtabell der det finnes.

5. **Per-objekt historikk-fane** — Legg til en "Historikk"-fane på artikkel-, kampanje-, kunde-, ordre- og bilde-detaljsidene som henter `/api/admin/activity?entityType=...&entityId=...` og bruker samme rad-komponent som hovedfeeden.

6. **Tilgangsstyring, retensjon og prune-jobb** — Gate aktivitetsside og endpoint på `audit:read`-rolle, masker sensitive felter for lavere roller. Legg til `activity_log_retention_days` i `system_settings` (default 365, range 30–1095) og en nattlig prune-jobb som følger mønsteret fra `processStorefrontLegacyForwardsPrune`. Indekser hoved-feed-spørringen så filter på (front, entityType, createdAt desc) og (actorId, createdAt desc) går raskt.

## Relevant files
- `server/audit.ts`
- `shared/schema/system.ts:780-880`
- `shared/schema/connectors.ts:170-200`
- `shared/schema/inventory-ext.ts:290-320`
- `shared/schema/content.ts:515-540`
- `shared/schema/orders.ts:760-800`
- `server/routes/admin-modules.ts`
- `server/routes/admin-users.ts`
- `server/routes/admin-settings.ts`
- `server/routes/cross-front-publishing.ts`
- `server/routes/mcp.ts`
- `server/scheduler`
- `client/src/pages/admin/_routes.ts`
- `client/src/pages/admin/_shell`
- `client/src/pages/admin/ArticleHub.tsx`
- `client/src/pages/admin/KampanjeHubPage.tsx`
- `client/src/pages/admin/LexiAuditPage.tsx`
