# Temaer i matrixCORE

Et "tema" i matrixCORE er én komplett storefront-instans:
en kopi av `artifacts/storefront-template/`, en rad i `fronts`-tabellen,
et sett feature-flagg, og (etter hvert) eget domene, branding og
betalings-konfig. Ditt Produkt, Ditt Selskap, Hello-Front og enhver kunde-front
er alle "temaer" i dette regnskapet.

Denne filen forklarer hvordan du:

1. Forstår Hello-Front (vår selv-dokumenterende admin-mal).
2. Lager en ny front-kopi trygt med `scripts/create-front.ts`.
3. Smoke-tester at en front faktisk snakker storefront-kontrakten.
4. Tømmer demo-data når en front er klar for produksjon.
5. Forstår hvilke vakter ("guards") som beskytter admin-flatene mot
   tomt UI når data slettes ved et uhell.

---

## 1. Hello-Front: hva er det?

Hello-Front er en idempotent oppstart-seed (`server/seed-hello-front.ts`)
som garanterer at det **alltid** finnes minst én aktiv storefront-front
med representativ demo-data:

| Tabell                  | Antall demo-rader | Markør                                        |
| ----------------------- | ----------------- | --------------------------------------------- |
| `fronts`                | 1                 | slug `hello-front`, `brandingExtra.hello`     |
| `categories`            | 1                 | slug `hello-velkomstkategori`                 |
| `products`              | 3                 | slug-prefiks `hello-`                         |
| `articles`              | 2                 | slug-prefiks `hello-`                         |
| `customers`             | 2                 | telefon-prefiks `+4790000`                    |
| `orders` + `order_items` | 1+1              | telefon-prefiks `+4790000`                    |
| `ad_campaigns`          | 1                 | notes-prefiks `[hello-front demo]`            |
| `sms_flows` + steg      | 1+2               | description-prefiks `[hello-front demo]`      |
| `content_plans`         | 1                 | notes-prefiks `[hello-front demo]`            |
| `report_definitions`    | 1                 | `filters.demo = true`                          |
| `email_templates`       | 1                 | type `hello_front_welcome`, `designJson.demo` |

**Hvorfor 4 ulike markør-konvensjoner?** Tabellene har ulike
schemata. For tabeller med en JSONB-kolonne (`meta`, `filters`,
`designJson`) bruker vi `{ demo: true, source: "hello-front" }`.
For tabeller uten jsonb bruker vi en deterministisk slug-prefiks
eller et notes-prefiks. `cleanupHelloFrontDemoData()` kjenner alle
fire og fjerner kun det den selv har lagt til.

---

## 2. Lag en ny front-kopi

Du har to likeverdige innganger som kjører samme kode:

### 2a. Fra admin-UI ("Lag kopi"-knappen)

`matrixCORE → MatrixCORE → Temaer → Lag kopi` åpner en modal hvor
du fyller ut slug + navn. UI-en POSTer til
`/api/admin/temaer/create-front`, som internt kaller
`createFront(...)` (samme funksjon som CLI-en under). Du ser
hvert steg som en logg-linje i dialogen og resultatet av smoke-en
før modal-en lukkes. Det er den anbefalte veien for ikke-tekniske
operatører.

### 2b. Fra terminal (CLI)

```bash
npx tsx scripts/create-front.ts --slug=min-nye-front --name="Min nye front"
```

> **Merk:** `package.json` er platform-låst i denne installasjonen,
> så vi kan ikke registrere et `npm run create-front`-script. Hvis
> du har en lokal sjekkout der du kan redigere `package.json`,
> foreslå:
> `"create-front": "tsx scripts/create-front.ts"`.
> Den kanoniske inngangen forblir `npx tsx ...`, og admin-knappen
> ovenfor er uavhengig av package.json.

Begge inngangene gjør de samme 7 stegene:

1. Sjekker at slugen er ledig (både i `fronts`-tabellen via
   `GET /api/admin/fronts` og på disk).
2. Kopierer `artifacts/storefront-template/` til
   `artifacts/storefront-min-nye-front/`.
3. Skriver `.env` med `VITE_FRONT_SLUG=min-nye-front`.
4. Setter inn front-rad ved å POSTe til `/api/admin/fronts`
   (samme endepunktet som UI-en bruker — så vi treffer
   `insertFrontSchema`-validering, audit-log og hooks). Fronten
   opprettes som **aktiv, ikke default**.
5. Skrur på alle `STOREFRONT_FEATURE_KEYS` for fronten via
   `POST /api/admin/temaer/enable-all-features`.
6. Kjører `runContractSmokeForFront(...)` mot den lokale
   admin-serveren (`BASE_URL=http://localhost:5000` default).
7. Hvis smoke feiler: ruller alt tilbake (sletter front-raden via
   `DELETE /api/admin/fronts/:id` og fjerner katalogen).

Valgfrie flagg (kun CLI):

| Flagg            | Beskrivelse                                     |
| ---------------- | ----------------------------------------------- |
| `--name="..."`   | Vist navn (default = slug-en med store bokstaver) |
| `--color=#hex`   | Primærfarge (default `#1F1F1F`)                 |
| `--skip-smoke`   | Hopp over kontrakt-validering (ikke anbefalt)   |
| `BASE_URL=...`   | Env-var: hvilken admin-server vi POSTer mot    |

---

## 3. Smoke-test storefront-kontrakten

`scripts/contract-smoke.ts` itererer over alle relevante ruter i
`shared/contracts/storefront-v1.ts` (`STOREFRONT_ROUTES`), kaller
hver med `X-Front-Slug`-header, og verifiserer at svaret matcher
Zod-skjemaet. 4xx-svar som har strukturen `errorResponse`
(typisk `error: "feature_disabled"`) regnes som passert — det
beviser at kontrakten holder selv når en feature er av.

Følgende dekkes nå:

| Gruppe              | Ruter                                                         |
| ------------------- | ------------------------------------------------------------- |
| Visnings-data       | `productList`, `categoryList`, `articleList`, `theme`, `capabilities`, `cookieBanner`, `reviewList`, `landingPage` |
| Parameteriserte GET | `productBySlug`, `categoryBySlug`, `articleBySlug` (slug hentes dynamisk fra list-endepunktene) |
| POST                | `checkoutDraft`, `consentSubmit`, `trackingEvent` (204 no-content), `reviewSubmit`, `portalAuthRequest` |
| Hoppes over         | `checkoutSubmit`, `orderConfirmation`, `portalAuthVerify`, `portalMe` — krever ekte sesjon, draft-id, OTP eller order-id og hører hjemme i integrasjonstestene, ikke i en idempotent kontrakt-smoke. Hver skip har dokumentert grunn i rapporten. |

```bash
# Smoke alle aktive fronter
npx tsx scripts/contract-smoke.ts

# Smoke kun én front
npx tsx scripts/contract-smoke.ts --slug=hello-front

# Mot annen base
BASE_URL=https://staging.matrixcore.no npx tsx scripts/contract-smoke.ts
```

Exit-kode 0 = grønt, 1 = minst én rute brøt kontrakten. Smoke-en
brukes både som rollback-gate i `create-front`, og som "Sjekk
kontrakt"-knappen i `Temaer`-flaten. `ContractSmokeReport`
inneholder `passed`, `failed`, `skipped` og `results[]`; UI-en
viser totals ved å summere de tre tallene.

---

## 4. Tøm demo-data

Når Hello-Front-fronten er klar for ekte innhold, kjør:

```bash
# Fra admin: matrixCORE → MatrixCORE → Temaer → "Tøm demo-data"
# Fra CLI:
curl -X POST http://localhost:5000/api/admin/temaer/hello-cleanup
```

`cleanupHelloFrontDemoData()` sletter KUN rader merket av seeden:

- Ordre + ordre-items via telefon-prefiks `+4790000`
- Kunder via telefon-prefiks `+4790000`
- Produkter, artikler og kategorier via slug-prefiks `hello-`
- Annonse-kampanjer, SMS-flows og innholds-planer via
  notes-prefiks `[hello-front demo]`
- Rapport-definisjoner og e-post-maler via `meta.demo = true`

Selve `hello-front`-raden i `fronts`-tabellen blir værende. Du
kan slette den manuelt fra `Fronter`-flaten hvis du ønsker.

---

## 5. Restore-loop-vakt

`ensureAtLeastOneActiveFront()` kjøres ved hver server-oppstart
(`server/index.ts`). Hvis ingen fronter har `isActive=true` —
typisk fordi en agent eller operatør har slettet dem alle —
re-seedes Hello-Front automatisk. Slik er admin-UI aldri tomt;
det vises alltid minst ett storefront-eksempel som gjør at
empty-state-flatene har noe å snakke om.

Vakten har eksplisitt logging (`HelloFrontGuard`) slik at det er
synlig i drift-loggen om den noen gang trigger.

`ensureHelloFront()` har to moduser:

| Modus            | Når brukes den                                  | Oppførsel                                                                |
| ---------------- | ----------------------------------------------- | ------------------------------------------------------------------------ |
| Default (passiv) | Server-oppstart                                 | Hopper over hvis det finnes ≥ 1 front med `isDefault=true`               |
| `force: true`    | Restore-vakt + admin-knappen "Lag demo-data"   | Seeder uavhengig av hva som finnes                                       |

Når Hello-Front er den eneste eksisterende fronten, settes
`isDefault=true` automatisk slik at admin alltid har et default-
tema. Default-moduset hindrer at seeden trasher rader tilbake
hvis en operatør senere markerer en annen front som default —
Hello-Front skal være en _mal_, ikke en evig zombie som dukker
opp igjen.

### SSRF-vakt på kontrakt-sjekk

`POST /api/admin/temaer/contract-check` aksepterer en valgfri
`baseUrl`. For å hindre at en kompromittert admin-konto kan
peke serveren mot interne adresser, valideres `baseUrl` mot en
allowlist:

- Den lokale serveren selv (alltid tillatt).
- Eksplisitte URL-er listet i environment-variabelen
  `CONTRACT_SMOKE_ALLOWED_BASES` (komma-separert,
  f.eks. `https://staging.matrixcore.no,https://app.matrixcore.no`).

Alt annet returnerer HTTP 400 med feilkode `baseUrl_not_allowed`.
Resultatet av smoke-en persisteres på fronten i kolonnene
`contract_checked_at`, `contract_status` og `contract_detail`,
slik at Temaer-flaten kan vise "sist sjekket"-tidspunkt uten å
re-kjøre.

### Hello-Front-banner-toggle

`HelloFrontBanner` (vises i storefronten når `VITE_FRONT_SLUG`
peker på Hello-Front) kan skjules permanent for én nettleser ved
å åpne en side med `?hideHello=1` i URL-en. Bryter-tilstanden
lagres i `localStorage` under nøkkelen
`hello-front-banner-admin-off`. Slett nøkkelen for å vise
banner-et igjen. Banner-et viser også et "Vis 4-stegs guide"-
panel som forklarer hvordan en operatør går fra demo til ekte
front.

---

## 6. Selv-dokumenterende admin-flater

Hver admin-side viser nå en `<EmptyState>` (komponent i
`client/src/components/admin/EmptyState.tsx`) når den er tom.
Innholdet hentes fra `client/src/lib/admin-empty-states.ts`
som har en oppslags-tabell per komponent-navn:

```ts
ADMIN_EMPTY_STATES: {
  Artikler: {
    title: "Artikler",
    oneLineWhat: "Her holder du alt redaksjonelt innhold samlet — ...",
    useCases: [...],
    setupSteps: [...],
    adminPath: "matrixCORE → Innhold → Artikler",
    illustration: "✎",
  },
  // ... 30+ flater
}
```

Når Hello-Front-seeden er aktiv, viser empty-state-en også en
"Lag demo-data"-knapp som trigger `ensureHelloFront()` så siden
fylles med ekte innhold. Slik kan en agent eller ny bruker se
HVA siden er, HVORDAN man kommer i gang, og HVOR i admin den
hører hjemme — uten å lese dokumentasjon.

Legg til nye sider ved å:

1. Sett inn en ny oppføring i `ADMIN_EMPTY_STATES` med
   komponent-navnet som nøkkel.
2. Bruk `<EmptyState {...getEmptyState("Mitt-side-navn")} />` på
   siden når data-listen er tom.

---

## 7. Konvensjoner

- **Bokmål** i alle UI-strenger.
- **Ingen emoji** og ingen jargon i tekst som vises til bruker.
- **Stein/hvit-paletten** (Tailwind `stone-*`) i admin-shellet —
  ingen blå primærfarger, ingen `rounded`, ingen `shadow`.
- Alt nytt går gjennom **Drizzle ORM**, ikke rå SQL.
- Demo-data merkes alltid med en av de fire markør-konvensjonene
  beskrevet i seksjon 1.
