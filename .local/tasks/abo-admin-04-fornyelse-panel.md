# Interne abonnementer — manuelt fornyelses-panel

## Mål
Endepunktet `POST /api/admin/internal-subscriptions/_run-renewals` finnes for QA og kundeservice, men er ikke tilgjengelig i UI. Kundeservice trenger også å kunne tvinge fornyelse på ett enkelt abonnement (f.eks. når kunden ringer og vil ha pakken nå).

## Scope
1. Ny seksjon på `AbonnementsMotoren`: "Fornyelses-kontroll".
2. **Dry-run-knapp**: simulerer fornyelser for de neste 24 timene uten å lagre. Viser hva som ville skjedd: hvor mange abos som ville fornyes, total beløp, eventuelle feil. Trenger et nytt endepunkt `POST /api/admin/internal-subscriptions/_dry-run-renewals`.
3. **Force-run-knapp** (hovedjobb): kjører `_run-renewals`. Viser resultat-badge med antall vellykket / feilet. Krever bekreftelse-modal.
4. **Force-renewal per abo**: knapp i abo-detalj-drawer (abo-admin-02) som kjører `_run-renewals` filtrert på det enkelte abonnementet — trenger nytt endepunkt eller utvidet body `{ subscriptionId? }`.
5. **Siste-kjøring-kort**: vis tidspunkt for siste fornyelses-jobb, antall behandlet, antall feilet (krever logging i en `renewal_runs`-tabell eller i `system_settings`).

## Backend-endringer
- Utvid `POST /_run-renewals` med valgfri `{ subscriptionId, dryRun }` i body.
- Logg hver kjøring til ny tabell `renewal_runs` (id, started_at, finished_at, processed, succeeded, failed, dry_run, triggered_by_user_id).
- Nytt endepunkt `GET /_renewal-runs?limit=20` for historikk.

## Akseptanse
- Dry-run viser realistisk preview uten å skrive til database.
- Force-run trigger ekte fornyelses-jobb og oppdaterer abo-statuser.
- Per-abo force-run lagrer ny `subscription_event` av type `renewal_forced`.
- Siste 20 kjøringer vises i kort med tidspunkt og resultat.

## Avhenger av
- abo-admin-01 (deler liste-cache)

## Filer som berøres
- `client/src/pages/admin/_shell/AbonnementsMotoren.tsx`
- `client/src/components/admin/AbonnementDetaljDrawer.tsx`
- `server/routes/subscriptions-admin.ts`
- `shared/schema/orders.ts` (ny tabell `renewal_runs`)
