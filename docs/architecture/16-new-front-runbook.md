# 16 — Runbook: Sett opp en ny front

> Status: operasjonell sjekkliste for drift. Komplementerer
> `01-multi-front.md` (modell), `14-front-vs-admin.md` (kontrakt +
> deployment-arkitektur) og `18-front-backend-integration.md`
> (utvikler-perspektiv: SDK, runtime-config, feature-gates). Hvis noe i
> denne runbooken motsier de andre, er **denne** sannhetskilden for
> *driftsflyten*; modellbeslutningene ligger fortsatt i
> `01-multi-front.md`.

Denne filen er en ende-til-ende oppskrift for å ta opp en helt ny front
(f.eks. `vita-pura`, `winter-glow`, `storefront-demo-merke`) i
produksjon. Hvert steg har et entydig ferdig-kriterium og en `curl` /
SQL-verifikasjon. Gå sekvensielt — neste steg forutsetter at forrige er
grønt.

---

## 0. Forutsetninger

- Admin-deploy kjører og har en frisk `system_settings`-rad
  (default-front finnes — se `00-overview.md`).
- DNS-leverandør er identifisert (Cloudflare, Loopia, etc.) og du har
  CNAME/A/TXT-tilgang.
- Replit-deploy-targetet for `dist/storefront-<slug>.cjs` er forberedt
  (eller du gjenbruker `dist/storefront-royal-tan.cjs`-targetet med ny
  env — se §5).
- `STOREFRONT_DEPLOY_ALLOW_INSECURE` er **ikke** satt i prod (det er
  kun en lokal bypass).

---

## 1. Sjekkliste — fra null til live

| #   | Steg                                       | Hvor utføres                                            | Ferdig når                                                                           |
| --- | ------------------------------------------ | ------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| 1   | Opprett front i admin                      | `Multi-front → Fronter → + Ny front`                    | Raden finnes i `fronts` med `slug`, `domain`, branding                                |
| 2   | Velg features per front                    | `Multi-front → Funksjoner per front`                    | `front_feature_flags` har overrides; `GET /capabilities` reflekterer valg            |
| 3   | DNS — pek domenet på storefront-deployment | DNS-leverandør                                          | `dig +short <domene>` returnerer Replit-IP/CNAME                                     |
| 4   | SSL — provisjoner sertifikat               | Replit-deploy (Let's Encrypt automatisk)                 | `curl -I https://<domene>` returnerer 200/301 med gyldig cert                        |
| 5   | Bygg storefront-bundle                     | Lokalt eller CI: `npm run build`                        | `dist/<slug>/index.html` finnes og inneholder Vite-bundle                            |
| 6   | Deploy storefront-prosessen                | Replit-deploy med `STOREFRONT_*`-env                    | `https://<domene>/healthz` returnerer 200 med riktig `frontSlug` + `adminBaseUrl`    |
| 7   | CORS-allowlist på admin                    | Admin-deploy: `STOREFRONT_ALLOWED_ORIGINS` env          | Preflight OPTIONS fra fronten returnerer 204 + speilet `Allow-Origin`                |
| 8   | Røyk-test ende-til-ende                    | `curl` mot kontrakt + manuell kasse-test                | Capabilities, theme, products, checkout-draft alle returnerer 200                    |
| 9   | Overvåking                                 | `Multi-front → Storefront-helse`                        | Scheduler `storefront-health-check` viser grønt                                       |
| 10  | Rollback-plan dokumentert                  | Denne runbooken §7                                      | Drift vet hvilken kommando + kanal de skal trekke i hvis fronten faller              |

---

## 2. Stegene i detalj

### Steg 1 — Opprett front i admin

Logg inn i admin → `Multi-front → Fronter → + Ny front`. Felt som er
viktige:

- `slug` — kort, snake-case, må være unik. Brukes både i URL-er internt
  og i `X-Front-Slug`-headeren. Kan ikke endres senere uten ekstra
  arbeid.
- `domain` — hovedhost (uten protokoll). F.eks. `vitapura.no`.
- `host_aliases` — alternative host-headers som skal mappe til samme
  front (`www.vitapura.no`, `vita-pura.no`).
- `is_default` — la stå false. Default-fronten settes via
  `system_settings.default_front_id` og bør pekes mot en "tom" front.
- `is_active` — true når du er klar til å gå live.

Verifiser i DB:

```sql
SELECT id, slug, domain, host_aliases, is_default, is_active
FROM fronts WHERE slug = '<slug>';
```

### Steg 2 — Velg features per front

`Multi-front → Funksjoner per front` lister katalogen fra
`STOREFRONT_FEATURE_CATALOG` (`shared/schema/fronts.ts`). Hver toggle
viser `default` (fra katalogen) eller `override` (fra
`front_feature_flags`). Lagre.

Resultatet caches 30 sekunder per front; trenger du å se endringen
umiddelbart, vent eller restart admin-prosessen.

### Steg 3 — DNS

Pek hovedhost mot Replit-deploymentens fasade. Eksempel for
Cloudflare:

| Type   | Navn        | Verdi                              | TTL   |
| ------ | ----------- | ---------------------------------- | ----- |
| CNAME  | `vitapura.no` | `<deploy-id>.replit.app`         | 300   |
| CNAME  | `www`       | `vitapura.no`                      | 300   |

`dig +short vitapura.no` skal returnere CNAME-en. Vent på propagering
(typisk < 5 min på Cloudflare).

### Steg 4 — SSL

Replit-deploy bestiller Let's Encrypt automatisk når domenet peker
riktig. Verifiser:

```bash
curl -sI https://vitapura.no/healthz | head -5
```

Forventet: `HTTP/2 200`. Hvis du får `526` eller cert-feil, vent 1–2
minutter til og prøv igjen.

### Steg 5 — Bygg storefront-bundle

`npm run build` produserer i dag (`script/build.ts`) **fast-navngitte**
artefakter:

| Artefakt                          | Hvor kommer det fra                              |
| --------------------------------- | ------------------------------------------------ |
| `dist/public/`                    | Admin-shell (`vite build` på root)               |
| `dist/index.cjs`                  | Admin-Express                                    |
| `dist/royal-tan/`                 | `artifacts/storefront-royal-tan/` (Vite)         |
| `dist/storefront-royal-tan.cjs`   | Tynn Express som server `dist/royal-tan/`        |
| `dist/portal/`                    | Generisk partner-portal (alle partnere deler)    |

**Det finnes ennå ikke noen automatisk per-slug-server-binær.** For en
ny front har du to alternativer:

1. **Anbefalt i dag — gjenbruk `dist/storefront-royal-tan.cjs`-binæren.**
   Den er slug-agnostisk: den server hva enn `STOREFRONT_DIST_DIR`
   peker på, og rapporterer `STOREFRONT_FRONT_SLUG` fra env. Du
   trenger derfor *bare* en ny Vite-bundle:
   ```bash
   cp -R artifacts/storefront-template artifacts/storefront-vita-pura
   # Sett VITE_FRONT_SLUG=vita-pura i .env (kun for lokal `npm run dev`).
   # Bygg den nye fronten ved siden av Ditt Produkt:
   npx vite build \
     --config artifacts/storefront-vita-pura/vite.config.ts \
     --outDir ../../dist/vita-pura
   # Resten (admin + Ditt Produkt + server) bygges som vanlig:
   npm run build
   ```
2. **Framtidig — egen per-slug-server-binær.** Når vi får mange fronter
   bør `script/build.ts` generalisere `buildStorefrontServer()` til å
   loope over alle aktive fronter og emitte
   `dist/storefront-<slug>.cjs` per stk. Det er **ikke implementert
   ennå** (se "Hva som GJENSTÅR" i `14-front-vs-admin.md` §8.6).

**Merk:** `VITE_*`-variabler er kun for lokal `npm run dev`. I prod
injiseres `window.__MATRIXCORE__` fra `STOREFRONT_*`-env på
storefront-prosessen ved hver request — bundlen er identisk på tvers av
miljøer.

### Steg 6 — Deploy storefront-prosessen

Sett følgende env på Replit-deploymentens "run"-target og pek på den
eksisterende `storefront-royal-tan.cjs`-binæren (den er slug-agnostisk;
se §5):

```sh
NODE_ENV=production \
STOREFRONT_DIST_DIR=./dist/vita-pura \
STOREFRONT_ADMIN_BASE_URL=https://admin.matrixcore.no \
STOREFRONT_FRONT_SLUG=vita-pura \
STOREFRONT_PUBLIC_URL=https://vitapura.no \
PORT=8080 \
node dist/storefront-royal-tan.cjs
```

(Når per-slug-binær lander — se §5 alternativ 2 — kan filnavnet byttes
til `dist/storefront-<slug>.cjs`. Selve env-overstyringene forblir de
samme.)

Verifiser:

```bash
curl -s https://vitapura.no/healthz | jq
# { "ok": true, "service": "storefront", "distDir": "./dist/vita-pura",
#   "adminBaseUrl": "https://admin.matrixcore.no", "frontSlug": "vita-pura", ... }

curl -s https://vitapura.no/config.json | jq
# { "baseUrl": "https://admin.matrixcore.no", "frontSlug": "vita-pura" }
```

### Steg 7 — CORS-allowlist på admin

Storefront-prosessen lever på et annet origin enn admin. Legg fronten
til admin-deploymentens env:

```sh
STOREFRONT_ALLOWED_ORIGINS=https://royal-tan.no,https://vitapura.no,https://staging.vitapura.no
```

Restart admin-prosessen så env leses inn. Verifiser preflight:

```bash
curl -sS -X OPTIONS \
  -H 'Origin: https://vitapura.no' \
  -H 'Access-Control-Request-Method: POST' \
  -o /dev/null -w "status=%{http_code}\norigin=%header{access-control-allow-origin}\nmethods=%header{access-control-allow-methods}\n" \
  https://admin.matrixcore.no/api/storefront/v1/checkout/drafts
```

Forventet:
```
status=204
origin=https://vitapura.no
methods=GET,POST,OPTIONS
```

Hvis `origin` er tom eller mangler ⇒ env er ikke lest inn (restart admin).

### Steg 8 — Røyk-test ende-til-ende

Alle test-curls skal returnere `200`.

```bash
ADMIN=https://admin.matrixcore.no
SLUG=vita-pura

curl -sS "$ADMIN/api/storefront/v1/capabilities" -H "X-Front-Slug: $SLUG" | jq '.frontSlug, .features.reviews'
curl -sS "$ADMIN/api/storefront/v1/theme"        -H "X-Front-Slug: $SLUG" | jq '.frontName, .primaryColor'
curl -sS "$ADMIN/api/storefront/v1/products"     -H "X-Front-Slug: $SLUG" | jq '.products | length'
curl -sS "$ADMIN/api/storefront/v1/cookie-banner" -H "X-Front-Slug: $SLUG" | jq '.enabled'
curl -sS "$ADMIN/api/storefront/v1/articles"     -H "X-Front-Slug: $SLUG" | jq '.articles | length'
```

Ta deretter en faktisk testordre gjennom `https://vitapura.no` med et
test-Vipps-nummer eller manuell faktura.

### Steg 9 — Overvåking

`Multi-front → Storefront-helse` viser pingen fra
`server/scheduler/storefront-health-check.ts` mot
`STOREFRONT_PUBLIC_URL/healthz`. Aktiver alarmer i
`Multi-front → Drift-varsler` slik at drift får e-post/SMS når uptime
faller.

### Steg 10 — Rollback-plan

Se §7 nedenfor.

---

## 3. Eksempel: `storefront-demo-merke` ende-til-ende

Demo-fronten seedes idempotent ved oppstart (`server/seed-storefront-demo.ts`)
og er den enkleste måten å verifisere kontrakten i denne instansen. Mot
lokal dev-server (`npm run dev` på port 5000):

```bash
# 1. Capabilities (features + ID)
curl -sS http://localhost:5000/api/storefront/v1/capabilities \
  -H 'X-Front-Slug: storefront-demo-merke' | jq '{frontId, frontSlug, reviews: .features.reviews}'
# {
#   "frontId": "d0fe7994-...",
#   "frontSlug": "storefront-demo-merke",
#   "reviews": true
# }

# 2. Theme (branding)
curl -sS http://localhost:5000/api/storefront/v1/theme \
  -H 'X-Front-Slug: storefront-demo-merke' | jq '{frontName, primaryColor}'
# {
#   "frontName": "Storefront Demo Merke",
#   "primaryColor": "#0891B2"
# }

# 3. Produkt-katalog
curl -sS http://localhost:5000/api/storefront/v1/products \
  -H 'X-Front-Slug: storefront-demo-merke' | jq '.products | length'

# 4. Cookie-banner (gated av cookie_banner-feature)
curl -sS http://localhost:5000/api/storefront/v1/cookie-banner \
  -H 'X-Front-Slug: storefront-demo-merke' | jq '.enabled'

# 5. Artikler
curl -sS http://localhost:5000/api/storefront/v1/articles \
  -H 'X-Front-Slug: storefront-demo-merke' | jq '.articles | length'

# 6. CORS-preflight (admin må ha origin i STOREFRONT_ALLOWED_ORIGINS i prod;
#    i dev speiles enhver Origin)
curl -sS -X OPTIONS http://localhost:5000/api/storefront/v1/checkout/drafts \
  -H 'Origin: https://royal-tan.no' \
  -H 'Access-Control-Request-Method: POST' \
  -o /dev/null -w "%{http_code} | %header{access-control-allow-origin}\n"
# 204 | https://royal-tan.no
```

Forventet: alle seks returnerer status `200` (eller `204` for
preflight) med body som vist over. Kjør dem mot din egen
admin-instans for å verifisere at fronten er riktig oppe.

---

## 4. Komplett env-tabell

| Variabel                              | Hvor settes                           | Default                | Konsekvens hvis mangler                                                                 |
| ------------------------------------- | ------------------------------------- | ---------------------- | --------------------------------------------------------------------------------------- |
| `STOREFRONT_PUBLIC_URL`               | Admin-deploy                          | (tom)                  | Health-check, e-post-lenker (`/min-side`, CSAT, faktura) får tomme/ugyldige URL-er      |
| `STOREFRONT_ADMIN_BASE_URL`           | Storefront-deploy                     | (tom)                  | Bundlen feiler tydelig (`window.__MATRIXCORE__.baseUrl` mangler) — ingen API-kall       |
| `STOREFRONT_FRONT_SLUG`               | Storefront-deploy                     | `royal-tan`            | Storefront sender feil `X-Front-Slug` → admin-resolveren faller på host eller default   |
| `STOREFRONT_DIST_DIR`                 | Storefront-deploy                     | `<binærens katalog>/royal-tan` (typisk `dist/royal-tan/`) | Storefront-prosessen finner ikke `index.html` → 404 på alt    |
| `STOREFRONT_ALLOWED_ORIGINS`          | Admin-deploy                          | (tom liste)            | Browser blokkerer alle requests fra fronten med CORS-feil                               |
| `STOREFRONT_BOOTSTRAP_ADMIN_URL`      | Storefront-deploy (valgfri)           | (tom)                  | Storefront kan ikke hente `storefront_deploy_config` ved oppstart — bruker env direkte  |
| `STOREFRONT_DEPLOY_ALLOW_INSECURE`    | Lokal/dev                             | `false`                | I prod: ingen effekt. Lokalt: tillater http:// og loopback i deploy-konfig-test         |
| `STOREFRONT_RESTART_HOOK_URL`         | Admin-deploy (valgfri)                | (tom)                  | "Restart nå"-knappen i UI-en feiler — drift må restarte manuelt                         |
| `STOREFRONT_RESTART_HOOK_TOKEN`       | Admin-deploy (valgfri)                | (tom)                  | Restart-hook sendes uten Bearer-token                                                   |
| `STOREFRONT_RESTART_HOOK_METHOD`      | Admin-deploy (valgfri)                | `POST`                 | (kun for hooks som krever PUT)                                                          |
| `VITE_FRONT_SLUG`                     | `artifacts/storefront-<slug>/.env`    | (tom)                  | Kun `npm run dev` — i prod overstyres av `STOREFRONT_FRONT_SLUG` via runtime-injeksjon  |
| `VITE_MATRIXCORE_BASE_URL`            | `artifacts/storefront-<slug>/.env`    | (tom)                  | Kun `npm run dev` — samme som over                                                      |
| `CACHE_TRANSPORT`                     | Admin-deploy (prod/staging)           | `memory`               | Multi-node: webhook på node A vekker ikke MCP long-poll på node B (se gotchas)          |
| `NODE_ENV`                            | Begge                                 | `development`          | I dev speiles enhver Origin i CORS; sett til `production` for å håndheve allowlist      |

### DNS-auto-provisjonering (admin-deploy)

Hvis admin skal opprette DNS-records automatisk i steg 3
(`server/services/dns-provisioner.ts` + `front-provisioning.ts`) i
stedet for at drift gjør det manuelt hos DNS-leverandøren, må følgende
settes på admin-deploymentens env:

| Variabel                    | Default                  | Hvor settes  | Konsekvens hvis mangler                                                                |
| --------------------------- | ------------------------ | ------------ | -------------------------------------------------------------------------------------- |
| `DNS_PROVIDER`              | `noop`                   | Admin-deploy | `noop` = ingen records skrives; drift må sette CNAME-en manuelt (steg 3 i denne runbooken) |
| `DNS_PROVIDER_TIMEOUT_MS`   | `15000`                  | Admin-deploy | Lengre/kortere timeout mot Cloudflare/Vercel API                                       |
| `FRONT_TARGET_CNAME`        | `fronts.matrixcore.no`   | Admin-deploy | Verifiserings-jobben kan ikke avgjøre om kundens DNS peker hit ⇒ `pending` for alltid  |
| `FRONT_TARGET_IPS`          | (tom liste)              | Admin-deploy | A-record-fallback fungerer ikke; bare CNAME-validering kjører                          |
| `PARTNER_SUBDOMAIN_TARGET`  | = `FRONT_TARGET_CNAME`   | Admin-deploy | Subdomene-provisjonering for partner-portal feiler tilbake til `FRONT_TARGET_CNAME`    |
| `CLOUDFLARE_API_TOKEN`      | —                        | Admin-deploy | `DNS_PROVIDER=cloudflare` deaktiveres → faller til noop                                |
| `CLOUDFLARE_ZONE_ID`        | —                        | Admin-deploy | Samme som over                                                                         |
| `VERCEL_API_TOKEN`          | —                        | Admin-deploy | `DNS_PROVIDER=vercel` deaktiveres                                                      |
| `VERCEL_PROJECT_ID`         | —                        | Admin-deploy | Samme som over                                                                         |
| `VERCEL_TEAM_ID`            | (valgfri)                | Admin-deploy | Token må være personlig / single-team                                                  |

### ACME / SSL (admin-deploy)

`server/services/ssl-issuance-worker.ts` kan utstede Let's Encrypt-cert
mot egne domener (i tillegg til Replit-deployens automatiske SSL):

| Variabel               | Default                                     | Hvor settes  | Konsekvens hvis mangler                                                            |
| ---------------------- | ------------------------------------------- | ------------ | ---------------------------------------------------------------------------------- |
| `ACME_CONTACT_EMAIL`   | —                                           | Admin-deploy | Worker kaster `ACME_CONTACT_EMAIL ikke satt`; "SSL-status"-panel viser `inaktiv`   |
| `ACME_DIRECTORY_URL`   | `https://acme-v02.api.letsencrypt.org/...`  | Admin-deploy | Brukes for å peke mot annen CA                                                     |
| `ACME_USE_STAGING`     | `0`                                         | Admin-deploy | `=1` snarvei til Let's Encrypt-staging (test-cert som ikke er klarert i browser)   |

> **Hvis du kjører fronten som en Replit Custom Domain**, dekker
> Replit-plattformen DNS-pekingen og SSL automatisk — i så fall trenger
> du *ingen* av variablene over. Tabellene gjelder kun når admin selv
> driver provisjoneringen mot Cloudflare/Vercel + ACME.

---

## 5. Gjenbruk eksisterende deployment for ny front

I dag er det ikke valgfritt — det er **eneste vei**.
`storefront-royal-tan.cjs`-binæren er slug-agnostisk: den server hva
enn `STOREFRONT_DIST_DIR` peker på, og rapporterer
`STOREFRONT_FRONT_SLUG` i `window.__MATRIXCORE__` og på `/healthz`.
Husk å bygge en egen `dist/<slug>/`-bundle først (steg 5). Per-slug-
binær er framtids-arbeid (se §5 alternativ 2 og
`14-front-vs-admin.md` §8.6).

---

## 6. Feilsøkings-tabell

| Symptom                                                                            | Sannsynlig årsak                                                              | Sjekk / fiks                                                                                          |
| ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Fronten viser default-fronten (Ditt Produkt) i stedet for min                         | Host-header matcher ikke `fronts.domain` / `host_aliases`                     | Sjekk `dig +short <domene>` + `SELECT slug,domain,host_aliases FROM fronts WHERE domain LIKE '%…%'`   |
| `/healthz` returnerer feil `frontSlug`                                             | `STOREFRONT_FRONT_SLUG` er ikke satt på storefront-deploymentens env          | Sett env, restart prosessen                                                                            |
| Browser-konsollen viser `CORS error` ved kasse-submit                              | Origin er ikke i `STOREFRONT_ALLOWED_ORIGINS` på admin-deploy                  | Legg til origin (komma-separert), restart admin                                                        |
| Browser-konsollen viser `fetch undefined/api/...`                                  | `window.__MATRIXCORE__.baseUrl` mangler (env ikke injisert)                   | Sjekk `curl https://<domene>/config.json` — `baseUrl` må være satt; ellers fiks `STOREFRONT_ADMIN_BASE_URL` |
| Capabilities returnerer `404 feature_disabled`                                     | Funksjonen er av i `front_feature_flags` for denne fronten                    | `Multi-front → Funksjoner per front` — slå på, vent 30 sek (cache)                                    |
| `GET /products` er tom                                                             | Ingen produkter publisert til denne fronten enda                              | Forventet for ny front; legg til produkter i admin                                                     |
| `dig +short` peker fortsatt på gammel server etter DNS-endring                     | TTL-propagering pågår                                                         | Vent på TTL (typisk 5–60 min); test fra `1.1.1.1` direkte med `dig @1.1.1.1`                          |
| `curl -I https://<domene>` returnerer cert-feil                                    | Let's Encrypt ikke ferdig provisjonert                                        | Vent 1–2 min; sjekk Replit-deploy "Custom Domain"-status                                              |
| MCP `tool_checkout_status` tidsutkobles selv etter at webhook har truffet          | `CACHE_TRANSPORT=postgres-notify` er ikke satt — events router ikke mellom nodene | Sett env, restart admin (se gotchas-seksjonen i `replit.md`)                                          |
| Storefront fortsetter å treffe gammel admin-URL etter at vi flyttet admin          | Bundlen leses fra cache; runtime-injeksjon plukkes opp ved restart            | Restart storefront-prosessen — ingen rebuild trengs                                                    |
| `X-Front-Slug` ignoreres på `/api/admin/*`                                         | Med vilje — kun super-admin kan overstyre i admin-kontekst (defense-in-depth) | Bruk admin site-switcher (`POST /api/admin/me/active-front`) i stedet                                 |

---

## 7. Rollback-plan

Multi-front-arkitekturen er bygget for at hver front skal kunne rulles
tilbake uavhengig (se `14-front-vs-admin.md` §8.5). Bruk følgende
kaskade når noe ryker:

1. **Skru fronten av i admin (raskeste, ingen deploy).**
   `Multi-front → Fronter → <slug> → Sett inaktiv`. Setter
   `is_active=false`. Front-resolveren vil falle tilbake til
   default-fronten ved neste request. Bruk når data er korrupt eller
   vi vil "ta ned" en ny lansering.
2. **Disable enkelte features.**
   `Multi-front → Funksjoner per front`. Skru av `reviews` /
   `customer_portal` etc. Effekt etter 30 sek (cache). Bruk når én
   funksjon på fronten er ødelagt, men resten fungerer.
3. **Rull tilbake storefront-deploy.** Replit-deploy →
   `Deployments → <storefront-target>` → "Rollback" til forrige build.
   Påvirker KUN denne fronten. Admin-instansen røres ikke.
4. **Rull tilbake admin-deploy.** Som siste utvei (påvirker alle
   fronter samtidig). Storefront-prosessene fortsetter å kjøre, men
   API-laget endres.
5. **DNS-fail-over** (worst case). Endre CNAME til en statisk
   "midlertidig nede"-side til vi har tid å fikse. Krever lavt TTL fra
   før — derfor `TTL=300` i steg 3.

---

## 8. Når denne runbooken må oppdateres

- `script/build.ts` lærer å emittere per-slug-binær ⇒ oppdater §5/§6
  (fjern "anbefalt i dag — gjenbruk Ditt Produkt-binæren"-formuleringen og
  pek på den nye `dist/storefront-<slug>.cjs`).
- Ny env-variabel introduseres på storefront- eller admin-prosessen ⇒
  oppdater §4.
- `STOREFRONT_FEATURE_CATALOG` får ny default-feature ⇒ vurder om
  curl-eksempelet i §3 skal speile den.
- Front-resolverens prioritet endres ⇒ oppdater §6 sin "default-front i
  stedet for min"-rad.
- Replit-deploy-konsollen endrer hvordan custom domains / SSL
  konfigureres ⇒ oppdater §3 og §4.
