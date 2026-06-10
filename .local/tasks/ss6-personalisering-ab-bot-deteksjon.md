# SS-6: Personalisering, A/B-test og bot-deteksjon

## What & Why
Med fundamentet (SS-1), klientene (SS-2), synonymer (SS-3), event-modellen (SS-4) og dashbordet (SS-5) på plass, kan vi løfte søket til en lærende komponent: re-rank pr. kundes RFM/sist-sett-kategori, A/B-teste scoring-formler, fange spam-bots, og skille engelsk fra norsk i aggregatene. Dette er det avanserte laget som ikke gir mening uten resten.

## Done looks like
- Innloggede kunders søkeresultater re-rankes med en boost basert på `customer.lastViewedCategories` og RFM-segment (maks ±15 % for å unngå filterbobler).
- Et A/B-rammeverk lar admin kjøre to scoring-formler 50/50 pr. front, med CTR + konverterings-rate-rapport pr. variant.
- "Trending now"-widget på storefront viser top 5 søk siste 24 t.
- Bot-deteksjon flagger visitor_hash med > 50 unike queries på 5 min og ekskluderer dem fra admin-aggregatene (men beholder rådata).
- Hver query språk-deteksjon-tagges (nb/en) via `franc-min`, og admin-vyene har språk-bryt-ned.
- Multi-front-bryt-ned er synlig i alle vyer (Ditt Produkt vs Ditt Selskap blandes ikke lenger).

## Out of scope
- Voice-/image-søk.
- Bytte til ElasticSearch/Meilisearch.

## Steps
1. **Personalisert re-rank** — Søke-servicen henter kundens sist-sette kategorier + RFM-segment når `customerId` finnes, og legger en multiplikativ boost (clamp ±15 %) på score. Gracefulness: anonyme får uendret rangering.
2. **A/B-rammeverk** — Ny `search_ab_experiments`-tabell (variant_a_config, variant_b_config jsonb, traffic_split, status). Søke-servicen velger variant pr. visitor_hash (deterministisk hash). Logg `variant` i events. Admin-side viser variant-CTR + konvertering med statistisk signifikans.
3. **Trending now** — Server-aggregat over siste 24 t topp-queries (cachet 5 min). Storefront-komponent på `/sok` (tom tilstand) og evt. på Home.
4. **Bot-deteksjon** — Sliding-window-teller pr. visitor_hash i `SharedCache`. Når terskel overskrides: marker visitor_hash i ny `search_bot_flags`-tabell, og admin-aggregatene filtrerer bort flaggede hashes som default (med toggle for å se "rå" data).
5. **Language-detect** — Bruk `franc-min` på query_text ved skriving til events; lagre `language` (nb/en/other). Admin-vyene får language-filter.
6. **Multi-front overalt** — Audit alle nye og eksisterende endepunkter/komponenter i søke-domenet for at frontId er respektert. Default-vyen for super-admin viser pr.-front-bryt-ned, ikke aggregert.
7. **Tester** — Boost-clamping, A/B-deterministisk variant-tildeling, bot-flagg-trigger, language-detect-treffsikkerhet på korte queries.

## Relevant files
- `server/services` (ny `storefront-search-service.ts` fra SS-1)
- `server/routes/admin-search-analytics.ts`
- `client/src/pages/admin/_shell/Sokeanalyse.tsx`
- `artifacts/storefront-royal-tan/src/pages/Home.tsx`
- `artifacts/storefront-template/src/pages/Sok.tsx`
- `shared/schema/admin-modules.ts`
