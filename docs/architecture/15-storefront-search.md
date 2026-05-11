# Storefront-søk (server-side FTS)

Status: SS-1 (Task #2011) — fundament. SS-2 monterer UI mot rutene; SS-3
utvider med synonymer/tags-vedlikehold på `search_terms`.

## Mål

Bytte ut den klient-side substring-matchingen i den gamle `Sok.tsx`-
siden med ekte server-side søk som:

- Stemmer norske ord (`solbrille`/`solbriller`/`solbrillen` → samme stem).
- Tåler typos (`solbtiller` → `solbriller` via trigram-similarity).
- Vekter treff i navn høyere enn treff i beskrivelse.
- Skalerer (GIN-indekser, ikke fullt tabell-scan).
- Logger søk slik at admin kan se hva folk leter etter, og slik at
  autocomplete kan foreslå tidligere populære spørringer.

## Datamodell

`products`-tabellen er utvidet med to kolonner:

| Kolonne | Type | Beskrivelse |
|---|---|---|
| `search_terms` | `text` (nullable) | Denormaliserte tags/synonymer. Vedlikeholdes externt (admin-CRUD eller SS-3-trigger). |
| `search_vector` | `tsvector` (GENERATED ALWAYS AS STORED) | Vektet søke-vektor. DB-only — ikke i Drizzle-skjemaet. |

Vekt-fordelingen for `search_vector`:

```
A: name        (høyest)
B: description (mellom)
C: search_terms (lavest)
```

Konfigurasjonen `'norwegian'` brukes for stemming + stoppord.

### Hvorfor ikke kategorier/tags i samme generated column?

Postgres' `GENERATED ALWAYS AS STORED` kan kun referere kolonner i
SAMME tabell. Kategori-navn ligger i `product_categories` via
`product_category_assignments`, så de kan IKKE inkluderes direkte.
SS-3 vil enten:

1. Sette en TRIGGER på `product_category_assignments` som oppdaterer
   `search_terms` på det tilhørende produktet, eller
2. Eksponere et admin-felt for fri-tekst-tags som faller direkte i
   `search_terms`.

I mellomtiden kan `search_terms` settes manuelt per produkt for å gi
oss synonymer (f.eks. "uv-beskyttelse polariserte" på et solbrille-
produkt).

## Indekser

```sql
CREATE INDEX products_search_vector_gin ON products USING GIN (search_vector);
CREATE INDEX products_name_trgm_idx     ON products USING GIN (name gin_trgm_ops);
CREATE EXTENSION IF NOT EXISTS pg_trgm;
```

GIN på `search_vector` brukes til `@@ plainto_tsquery(...)`. GIN på
`name gin_trgm_ops` brukes til `similarity(name, q) >= 0.2` fall-back.
Begge opprettes idempotent via `server/services/storefront-search-ensure.ts`
som kjøres ved boot fra `server/routes.ts` og lazy fra service-laget.

## Søke-pipeline

`searchStorefrontProducts({ query, limit, frontId })` i
`server/services/storefront-search-service.ts`:

1. Normaliserer query (`prepareSearchQuery`): trim, ≥ 2 tegn, ≤ 256.
2. Steg 1 — FTS via `plainto_tsquery('norwegian', q)` mot
   `search_vector`. Rangeres med `ts_rank_cd`.
3. Steg 2 — Hvis FTS gir 0 treff: trigram fall-back via
   `similarity(name, q) >= 0.2`, rangert desc.
4. Resultatet markeres med `matchKind` (`fts` | `trigram` | `empty`)
   slik at fronten kan vise "Mente du …?"-hint ved trigram-treff.

Bilder hentes via `LATERAL JOIN` på `product_images` (primær først,
deretter sortOrder), og pris via `LATERAL JOIN` på `product_inventory`
(nyeste rad med pris). Dette unngår N+1 og holder hele søket i én
SQL-spørring.

### Front-scoping

Produkt-katalogen er pr. nå DELT på tvers av fronter (ingen
`front_id`-kolonne på `products`), så `frontId`-parameteren filtrerer
IKKE produkt-resultatene. Vi tar imot parameteren slik at en framtidig
per-front-katalog-task kan slås på uten å bryte API-kontrakten.

`search_analytics_events` ER derimot front-scopet, så
suggest-spørringene fra den tabellen filtreres på `frontId` når den er
satt — én front sin populære spørring lekker ikke til en annen.

## API

| Rute | Metode | Beskrivelse |
|---|---|---|
| `/api/storefront/v1/search?q=…&limit=…` | GET | FTS + trigram fall-back. |
| `/api/storefront/v1/search/suggest?q=…&limit=…` | GET | Autocomplete. |
| `/api/storefront/v1/tracking/event` | POST | `search_performed` rate-limites til 30/min per (visitorHash + IP). |

Kontraktene ligger i `shared/contracts/storefront-v1.ts` (`searchResponse`,
`searchSuggestResponse`).

### Rate-limit

`search_performed`-eventer går gjennom en in-memory token bucket per
`(visitorHash, IP)` med 30 forespørsler per 60-sekunders vindu. Over
grensen → 429 `{ error: "rate_limited" }`. Dette stopper bot-spam som
ellers ville forurenset `search_analytics_events` og rangeringen i
`/search/suggest`. Bucket nullstilles per Node-prosess; for
horisontalt skalert deploy kan dette oppgraderes til Postgres-baserte
bucket-tellere ved behov (samme mønster som SMS-rate-limit-en).

## Test-dekning

`server/services/storefront-search-service.integration.test.ts` dekker:

- Tom/for-kort query → `matchKind=empty`.
- Eksakt navn-match → `matchKind=fts`, rank > 0.
- Norsk stemming (`solbrille` → `solbriller`).
- Typo-fall-back via trigram (`solbtiller` → `solbriller`,
  `matchKind=trigram`).
- Suggest blander produkt-prefiks + tidligere queries.
- Rate-limit: 30 OK, 31 → false.

Krever `DATABASE_URL` (hopper over ellers).

## SS-2 / SS-3 påventer

- **SS-2:** Bytt klient-substring-matching i `Sok.tsx` til å kalle
  `/api/storefront/v1/search` via SDK. Monter autocomplete på
  `/search/suggest`. Ingen kontrakt-endringer her.
- **SS-3:** Vedlikehold `search_terms` enten via admin-tag-felt eller
  via TRIGGER fra `product_category_assignments`.
