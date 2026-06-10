# Drift-innboks i admin + stopp e-post-spam

## What & Why
I dag sender drift-overvåking (driftskø-alerts, CDP-watchdog, webhook-alerts m.fl.) varsler kun som e-post/SMS/Slack. Det spammer eieren av tilkoblede sider ned, særlig under utvikling, og varslene har ingen "hjem" i admin der man kan se historikk, snooze eller justere kanaler. Vi flytter sannhetskilden inn i admin som en innboks, gjør e-post AV som standard (bare "kritisk" går fortsatt på e-post som sikkerhetsnett), og lar tenant-admin selv styre kanaler per kategori.

Platform-superadmin (eier av MatrixCORE) får en egen cross-tenant-innboks som ser drift på tvers av alle tenanter samlet.

## Done looks like
- Tenant-admin har et nytt toppnivå-menypunkt **«Drift»** i NerveShell. Siden viser en innboks med filtre (Alle / Uleste / Kritisk / Snoozet), per-rad-handlinger (Åpne kilde / Snooze 1t-24t-permanent / Marker løst), og gruppering av repeterte hendelser («Woo-sync stoppet (×3 siste time)»).
- Toppbar-bjellen viser fortsatt uleste, men lenker nå til full innboks i stedet for kun popover.
- **Innstillinger-drawer** lar bruker styre tre ting: kategorier på/av (Drift, Økonomi, Sikkerhet, Lager, Marketing), kanaler på/av (Innboks alltid på, Push, E-post, SMS), og stilletid (ingen push mellom 22:00–06:00, unntak for kritisk).
- E-post sendes som standard KUN for severity=critical. Alle andre nivåer går bare til innboks + push (hvis brukeren har slått det på).
- Eksisterende mottakere i `system_settings.driftsko_alerts` og `system_settings.cdp_destination_alert_recipients` deaktiveres som e-post-mottakere ved første boot etter merge. Tenant-admin ser én gang en banner i admin: «E-post-varsler er nå AV som standard. Alt vises her — skru på e-post igjen under Drift → Innstillinger.» Banner kan lukkes per bruker.
- Superadmin (rolle `platform_super_admin`) ser samme «Drift»-side, men med ekstra tenant-kolonne og tenant-filter, og kan velge «Alle tenanter» som scope.
- Når `BLOCK_OUTBOUND_COMMS=true` er satt (dev), sendes ingen e-post — men varselet havner fortsatt i innboksen så vi kan teste flyten lokalt.

## Out of scope
- Mobil-appen (egen oppgave, avhengig av API-et som lages her).
- Slack/SMS-kanal-redesign — beholdes som de er, bare lagt under samme preferanse-tabell.
- Innstillings-UI for platform-eier (system_settings, terskler osv.) — kun bruker-preferanser her.
- Migrering av historiske Orb-notifikasjoner til nytt skjema (eksisterende rader brukes som de er).

## Steps

1. **Datamodell** — Ny tabell `user_notification_preferences (user_id, tenant_id, category, channel, enabled, quiet_hours_start, quiet_hours_end, quiet_override_critical, updated_at)` med unique-index på `(user_id, tenant_id, category, channel)`. Bruk eksisterende `orb_notifications` som varsel-tabell, men utvid med kolonnene `category` (enum: `drift`, `okonomi`, `sikkerhet`, `lager`, `marketing`) og `tenant_id` (nullbar for system-wide). Husk konvensjonen: ensure-only-objekter må ligge i `shared/schema/`.

2. **Felles dispatch-service** — Ny `server/services/notifications/dispatch.ts` med signatur `dispatch({ tenantId, category, severity, title, body, dedupKey, sourceUrl, metadata })`. Den skal: (a) alltid skrive til `orb_notifications`, (b) hente preferanser for alle aktuelle brukere i tenanten, (c) for hver bruker med kategori PÅ, sende på alle påskrudde kanaler — men respektere stilletid for ikke-kritisk push, (d) overstyre e-post-default til AV unntatt severity=critical.

3. **Migrer call-sites** — `driftsko-alerts.ts`, `cdp-destination-drift-alert.ts`, `webhook-endpoint-alerts.ts`, `channel-rejections-daily-summary.ts`, og resten av e-post-sendende drift-jobber går via nye `dispatch()`. Behold dedup-tabellene som de er (de styrer fortsatt om vi sender i det hele tatt).

4. **Hard cut + banner-state** — Ved server-boot, registrer en migrasjon som setter `system_settings.driftsko_alerts.email_enabled=false` og lignende for andre legacy-mottaker-konfigurasjoner. Skriv en system-melding i `system_settings.email_cutover_banner_active=true` slik at admin viser banneren én gang per bruker (lagre dismissal i `user_preferences` eller localStorage).

5. **API for innboks og preferanser** — `/api/admin/drift-inbox` (GET liste m. filtre/paging, POST mark-read, POST mark-resolved, POST snooze). `/api/admin/drift-inbox/preferences` (GET/PUT bruker-preferanser). `/api/admin/drift-inbox/banner-dismiss` (POST). For superadmin: query-parameter `?tenant=all` aktiverer cross-tenant-visning. RLS må håndteres via `withTenantScope` for vanlige brukere; superadmin går med scope `*`.

6. **Admin-UI** — Nytt menypunkt «Drift» i `_shell.tsx`. Ny side `pages/admin/_shell/drift/Innboks.tsx` med filterbar, list-rader (severity-stripe i farge, tittel, kilde, tidspunkt, handlinger), gruppering av rader med samme `dedupKey` siste time. Innstillinger-drawer som komponent. Banner-komponent vises på toppen av admin-shell ved første boot etter cutover. Bjelle-popover i toppbar oppdateres til å lenke til full innboks. Data-testid på alle interaktive elementer per stack-konvensjon.

7. **Testing** — Vitest-suite for `dispatch()` som dekker: (a) e-post stoppes for severity!=critical, (b) preferanse-respekt per kanal, (c) stilletid blokkerer push men ikke innboks, (d) cross-tenant scope for superadmin. Eksisterende driftskø-tester må fortsatt passere.

## Relevant files
- `shared/schema/system.ts`
- `shared/schema/multi-tenant.ts`
- `shared/schema/mobile.ts`
- `server/scheduler/index.ts`
- `server/scheduler/cdp-destination-drift-alert.ts`
- `server/services/notifications/driftsko-alerts.ts`
- `server/services/notifications/webhook-endpoint-alerts.ts`
- `server/services/push/index.ts`
- `server/scheduler/channel-rejections-daily-summary.ts`
- `server/orb-memory.ts`
- `server/email.ts`
- `server/lib/outbound-guard.ts`
- `server/db-scope.ts`
- `server/routes/admin-cdp-activation.ts`
- `client/src/pages/admin/_shell/shared/_shell.tsx`
- `client/src/pages/admin/_shell/shared/NotifPanel.tsx`
- `replit.md`
