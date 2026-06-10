# Storefront slug + branding via runtime-config

## What & Why
I dag settes `VITE_FRONT_SLUG` på build-tid, så slug-bytte krever ny build per front. `STOREFRONT_ADMIN_BASE_URL` er allerede runtime-injisert via `window.__MATRIXCORE__` — vi utvider samme mekanikk så **én bundle kan serveres som hvilken som helst front** ved å bare endre env-variabel og restarte storefront-prosessen. Dette gjør cloning av nye fronter til en ren config-jobb og fjerner rebuild-steget. Vi lar i tillegg storefront hente farger, logo og branding-extra fra `/api/storefront/v1/theme` ved boot, så `storefront-template` blir reelt brukbar uten kode-tilpasning.

## Done looks like
- `STOREFRONT_FRONT_SLUG` env-variabel injiseres ved hver request inn i `window.__MATRIXCORE__.frontSlug` — overstyrer build-time `VITE_FRONT_SLUG`
- SDK-en i `artifacts/storefront-template` og `artifacts/storefront-royal-tan` leser slug i denne rekkefølgen: `window.__MATRIXCORE__.frontSlug` > `import.meta.env.VITE_FRONT_SLUG` > kast tydelig feil
- `/healthz` og `/config.json` på storefront-server inkluderer effektiv slug + kilde
- `storefront-template` henter `theme` (primary color, logo, brand-extra) fra admin ved boot og applikerer det som CSS custom properties på `:root`, slik at samme bundle kan se forskjellig ut per slug
- Bytte slug i prod krever kun env-endring + `restart_workflow` på storefront-deploy — ingen rebuild
- Tester for runtime-injeksjonen + SDK-prioritets-rekkefølgen er på plass

## Out of scope
- Visuelt redesign av `storefront-template` (bare hooke opp branding-API-et)
- Migrering av Ditt Produkt-fronten til template-baseline (egen task)
- Nye theme-felter i admin

## Steps
1. **Server-side injeksjon** — utvid `dist/storefront-royal-tan.cjs`-html-injeksjonen så den også setter `frontSlug` fra env, ikke bare `baseUrl`.
2. **SDK-prioritet** — oppdater `artifacts/storefront-template/src/lib/sdk.ts` og `artifacts/storefront-royal-tan/src/lib/sdk.ts` til å lese `window.__MATRIXCORE__.frontSlug` først.
3. **Theme-bootstrapping** — kall `GET /api/storefront/v1/theme` ved app-mount i template, sett CSS-variabler på `:root`, og fall tilbake til en nøytral default hvis kallet feiler.
4. **Healthz + config.json** — utvid med `frontSlug` og `slugSource` (`runtime` | `build` | `default`).
5. **Tester** — utvid `server/routes/storefront-v1.test.ts` og legg til en SDK-init-test som verifiserer prioritets-rekkefølgen.
6. **Dokumentasjon** — oppdater `docs/architecture/14-front-vs-admin.md` §8.2 med den nye runtime-injeksjonen.

## Relevant files
- `docs/architecture/14-front-vs-admin.md:178-302`
- `artifacts/storefront-template/src/lib/sdk.ts`
- `artifacts/storefront-royal-tan/src/lib/sdk.ts`
- `artifacts/storefront-template/.env.example`
- `server/routes/storefront-v1.ts`
- `shared/contracts/storefront-v1.ts`
