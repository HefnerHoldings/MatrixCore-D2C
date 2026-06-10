# 18 — Front-til-backend-integrasjon

> Status: integrasjons-veiledning for utviklere som skal koble en
> storefront-front opp mot MatrixCORE-backend. Komplementerer:
> `01-multi-front.md` (modell), `14-front-vs-admin.md` (kontrakt-laget),
> `15-storefront-restart-hook.md` (deploy-hook), `16-new-front-runbook.md`
> (operativ ende-til-ende-sjekkliste).
>
> Denne fila svarer på *ett* spørsmål: «Hva må fronten gjøre for at alle
> backend-funksjoner i MatrixCORE faktisk virker?» Bruk runbooken for
> rekkefølgen i drift; bruk denne for *hva* du faktisk trenger å vite
> som utvikler eller integrator.

---

## 1. Kontrakt-grensen i ett bilde

```
┌──────────────────────────────┐         HTTPS           ┌──────────────────────────────┐
│  Storefront-prosess          │   /api/storefront/v1/*  │  Admin-prosess               │
│  (artifacts/storefront-*)    │  ────────────────────►  │  (server/index.ts)           │
│                              │  X-Front-Slug: <slug>   │                              │
│  - Vite-bundle + theme       │  cookies: include       │  - Front-resolver            │
│  - @matrixcore/storefront-sdk│                         │  - Feature-gate middleware   │
│  - window.__MATRIXCORE__     │  ◄────────────────────  │  - Forretningslogikk         │
│    (runtime-injisert)        │  JSON / 4xx-feilformat  │  - Postgres + Drizzle        │
└──────────────────────────────┘                         └──────────────────────────────┘
```

Tre viktige regler:

1. **Fronten snakker KUN gjennom `/api/storefront/v1/*`.** Aldri direkte
   mot `/api/admin/*`, `/api/order/create` (legacy), DB eller andre
   private ruter. Kontrakten er Zod-typet i
   `shared/contracts/storefront-v1.ts`.
2. **All backend-funksjonalitet er feature-gated per front.** Hver
   front velger hva den vil bruke i `Multi-front → Funksjoner per front`
   (lagres i `front_feature_flags`). Skrudd av ⇒ `404 feature_disabled`.
3. **Ingen build-tid-konfig av URL/slug.** `baseUrl` og `frontSlug`
   injiseres i hver request fra storefront-prosessen via
   `window.__MATRIXCORE__`. Bytte av admin-domene = restart, ikke
   rebuild.

---

## 2. Hva fronten må levere — minimum-sett

Uansett hvor mye eller lite av MatrixCORE fronten vil bruke, må disse
fem tingene være på plass:

| Krav                                              | Hvor det settes                                    | Hvorfor                                                 |
| ------------------------------------------------- | -------------------------------------------------- | ------------------------------------------------------- |
| **Riktig host** mappet til front i admin          | `fronts.domain` + `host_aliases` (DB)              | Admin-resolveren plukker rett `frontId` per request     |
| **Storefront-prosess** med runtime-env            | Storefront-deploy: `STOREFRONT_*`                  | Injisere `window.__MATRIXCORE__` i `index.html`         |
| **CORS-allowlist på admin**                       | Admin-deploy: `STOREFRONT_ALLOWED_ORIGINS`         | Browser blokkerer ellers alle requests fra fronten      |
| **`@matrixcore/storefront-sdk`** brukt i bundlen  | `packages/storefront-sdk` (intern workspace)       | Single source for typer, URL-er og feilhåndtering       |
| **`X-Front-Slug`-header** på hver API-request     | SDK-en setter det automatisk                       | Resolveren plukker rett `frontId` også uten host-match  |

Minst én front i `system_settings.default_front_id` må peke på en
"fallback"-front. Hvis Host-headeren ikke matcher noe, bruker admin den
default-fronten — *ikke* en feilside. Konsekvensen er at en glemt
`host_aliases` typisk ser ut som «min nye front viser Ditt Produkt-content».

---

## 3. Runtime-konfig — `window.__MATRIXCORE__`

Storefront-prosessen (`server/storefront-server.ts` → `dist/storefront-royal-tan.cjs`)
injiserer denne snippeten i `<head>` på hver `/`, `/index.html` og
SPA-fallback:

```html
<script>window.__MATRIXCORE__={"baseUrl":"https://admin.matrixcore.no","frontSlug":"vita-pura"};</script>
```

SDK-en leser i prioritert rekkefølge:

1. `window.__MATRIXCORE__.baseUrl` / `frontSlug` (runtime — prod)
2. `import.meta.env.VITE_MATRIXCORE_BASE_URL` / `VITE_FRONT_SLUG` (kun `npm run dev`)
3. Kast tydelig feil

Konsekvenser du må vite om:

- **Bytte av admin-URL = restart storefront-prosessen.** Ikke rebuild.
- **Én bundle, mange fronter.** Samme `dist/storefront-royal-tan.cjs`-binær
  serverer hva som helst hvis `STOREFRONT_DIST_DIR` + `STOREFRONT_FRONT_SLUG`
  byttes. Dette er foreløpig den eneste støttede måten å tilby flere
  fronter på (per-slug-binær er fremtids-arbeid; se
  `14-front-vs-admin.md` §8.6 og `16-new-front-runbook.md` §5).
- **Helse-endepunkt.** `GET /healthz` på storefront-prosessen returnerer
  `{ ok, service, distDir, adminBaseUrl, frontSlug, slugSource, time }`.
  `GET /config.json` speiler runtime-config så drift kan verifisere uten
  å parse HTML.

`slugSource` rapporterer hvor slug-en kom fra:
- `runtime` — eksplisitt env (eller hentet via
  `STOREFRONT_BOOTSTRAP_ADMIN_URL` fra admin)
- `default` — fall-back til `"royal-tan"` (env+bootstrap begge tomme)
- `build` — kun i `npm run dev` med `VITE_FRONT_SLUG`

---

## 4. SDK — slik snakker fronten med backend

Bundle bruker `@matrixcore/storefront-sdk` (workspace-pakke i
`packages/storefront-sdk/`). Mønsteret er det samme i alle fronter:

```ts
// artifacts/storefront-<slug>/src/lib/sdk.ts
import { createStorefrontClient, readRuntimeStorefrontConfig } from "@matrixcore/storefront-sdk";

const cfg = readRuntimeStorefrontConfig();
const baseUrl =
  cfg?.baseUrl ?? import.meta.env.VITE_MATRIXCORE_BASE_URL ?? throwHelpfulError();
const frontSlug =
  cfg?.frontSlug ?? import.meta.env.VITE_FRONT_SLUG ?? throwHelpfulError();

export const sdk = createStorefrontClient({ baseUrl, frontSlug });
```

Klienten:
- Setter `Accept: application/json` og `X-Front-Slug: <slug>` på hver
  request. Front-resolveren på admin bruker `X-Front-Slug` (ikke
  cookies) til å plukke `frontId` — kontrakten er stateless.
- Sender `credentials: "include"` i fetch-opsjonene. Admin-Express
  setter likevel **ikke** `Access-Control-Allow-Credentials` på
  `/api/storefront/v1/*` (se `server/routes.ts` rundt linje 195) —
  browseren leverer altså ikke cookies inn til kontrakten i prod. All
  identifisering skjer via `X-Front-Slug` + request-body. Ikke bygg
  funksjonalitet som forutsetter at storefront-cookies (`mc_segment`
  m.fl.) følger med inn på admin-API-et over CORS.
- Validerer respons mot Zod-schema når `NODE_ENV !== "production"`.
- Kaster `FeatureDisabledError` på `404 + feature_disabled` slik at UI
  kan vise tom-tilstand deterministisk i stedet for spinner.
- Kaster `StorefrontApiError` med `.status` og `.code` på alt annet.
  Klienten har **ingen innebygd retry-logikk** — UI må selv håndtere
  retry på `5xx` / `429` hvis det er ønskelig.

### Feilformat (alt under `/api/storefront/v1/*`)

```json
{ "error": "feature_disabled", "feature": "reviews", "front": "vita-pura" }
```

| HTTP                              | Hva det betyr                              | Hva fronten skal gjøre                        |
| --------------------------------- | ------------------------------------------ | --------------------------------------------- |
| `404 + feature_disabled`          | Feature er av i `front_feature_flags`      | Skjul UI-blokken; ikke retry                  |
| `400 + bad_request`               | Zod-validering feilet på request-body      | Vis valideringsfeil; logg `details`           |
| `404 + <thing>_not_found`         | Ressursen finnes ikke                      | 404-side / tom-tilstand                       |
| `429 + rate_limited`              | Rate-limit slo til (typisk SMS-kode)       | Vis "vent X sekunder" og retry-knapp          |
| `5xx`                             | Backend-feil                               | Vis fallback-banner; UI må selv retries       |

### Theme-bootstrap (anbefalt mønster)

Storefront-template kaller `bootstrapTheme()` ved app-mount
(`artifacts/storefront-template/src/lib/theme-bootstrap.ts`). Den
henter `/api/storefront/v1/theme` og setter CSS custom properties på
`:root`:

| Variabel                  | Hva den styrer                              |
| ------------------------- | ------------------------------------------- |
| `--mc-primary`            | Primær-farge (hex)                          |
| `--mc-logo-url`           | `url(...)` for `background-image`           |
| `--mc-favicon-url`        | Favicon-URL (settes også på `<link rel>`)   |
| `--mc-font-heading`       | Heading-font-family                         |
| `--mc-font-body`          | Body-font-family                            |
| `--mc-portal-bg`          | Portal-shell-bakgrunn                       |
| `--mc-portal-card`        | Portal-kort-bakgrunn                        |
| `--mc-portal-card-deep`   | Portal-kort-bakgrunn (dyp variant)          |
| `--mc-portal-text`        | Portal-tekst                                |
| `--mc-portal-text-muted`  | Portal-muted-tekst                          |
| `--mc-portal-border`      | Portal-border                               |

Konsekvens: samme bundle ser forskjellig ut per slug *uten* kode.
Branding-endring = lagre i admin → fronten plukker det opp ved neste
mount. Faller `/theme` ut: fronten bruker en nøytral default — kassen
fortsetter å virke.

---

## 5. Backend-funksjoner og deres feature-gates

Hver kapabilitet i MatrixCORE er en bryter i
`STOREFRONT_FEATURE_KEYS` (`shared/schema/fronts.ts` linje ~1249) med
metadata i `STOREFRONT_FEATURE_CATALOG` (samme fil, linje ~1308).
Hvilke kontrakt-ruter som faktisk gates av hvilken feature er
sannhets-kilden i `ROUTE_FEATURE_GATES`
(`shared/contracts/storefront-v1.ts` linje ~1202) — server-middleware
og `getCapabilities()`-svaret leser begge derfra.

### 5.1 Kontrakt-ruter med eksplisitt gate

Disse rutene returnerer `404 feature_disabled` om flagget er av:

| Rute (`StorefrontRouteName`) | HTTP                              | Feature-key               |
| ---------------------------- | --------------------------------- | ------------------------- |
| `checkoutDraft`              | `POST /checkout/drafts`           | `checkout`                |
| `checkoutSubmit`             | `POST /checkout/submit`           | `checkout`                |
| `checkoutExpressStart`       | `POST /checkout/express/start`    | `checkout`                |
| `portalAuthRequest`          | `POST /portal/auth/request`       | `customer_portal`         |
| `portalAuthVerify`           | `POST /portal/auth/verify`        | `customer_portal`         |
| `portalMe`                   | `GET /portal/me`                  | `customer_portal`         |
| `reviewList`                 | `GET /reviews`                    | `reviews`                 |
| `reviewSubmit`               | `POST /reviews`                   | `reviews`                 |
| `reviewVideoUploadUrl`       | `POST /reviews/video/upload-url`  | `reviews`                 |
| `reviewVideoSubmit`          | `POST /reviews/video`             | `reviews`                 |
| `reviewVideoList`            | `GET /reviews/video`              | `reviews`                 |
| `cookieBanner`               | `GET /cookie-banner`              | `cookie_banner`           |
| `trackingEvent`              | `POST /tracking/event`            | `tracking_pixels`         |
| `bundleList`                 | `GET /bundles`                    | `bundles`                 |
| `exitIntent`                 | `GET /exit-intent`                | `exit_intent`             |
| `exitIntentLead`             | `POST /exit-intent/lead`          | `exit_intent`             |
| `segmentHero`                | `GET /segment-hero`               | `segment_personalization` |
| `quizBySlug`                 | `GET /quizzes/:slug`              | `quiz`                    |
| `quizStart`                  | `POST /quizzes/:slug/start`       | `quiz`                    |
| `quizAnswers`                | `POST /quizzes/:slug/answers`     | `quiz`                    |
| `tryOnCreate`                | `POST /try-on/session`            | `try_on`                  |
| `tryOnGet`                   | `GET /try-on/session/:id`         | `try_on`                  |
| `liveShowBySlug`             | `GET /live/:slug`                 | `live_shopping`           |
| `liveShowEvent`              | `POST /live/:slug/event`          | `live_shopping`           |
| `liveShowLive`               | `GET /live/:slug/stream`          | `live_shopping`           |

### 5.2 Features uten dedikert gate-rute

Disse styrer atferd inni andre ruter (typisk `/capabilities`,
`/portal/*` eller side-effekter på `/checkout/submit`) eller helt utenfor
kontrakten (jobs, webhooks). UI bør sjekke `capabilities.features.<key>`
før det rendrer den tilhørende blokken.

| Feature-key                          | Hvor den slår inn                                                          | Default |
| ------------------------------------ | -------------------------------------------------------------------------- | ------- |
| `subscriptions`                      | Abonnement-felt i `/portal/me` + auto-fornyelses-jobber                    | på      |
| `loyalty`                            | Poeng/rabatt-stiger i `/portal/me` og kasse-respons                        | av      |
| `partner_portal`                     | Egen sub-app under `/api/partner/*` (ikke storefront-v1)                   | av      |
| `self_service_refunds`               | Refusjons-knapp i `/portal/me` ordre-detaljer                              | av      |
| `ai_recommendations`                 | Anbefalings-blokker i `/products` og `/articles`                           | av      |
| `exit_intent_chat`                   | Chat-bot på checkout (separat fra `exit_intent` popup)                     | av      |
| `csat`                               | Post-purchase CSAT-skjema (egen e-post-trigger + signert lenke)            | av      |
| `return_portal`                      | RMA-flyt i `/portal/me`                                                    | av      |
| `bnpl_methods`                       | Klarna pay_later/over_time + Vipps Senere som valg i kasse-respons         | av      |
| `replenishment_prediction`           | ~7-dager-før-tomt-varsler (e-post/SMS) med ferdig handlekurv-lenke         | av      |
| `quiz_conversion_funnel`             | Auto-rabatt-kode + e-post når quiz-svar treffer regel                      | av      |
| `survey_builder`                     | Undersøkelse-bygger med signerte engangs-lenker rendret av storefronten    | av      |
| `survey_ai_assistant`                | AI-assistent + sentiment-evaluator i undersøkelse-bygger (admin-side)      | av      |
| `vita_pura_satisfaction_survey_2026` | Aktiverer Ditt Selskap kunde-tilfredshets-undersøkelse 2026                   | av      |
| `gift_card_balance_system`           | Saldo-baserte gavekort på tvers av fronter (kasse + portal)                | av      |
| `min_side_gift_cards`                | Vis kundens gavekort med saldo + utløp på `/min-side`                      | av      |
| `invoice_verification`               | Krev SMS-kode + nummer-oppslag før faktura-kjøp slipper gjennom            | av      |

`GET /capabilities` returnerer den effektive feature-mappen per front
— fronten bør hente den én gang ved app-mount og bruke den for å
kondisjonelt rendre UI (i stedet for å treffe en gated rute og fange
`FeatureDisabledError`). Hver bryter har `severity`
(`required` / `recommended` / `optional`) som admin-UI bruker til å
advare drift før de skrur av en `required`-feature.

---

## 6. Hva fronten *ikke* skal gjøre

| Anti-pattern                                                          | Hvorfor det er galt                                                          | Riktig vei                                                                 |
| --------------------------------------------------------------------- | ---------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Branche på `front.slug` i komponenter                                 | Branding-endring krever da kode-deploy                                       | Les `theme.primaryColor`/`logoUrl` fra `/theme`                            |
| Treffe `/api/admin/*` direkte                                         | Krever admin-auth; ingen kontrakt; bryter under release                      | Bruk `/api/storefront/v1/*` via SDK                                        |
| Anta at storefront-cookies (`mc_segment` etc.) leses av kontrakten   | Admin setter ikke `Access-Control-Allow-Credentials` på `/api/storefront/v1/*` — cookies dropper på CORS | Send all kontekst eksplisitt i request-body / `X-Front-Slug` |
| Pinne `STOREFRONT_FRONT_SLUG` på build-tid via `VITE_FRONT_SLUG`      | Bryter «én bundle, mange fronter»-modellen                                   | Sett `STOREFRONT_FRONT_SLUG` runtime; `VITE_*` kun for `npm run dev`       |
| Hardkode admin-URL i konstanter                                       | Bytte av admin-domene krever rebuild                                         | Les fra `window.__MATRIXCORE__.baseUrl`                                    |
| Skrive direkte til DB-tabeller fra fronten                            | Fronten har ingen DB-tilgang — det er hele poenget med separasjonen          | Send via `/api/storefront/v1/*`, eller ny ruten må legges der              |
| Anta at pris-felter er kroner                                         | DB lagrer ØRE; kontrakten returnerer feltet som `priceMinor` (minor units / øre) | Format med `formatCurrency(priceMinor, currency)` på fronten              |
| Treffe legacy-endepunkter (`/api/order/create`, `/api/reviews`, …)    | Sunset 2027-06-30 (se `14-front-vs-admin.md` §7)                             | Bruk SDK-ekvivalent under `/api/storefront/v1/*`                           |

---

## 7. Sjekkliste — er fronten klar for backend-funksjoner?

Kjør gjennom denne før du sier «fronten er klar»:

- [ ] Front-rad finnes i `fronts` med riktig `slug`, `domain`,
      `host_aliases`, branding, og `is_active = true`.
- [ ] `front_feature_flags` har overrides for de funksjonene som skal
      avvike fra default. Verifisert via
      `curl .../api/storefront/v1/capabilities -H 'X-Front-Slug: <slug>' | jq .features`.
- [ ] Storefront-prosessen kjører med riktig `STOREFRONT_DIST_DIR`,
      `STOREFRONT_FRONT_SLUG`, `STOREFRONT_ADMIN_BASE_URL`,
      `STOREFRONT_PUBLIC_URL`. Verifisert via
      `curl https://<domene>/healthz`.
- [ ] `STOREFRONT_ALLOWED_ORIGINS` på admin inneholder fronten sitt
      origin. Admin er restartet etter env-endringen. Verifisert via
      OPTIONS-preflight (se `16-new-front-runbook.md` §2.7).
- [ ] Bundlen importerer `@matrixcore/storefront-sdk` og bruker
      `readRuntimeStorefrontConfig()` for `baseUrl` + `frontSlug`.
      Ingen direkte `fetch()`-kall mot admin.
- [ ] Theme bootstrappes ved mount og setter `--mc-*` custom
      properties.
- [ ] `/api/storefront/v1/{capabilities, theme, products}` returnerer
      200 med ekte data.
- [ ] En faktisk testordre går gjennom kassen og lander i admin med
      riktig `frontId`.
- [ ] `Multi-front → Storefront-helse` viser grønt for fronten.

Når alle bokser er krysset av: fronten kan bruke alle
backend-funksjoner som er aktivert i `front_feature_flags`.

---

## 8. Når denne fila må oppdateres

- Ny feature legges til i `STOREFRONT_FEATURE_KEYS` /
  `STOREFRONT_FEATURE_CATALOG` ⇒ oppdater §5.1 (hvis den får dedikert
  rute via `ROUTE_FEATURE_GATES`) eller §5.2 (hvis den styrer
  atferd inni andre ruter).
- Nytt endepunkt under `/api/storefront/v1/*` ⇒ oppdater §5.1 og
  kontrakt-tabellen i `14-front-vs-admin.md` §3.
- Endring i runtime-injeksjons-formatet (`window.__MATRIXCORE__`) ⇒
  oppdater §3 og SDK-init-koden i `packages/storefront-sdk/src/index.ts`.
- Ny CSS custom property fra `bootstrapTheme()` ⇒ oppdater §4.
- Ny obligatorisk env-variabel på storefront- eller admin-prosessen ⇒
  oppdater både §2 her og env-tabellen i `16-new-front-runbook.md` §4.
