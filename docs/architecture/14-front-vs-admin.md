# 14 — Front vs admin (Task #487 + Task #539)

> Status: kontrakt-laget v1 etablert (Task #487). Ditt Produkt-fronten har
> en egen Vite-build (`dist/royal-tan/`) og en egen runtime
> (`dist/storefront-royal-tan.cjs`) som kan deployes uavhengig av
> admin (Task #539). Eksisterende public-API beholdes som "legacy"
> parallelt.

## 1. Hvorfor — to produkter, ikke ett

MatrixCORE består i realiteten av to forskjellige produkter med
forskjellig livssyklus:

| Aspekt              | Admin-plattform                                        | Storefront-front                          |
| ------------------- | ------------------------------------------------------ | ----------------------------------------- |
| Hvem bruker det     | Drift, markedsfører, regnskap, support                  | Sluttkunde (kjøper produkter)             |
| Endringskadens      | Daglig — nye features, nye tabeller                    | Spør om merkevare-endringer per kvartal   |
| SLA                 | Innlogget verktøy, OK med kort nedetid                  | Kassen MÅ være oppe 24/7                   |
| Risiko ved deploy   | Beleilig                                                | Salg dør hvis fronten knekker             |
| Antall instanser    | 1                                                       | Mange — én per merke                       |

Tidligere blandet vi disse i samme React-app og tabellene lå om hverandre.
Det betyr at en frontend-endring i admin kunne tatt ned kassen til
Ditt Produkt, og motsatt. Task #487 fikser dette ved å:

1. Etablere én eksplisitt **kontrakt** mellom front og admin.
2. Legge inn **per-front feature toggling** så ny funksjonalitet kan
   rulles ut gradvis.
3. Pakke tilgangen til kontrakten i et **internt SDK** (én sannhet for
   typer + URL-er).
4. Lage en faktisk **template-front** som ny butikk kan kopiere fra
   uten å sjonglere admin-kode.

## 2. Ansvarsfordeling

- **Admin-plattformen** (denne reposen, `server/` + `client/src/pages/admin/`):
  - Eier alle data (produkter, ordrer, kunder, profiler, fronter).
  - Eksponerer KUN `/api/storefront/v1/*`-kontrakten utad — alt annet
    under `/api/admin/*` krever admin-auth og er internt.
  - Skrur av/på funksjoner per front via `front_feature_flags`.
- **Storefront-fronten** (egen Vite-app per merke):
  - Bruker `@matrixcore/storefront-sdk` for ALL data.
  - Har sitt eget tema, sin egen routing og sin egen branding.
  - Kjenner ikke noe til Drizzle, Postgres eller andre admin-detaljer.

## 3. Kontrakt-oversikt — `/api/storefront/v1/*`

Definert i `shared/contracts/storefront-v1.ts` (Zod). Alle ruter er
per-front. Versjons-kontrakten er **v1** — brytende endringer lager `v2`
ved siden av.

| Område           | Endepunkt                              | Gated av feature        |
| ---------------- | -------------------------------------- | ----------------------- |
| Visnings-data    | `GET /products`                        | —                       |
|                  | `GET /products/:slug`                  | —                       |
|                  | `GET /categories`                      | —                       |
|                  | `GET /categories/:slug`                | —                       |
|                  | `GET /articles`                        | —                       |
|                  | `GET /articles/:slug`                  | —                       |
|                  | `GET /theme`                           | —                       |
|                  | `GET /capabilities`                    | —                       |
|                  | `GET /landing/:slug`                   | —                       |
|                  | `GET /cookie-banner`                   | `cookie_banner`         |
| Checkout/ordre   | `POST /checkout/drafts`                | —                       |
|                  | `POST /checkout/submit`                | —                       |
|                  | `GET /orders/:orderId`                 | —                       |
| Kunde-portal     | `POST /portal/auth/request`            | `customer_portal`       |
|                  | `POST /portal/auth/verify`             | `customer_portal`       |
|                  | `GET /portal/me`                       | `customer_portal`       |
| Anmeldelser      | `GET /reviews`                         | `reviews`               |
|                  | `POST /reviews`                        | `reviews`               |
| GDPR             | `POST /consent`                        | —                       |
| Tracking         | `POST /tracking/event`                 | `tracking_pixels`       |

### Feilformat

Alt under `/api/storefront/v1/*` returnerer **konsistent JSON** ved feil:

```json
{ "error": "feature_disabled", "feature": "reviews", "front": "royal-tan" }
```

- `404 + feature_disabled` ⇒ funksjonen er skrudd av for denne fronten.
  SDK-en kaster `FeatureDisabledError` slik at klienten kan gjemme UI
  deterministisk i stedet for å vise en spinner som henger.
- `400 + bad_request` ⇒ Zod-validering feilet på request-body.
- `404 + <thing>_not_found` ⇒ ressursen finnes ikke.
- `501 + not_implemented_in_v1` ⇒ ruten er reservert i kontrakten;
  legacy-endepunktet er fortsatt aktivt (drift-lag for Task #487).

> **Drift-runbook:** for den fulle ende-til-ende-sjekklisten (DNS, SSL,
> CORS, røyk-test, rollback) se
> [`16-new-front-runbook.md`](./16-new-front-runbook.md). Seksjonen
> nedenfor er kortversjonen for utviklere.

## 4. 5-stegs ny-front-oppskrift

Slik tar du opp en helt ny front (f.eks. "vita-pura"):

1. **Opprett fronten i admin.** Multi-front → Fronter → "+ Ny front".
   Sett slug, domene og branding. Default-fronten brukes som fallback
   hvis Host-header ikke matcher.
2. **Velg funksjoner.** Multi-front → "Funksjoner per front" → velg
   fronten i øvre venstre, krys av/på. Du ser `default`/`override`-status
   for hver feature. Lagre.
3. **Lag front-koden.** `cp -R artifacts/storefront-template
   artifacts/storefront-vita-pura`. Sett `VITE_FRONT_SLUG=vita-pura` i
   `.env`. Bygg. Deploy.
4. **Pek domenet.** Multi-front → Fronter → DNS-records — kopier inn de
   foreslåtte A/CNAME/TXT. Vent på provisjonering.
5. **Test kassen.** `curl https://admin/api/storefront/v1/capabilities -H 'X-Front-Slug: vita-pura'` —
   du skal se `features`-blob med dine valg fra steg 2. Ta en testordre
   gjennom fronten.

Ingen admin-deploys i hele løpet. Det er hele poenget.

## 5. Toggling — `front_feature_flags`

Tabellen er enkel og vinner over alt:

```sql
CREATE TABLE front_feature_flags (
  id          uuid PRIMARY KEY,
  front_id    varchar NOT NULL,
  feature_key text    NOT NULL,
  is_enabled  boolean NOT NULL DEFAULT true,
  updated_by  varchar,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (front_id, feature_key)
);
```

Logikken (i `server/services/front-features.ts`):

1. Slå opp eksplisitt rad for `(frontId, featureKey)`.
2. Hvis ingen rad → bruk `defaultEnabled` fra
   `STOREFRONT_FEATURE_CATALOG` i `shared/schema/fronts.ts`.

Resultatet caches 30 sekunder per front i memory (`invalidateFrontFeatureCache`
nullstiller).

### Forskjell fra `feature_flags` (drift-konsoll)

`feature_flags` (Task #454) har segment + rollout-prosent og er ment for
gradvis utrulling av en funksjon på tvers av alle fronter. Den nye
`front_feature_flags` er enklere og er ment for "skru fronten av/på", ikke
"rull ut til 5 % av kunder". De to lever ved siden av hverandre.

## 6. Test-strategi

| Lag                        | Hva testes                                                                  | Plassering                                                  |
| -------------------------- | --------------------------------------------------------------------------- | ----------------------------------------------------------- |
| Kontrakt                   | Roundtrip Zod-parse, alle ruter har skjema og navn i `STOREFRONT_ROUTES`     | `shared/contracts/storefront-v1.test.ts`                    |
| Service                    | `isFrontFeatureEnabled` faller tilbake til default når raden mangler         | `server/services/front-features.test.ts`                    |
| Middleware/routes (HTTP)   | 404 m/`feature_disabled` når av; 200 når på; deterministisk feilformat      | `server/routes/storefront-v1.test.ts`                       |
| SDK                        | Klient kaster `FeatureDisabledError` på 404+feature_disabled                | `packages/storefront-sdk/__tests__/*` (ikke prioritert i Task #487) |

Tester går via `bash scripts/run-tests.sh`, som plukker `*.test.ts` opp
gjennom workspaces.

## 7. Audit-tabell — gjenværende drift fra full separasjon

Task #487 etablerer fundamentet. Nedenfor er det vi BEVISST IKKE har
gjort i denne første runden, slik at du kan plukke det opp senere:

| Drift / TODO                                                                              | Begrunnelse                                                              | Anbefalt neste-steg                                                |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------ |
| `client/src/` (Ditt Produkt-fronten) er ikke fysisk flyttet ut                                | 100+ sider, dypt integrert; flytt vil kreve en egen multi-dag-oppgave    | Lag `artifacts/storefront-royal-tan/` som faktisk Vite-app i T2    |
| Eksisterende public-endepunkter (`/api/articles`, `/api/categories`, `/api/cookie-banner`, `/api/order/create`, `/api/reviews`) er **deprecated** (Task #527) med konkret sunset **2027-06-30T23:59:59Z** (Task #542). Før sunset: 200 + `Deprecation: true` + `Sunset` + `Link: rel="successor-version"` + throttlet warning. Etter sunset: **410 Gone** + JSON-body `{ error: "endpoint_sunset", successor, sunset }` + `Cache-Control: no-store`. | Ditt Produkt-fronten i `artifacts/storefront-royal-tan/` er verifisert migrert til SDK-en og treffer kun `/api/storefront/v1/*`. Gjenstår: `client/src/components/landing/OrderSection.tsx` (POST /api/order/create), `client/src/components/ReviewSection.tsx` (POST /api/reviews), `artifacts/storefront-template/src/pages/Checkout.tsx` (submit), og admin-skjermer som leser via GET /api/articles og /api/categories. | Migrer gjenværende kallere før 2027-06-30; juster `SUNSET_DATE` i `server/middleware/deprecation.ts` om nødvendig |
| `/api/storefront/v1/products`-ruten returnerer tom liste                                   | Det finnes ingen "publisert produkt-katalog" i admin (kun intelligence)  | Definer "katalog"-tabellen og fyll på i en senere task             |
| Admin-skjermer for tracking-events fra v1-ruten                                            | Vi godtar event nå (204), men lagrer dem ikke                            | Pek inn i `fb_event_logs` eller dedikert `tracking_events`-tabell  |
| `POST /checkout/submit` (v1) er en tynn proxy over `/api/order/create`                     | Forwarder via internt re-dispatch så vi gjenbruker fraud/session/Woo-pipelinen | Når legacy fjernes, flytt selve order-handler-funksjonen hit       |
| `POST /portal/auth/request`, `/portal/auth/verify`, `GET /portal/me`, `POST /reviews` (v1) forwarder til legacy | Samme begrunnelse — gjenbruker eksisterende session/rate-limit/SMS-pipeline | Konsolider når legacy-endepunktene fjernes                          |

Audit-rapporten finnes også i commit-meldingen for Task #487.

> **Task #527-oppdatering (#527):** Alle `501 not_implemented_in_v1`-skall i
> kontrakten er nå borte. `POST /checkout/submit`, `POST /portal/auth/request`,
> `POST /portal/auth/verify`, `GET /portal/me`, `POST /reviews` og `POST /consent`
> svarer ekte data. Forwardingsstrategien er dokumentert i
> `server/routes/storefront-v1.ts` (`callLegacy`-helper).

## 8. Ditt Produkt kjører som egen deployment (Task #539)

Tidligere serverte admin-prosessen (`server/index.ts`) både admin-shellet
fra `dist/public/` OG var det eneste som kunne servere fronten. Task #539
deler dette i to fysisk uavhengige deployments slik at admin-deployer
ikke kan ta ned kassen, og motsatt.

### 8.1 Hva bygges

`npm run build` produserer nå fire artefakter:

| Artefakt                          | Hva er det                                              | Hvem deployer det |
| --------------------------------- | ------------------------------------------------------- | ----------------- |
| `dist/public/`                    | Admin-shellets statiske bundle                          | Admin             |
| `dist/index.cjs`                  | Admin-Express (alt API + `/api/storefront/v1/*`)        | Admin             |
| `dist/royal-tan/`                 | Ditt Produkt-fronten (Vite-build fra `artifacts/storefront-royal-tan/`) | Ditt Produkt |
| `dist/storefront-royal-tan.cjs`   | Tynn Express som KUN serverer `dist/royal-tan/`         | Ditt Produkt         |

De to deployments deler ingen prosess, ingen sessions og ingen
node_modules — kun TCP/HTTPS via `/api/storefront/v1/*`.

### 8.2 Slik kjøres Ditt Produkt-deploymenten

```sh
# Bygg én gang
npm run build

# Deploy `dist/storefront-royal-tan.cjs` + `dist/royal-tan/` sammen.
# Start-kommando i deployment-targetet:
NODE_ENV=production \
  STOREFRONT_DIST_DIR=./dist/royal-tan \
  STOREFRONT_ADMIN_BASE_URL=https://admin.matrixcore.no \
  STOREFRONT_FRONT_SLUG=royal-tan \
  PORT=8080 \
  node dist/storefront-royal-tan.cjs
```

`STOREFRONT_DIST_DIR` er valgfri — fronten leter etter `./royal-tan/`
ved siden av seg som default. `STOREFRONT_FRONT_SLUG` defaulter til
`"royal-tan"`.

**`STOREFRONT_ADMIN_BASE_URL` er kritisk fra og med Task #568.** Den
brukes til **runtime-injeksjon** av `window.__MATRIXCORE__` i
`index.html`, slik at SDK-en i bundlen leser admin-URL-en derfra i
stedet for fra en `VITE_MATRIXCORE_BASE_URL` på build-tid. Konsekvenser:

- Admin kan flyttes til staging / blue-green / nytt domene ved å bare
  endre env-variabelen og **restarte storefront-prosessen** — ingen
  rebuild av `dist/royal-tan/` er nødvendig.
- Hvis env-en ikke er satt, dropper serveren `baseUrl` ut av snippet,
  og SDK-en (`artifacts/storefront-royal-tan/src/lib/sdk.ts`) feiler
  tydelig med en melding som peker på både runtime- og build-tid-
  konfig — ingen "stille" `fetch("undefined/...")`-kall.

`/healthz` returnerer `{ ok, service, distDir, adminBaseUrl, frontSlug,
slugSource, time }`, og `/config.json` speiler runtime-config (`{
baseUrl, frontSlug, slugSource }`) så drift kan verifisere injeksjonen
uten å parse HTML.

**`STOREFRONT_FRONT_SLUG` er nå runtime også (Task #2176).** Tidligere
ble slug-en bundlet inn på build-tid via `VITE_FRONT_SLUG`; nå
injiseres den ved hver request inn i `window.__MATRIXCORE__.frontSlug`
fra env-variabelen, akkurat som `baseUrl`. Konsekvenser:

- Én bundle kan serveres som hvilken som helst front bare ved å bytte
  `STOREFRONT_FRONT_SLUG` og restarte storefront-prosessen — ingen
  rebuild av Vite-bundlen er nødvendig per kunde.
- `slugSource` rapporterer hvor slug-en kom fra:
  - `runtime` — eksplisitt env (eller hentet via
    `STOREFRONT_BOOTSTRAP_ADMIN_URL` fra admin)
  - `default` — fall-back til `"royal-tan"` (env+bootstrap begge tomme)
  - `build` — reservert for SDK-init i klient-bundlen når
    `VITE_FRONT_SLUG` brukes (kun i `npm run dev` uten runtime-injektor)
- SDK-en (`packages/storefront-sdk` + storefront-template/royal-tan
  sdk.ts) leser i prioritert rekkefølge:
  `window.__MATRIXCORE__.frontSlug` > `import.meta.env.VITE_FRONT_SLUG`
  > kast tydelig feil. Samme rekkefølge gjelder for `baseUrl`.
- Storefront-template henter i tillegg `/api/storefront/v1/theme` ved
  app-mount (`bootstrapTheme()` i `lib/theme-bootstrap.ts`) og applikerer
  primær-farge, logo, favicon og portal-farger som CSS custom properties
  på `:root` (`--mc-primary`, `--mc-logo-url`, `--mc-portal-*`, …). Det
  gjør at samme bundle kan se forskjellig ut per slug uten kode-tilpasning.
  Feiler API-kallet faller vi stille tilbake til en nøytral default.

#### 8.2.1 Hvordan injeksjonen fungerer

Ved hver request på `/`, `/index.html` og SPA-fallback:

1. Serveren leser `dist/royal-tan/index.html` (cachet etter første
   read — bundlen endrer seg uansett ikke uten en restart, og restart
   plukker opp ny env).
2. Inni `<head>` settes `<script>window.__MATRIXCORE__={
   "frontSlug":"…","baseUrl":"…"};</script>` før Vite-modulen.
3. SDK-init-koden i `sdk.ts` leser `window.__MATRIXCORE__` først, og
   faller tilbake til `import.meta.env.VITE_*` i ren `npm run dev`-
   modus. Hvis hverken finnes — kast.

Snippet-en JSON-koder verdier og escaper `<` til `\u003c` slik at en
admin-URL aldri kan bryte ut av `<script>`-blokken.

### 8.3 Slik snakker fronten med admin (CORS)

Fronten lever på et annet origin enn admin (f.eks.
`https://royal-tan.no` ↔ `https://admin.matrixcore.no`). Admin-Express
har derfor en eksplisitt CORS-håndterer på `/api/storefront/v1/*`:

- Konfigurert via env-variabel på admin-deploymenten:
  ```
  STOREFRONT_ALLOWED_ORIGINS=https://royal-tan.no,https://staging.royal-tan.no
  ```
  Komma-separert liste over origins som får eksponert
  `Access-Control-Allow-Origin` (som speil — ikke `*`).
- OPTIONS-preflight returnerer `204` med
  `Allow-Methods: GET,POST,OPTIONS` og
  `Allow-Headers: Content-Type,X-Front-Slug,X-Front-Id,Authorization`.
- Storefront-kontrakten er stateless og bruker `X-Front-Slug` i stedet
  for cookies — vi setter derfor IKKE
  `Access-Control-Allow-Credentials`.
- CSRF-vernet i `server/routes.ts` har en eksplisitt unntakssti for
  `/api/storefront/v1/*` — det er bygget for samme-opprinnelses
  session-cookies og er ikke relevant for kontrakten.
- I dev (`NODE_ENV !== "production"`) speiles enhver Origin slik at
  lokal Vite-front på `http://localhost:5181` kan kalle admin på
  `http://localhost:5000` uten ekstra konfig.

### 8.4 Hva admin fortsatt server statisk

Admin-prosessens `serveStatic` i `server/static.ts` peker fortsatt på
`dist/public/` — admin-shellet. Den HAR aldri visst om
`dist/royal-tan/` og det forblir slik. Hele Ditt Produkt-bundlen
ekistererer nå utelukkende som artefakt for storefront-deploymenten.

### 8.5 Operasjonelle gevinster

- **Independent rollback.** Ditt Produkt kan rulles tilbake på domenet sitt
  uten å røre admin-instansen, og motsatt.
- **Mindre blast radius.** En migrasjon eller restart i admin gir ikke
  503 i kassen — kun kortvarig API-feil som SDK-en kan vise tomtilstand
  for via `FeatureDisabledError`/`StorefrontApiError`.
- **Raskere kald-start for fronten.** Storefront-bundlen er ~10× mindre
  enn admin-bundlen og bruker ikke DB/queue ved oppstart.
- **Klar drift-grense.** Logging og helsesjekk for fronten er
  `/healthz` på storefront-prosessen, ikke skjult inni admin.

### 8.6 Hva som GJENSTÅR (drift fra Task #539)

| Drift / TODO                                                                | Anbefalt neste-steg                                                |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| ~~`dist/royal-tan/`-bundlen leser `VITE_MATRIXCORE_BASE_URL` på build-tid~~ | **Løst i Task #568** — runtime-injeksjon via `window.__MATRIXCORE__` (se §8.2) |
| Replit deployment-targetet i `.replit` peker fortsatt på admin-bundlen      | Plattform-konfig — krever en separat deployment-config-task        |
| Admin-shell og legacy `client/src/`-fronten serveres fortsatt fra samme bundle | Avhengig av at den «store» fronten fysisk flyttes ut av `client/src/` |
