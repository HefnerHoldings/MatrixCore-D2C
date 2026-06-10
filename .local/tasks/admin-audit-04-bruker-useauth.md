# Erstatt hardkodet admin-bruker med ekte sesjon

## What & Why
Hele admin-shellet viser i dag "Silje Larsen — Daglig leder" som
innlogget bruker, uavhengig av faktisk sesjon. Avatar, audit-attribusjon
og any-user-tagging baserer seg på dette. Det betyr at audit-loggen er
verdiløs (alle endringer tilskrives Silje) og admin-brukere ser ikke
egen identitet. Trenger en `useAdminMe()`-hook som leser ekte sesjon
fra `/api/admin/me`.

## Done looks like
- `/api/admin/me` returnerer pålogget admin sin id, navn, e-post,
  initialer, rolle og frontId (eller `null` hvis ikke pålogget)
- Top-rail i admin viser ekte navn + initialer i avatar
- Audit-loggføring av admin-handlinger bruker ekte userId, ikke
  hardkodet
- Default-prop `user = { name: "Silje Larsen", ... }` i `_shell.tsx` er
  fjernet — komponenten krever nå at `user` blir sendt inn
- Hvis sesjonen utløper, redirectes admin til innloggings-side
  istedenfor å vise feil bruker

## Out of scope
- Implementere "skift bruker"-flyt (kun lese hvem som er pålogget)
- Bruker-profil-side med endre-passord (separat task)

## Steps
1. **Bygg `/api/admin/me`-endepunkt** — Returner sesjons-info berikt
   med rolle, frontId og initialer (avledet fra navn). Beskytt med
   `requireAdmin`.
2. **Skriv `useAdminMe()`-hook** — TanStack Query-basert, cache i
   30 sekunder, retry: false. Returner `{user, isLoading, isError}`.
3. **Tre hardkodet bruker ut av shell** — Fjern default-prop i
   `_shell.tsx`. Top-level admin-page-wrapper henter via hook og sender
   inn. Vis liten skeleton i avatar mens hook laster.
4. **Bruk ekte userId i audit-loggføring** — Søk gjennom backend etter
   `userId: 1` eller `userId: "admin"`-hardkoder og bytt til
   `req.session.userId`.
5. **Sesjons-redirect** — Hvis `useAdminMe()` returnerer 401, redirect
   til `/admin/innlogging` med return-url-param.

## Relevant files
- `client/src/pages/admin/_shell/_shell.tsx:588`
- `client/src/pages/admin/_shell/Innlogging.tsx`
- `server/auth.ts:271`
- `server/routes/admin-users.ts`
