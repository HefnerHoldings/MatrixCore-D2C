# Interne abonnementer — fullstendig liste med søk, filter og hurtighandlinger

## Mål
`AbonnementsMotoren.tsx` viser i dag bare aggregerte tall + at-risk-liste. Det finnes ingen måte å finne et konkret abonnement, eller å se alle på et plan. Backend (`/api/admin/internal-subscriptions`) er allerede ferdig — UI mangler.

## Scope (denne tasken)
1. Ny seksjon "Alle abonnementer" på `AbonnementsMotoren` (eller egen subrute `/admin/nettbutikk/abo/liste`).
2. Tabell med kolonner: kunde (navn + e-post), plan, status, neste fornying, MRR, sist endret.
3. Søkefelt (e-post / navn / telefon — debounce 300 ms).
4. Filter-chips: status (Aktiv, Pauset, Fakturahold, Kansellert, Utløpt), plan (multi-select fra `/api/admin/subscription-plans`), neste-fornying-vindu (i dag, neste 7d, neste 30d, forsinket).
5. Hurtighandlinger per rad (uten å åpne drawer): "Pause", "Hopp over neste", "Si opp ved periodeslutt". Brukes via dropdown-meny.
6. Server-side paginering (limit/offset i query) — backend kan utvides hvis nødvendig.

## Hooks som må legges til i `client/src/hooks/useAdminApi.ts`
- `useInternalSubscriptions({ status?, planId?, search?, limit?, offset? })`
- `usePauseSubscription` (POST `/pause` med `{ until? }`)
- `useResumeSubscription`
- `useSkipNextSubscription`
- `useCancelSubscription` (`{ atPeriodEnd }`)

Alle muterende hooks skal invalidere `["/api/admin/internal-subscriptions"]` og `["/api/admin/sidebar-counts"]`.

## Akseptanse
- Listen viser alle interne abonnementer fra databasen.
- Filter på status + plan endrer resultatet uten full sidelast.
- "Pause" på en rad treffer backend, viser toast, og statuset skifter umiddelbart.
- 103 eksisterende tester passerer; nye tester (storage + route) for paginert liste.

## Filer som berøres
- `client/src/pages/admin/_shell/AbonnementsMotoren.tsx`
- `client/src/hooks/useAdminApi.ts`
- evt. `server/routes/subscriptions-admin.ts` (paginering hvis ikke allerede støttet)

## Avgrensninger
- Detalj-drawer er en egen task (abo-admin-02).
- Plan-editor er en egen task (abo-admin-03).
- Ingen endring i fornyelses-jobb-logikken.
