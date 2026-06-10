# Dashboard-robusthet — Retry, Cache og Tidsstempler

## What & Why
Dashboardets KPI-kort faller tilbake til nullverdier ved API-feil og viser bare en enkel rød feilmelding. React Query er konfigurert med retry: false og staleTime: Infinity, noe som betyr at data aldri automatisk oppdateres og feilede forespørsler ikke prøves igjen. Dashboardet trenger bedre feilhåndtering, automatiske gjenopprettingsforsøk, og synlige indikatorer for dataalder.

## Done looks like
- KPI-kort prøver automatisk 3 ganger med eksponentiell backoff ved feil (1s, 2s, 4s)
- Hvert KPI-kort viser "Sist oppdatert kl. XX:XX" med diskret tekst under verdien
- Når data er eldre enn 5 minutter, vises en gul "Oppdater"-knapp
- Ved vedvarende feil viser kortet forrige suksessfulle verdi med en "Feilet — bruker cached data"-indikator i stedet for bare "0"
- Skeleton-loading vises med animasjon under lasting i stedet for tomme kort
- En global "Oppdater alt"-knapp i dashboard-headeren invaliderer alle queries

## Out of scope
- Offline-modus / Service Worker-caching for API-data
- Push-basert oppdatering (WebSocket dekker allerede dette for ordrer)

## Tasks
1. **React Query-konfigurasjon** — Endre global retry til 3 med exponential backoff, og sette staleTime til 5 minutter for dashboard-queries.
2. **"Sist oppdatert"-indikator** — Legge til et tidsstempel under hver KPI-verdi som viser når data sist ble hentet.
3. **Cached fallback ved feil** — Bruke React Querys keepPreviousData/placeholderData slik at forrige suksessfulle verdi vises med en visuell markering ved feil.
4. **"Oppdater alt"-knapp** — Legge til en knapp i dashboard-headeren som invaliderer alle dashboard-relaterte queries.
5. **Forbedret skeleton-loading** — Animert pulse-skeleton som matcher KPI-kortenes dimensjoner.

## Relevant files
- `client/src/lib/queryClient.ts`
- `client/src/components/admin/DashboardTab.tsx:380-420`
- `client/src/components/admin/shared/KPICard.tsx`
- `client/src/components/admin/dashboard-charts.tsx`
