# Admin statistikk-caching

## What & Why
Når admin-dashboardet lastes, kjøres alle aggregeringsspørringer (ordre-stats, kunde-stats, artikkel-stats, nyhetsbrev-stats) på nytt. Hver tab-bytting og dashboard-refresh utløser tunge SQL-spørringer mot produksjonsdatabasen. En kort in-memory cache reduserer databasebelastningen uten å påvirke datakvaliteten merkbart.

## Done looks like
- Tunge stats-endepunkter har en in-memory cache med 60-120 sekunders levetid
- Dashboard-lasting føles merkbart raskere for admin-brukere
- Cache invalideres automatisk ved skrivingsoperasjoner (ny ordre, statusendring) via en enkel cache-bust
- Admin kan manuelt tvinge refresh via "Oppdater alt"-knappen

## Out of scope
- Redis eller ekstern cache — bruker enkel in-memory Map med TTL
- Caching av brukerdata eller autentiserings-sessions
- CDN-caching av statiske assets

## Tasks
1. **Lag cache-verktøy** — Opprett en enkel `TTLCache`-klasse med `get`, `set`, `invalidate`, og automatisk TTL-basert utløp.
2. **Cache stats-endepunkter** — Legg til caching på `getOrderStats`, `getArticleStats`, `getCustomerStats`, og `getNewsletterStats` med 90 sekunders TTL.
3. **Cache-invalidering** — Invalider relevante cache-nøkler ved skriveoperasjoner (ordre-opprettelse, statusendring, artikkel-publisering).

## Relevant files
- `server/storage/orders.ts:57-118`
- `server/storage/core.ts:293-312`
- `server/storage/content.ts:444-459`
- `server/routes/orders.ts`
- `server/routes/content-articles.ts`
