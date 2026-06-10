# Backend — ytelse, observability, utvidede forslag

## What & Why
Tre rene backend-forbedringer som kan gjøres parallelt med frontend-tasks:
1. `/api/admin/content/stats` lager 5 separate `count(*)` mot `articles` — bør være én aggregert spørring.
2. `/api/admin/content/topic-gaps` har N+1 (per rad keyword-lookup).
3. `CONTENT_SUGGESTION_TYPES` har bare 2 typer — utvid med fire nye kvalitets-baserte forslag.
4. `/nl-command` invaliderer ikke `editorial-brief` / `topic-gaps` etter at handlinger er utført.

## Done looks like
- `content/stats` gjør én SELECT med `FILTER (WHERE …)` aggregater (1 roundtrip mot DB)
- `topic-gaps` gjør én join eller bulk-prefetch — ingen N+1
- `CONTENT_SUGGESTION_TYPES` inkluderer: `low_quality_articles`, `missing_alt_text`, `dead_internal_links`, `low_scroll_articles` (gjenbruker Task #1514-aggregat for sistnevnte)
- `nl-command` returnerer en `invalidate`-array som klienten kan bruke; eller server emitter SSE-event
- Integrasjonstester for hver av de 4 nye forslags-typene
- p95 for stats-endepunktet < 100 ms ved 10k artikler

## Out of scope
- Frontend-rendering av nye forslag (vises automatisk når typene returneres)
- Endring av nl-command-parser

## Steps
1. **stats-aggregat** — Skriv om de 5 count-spørringene til én SELECT.
2. **topic-gaps bulk** — Erstatt loopen med én SQL som joiner keywords inline.
3. **Forslags-typer** — Legg til 4 nye typer i `content-copilot.ts` og deres detector-funksjoner. Gjenbruk `KvalitetsDashboard`-aggregat, `image_alt_text`-katalog, intern-lenke-graf og `storefront_article_events` for scroll.
4. **nl-command-invalidering** — Når en NL-handling endrer state, returner liste over query-keys som klient skal invalidere (eller dispatch via eksisterende SSE-buss).
5. **Tester** — Vitest-integrasjon for hvert nytt forslag og perf-assertion på stats.

## Relevant files
- `server/routes/content-copilot.ts`
- `server/routes/content-articles.ts`
- `shared/schema/`
