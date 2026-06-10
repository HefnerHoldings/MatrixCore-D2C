# Ditt Produkt storefront

> Status: **Flyttet ut av admin (Task #528).** Ditt Produkt-fronten er nå en
> egen Vite-app under denne mappen. Den deler ingen Vite-config, ingen
> entry-point, ingen tailwind, ingen shadcn-komponenter med admin-shellet.
> Eneste broen er `@matrixcore/storefront-sdk` + den delte
> `shared/contracts/storefront-v1.ts`-kontrakten.

## Hva ligger her

```
artifacts/storefront-royal-tan/
├── package.json            # @matrixcore/storefront-royal-tan
├── vite.config.ts          # bygger til ../../dist/royal-tan
├── tsconfig.json
├── index.html
├── .env.example
└── src/
    ├── main.tsx
    ├── App.tsx             # wouter-router for hele fronten
    ├── theme.css           # Ditt Produkt-paletten (eier sin egen styling)
    ├── lib/
    │   └── sdk.ts          # eneste tillatte SDK-instans
    └── pages/              # alle SDK-drevne sider
        ├── Home.tsx
        ├── SlikFungererDet.tsx
        ├── Virkestoffer.tsx
        ├── Teknologi.tsx
        ├── Bestill.tsx     # full checkout via sdk.submitCheckout()
        ├── Takk.tsx        # ordrebekreftelse via sdk.getOrderConfirmation()
        ├── Vilkar.tsx      # leser /api/storefront/v1/articles/vilkar
        ├── Integritetspolicy.tsx
        ├── AngrerettRetur.tsx
        ├── Blogg.tsx       # listArticles
        ├── Article.tsx     # /blogg/:slug og /artikkel/:slug
        ├── Category.tsx
        ├── MinSide.tsx     # capabilities-gated portal-stub
        ├── Anmeldelse.tsx  # submitReview
        └── NotFound.tsx
```

## Hvorfor

Før Task #528 lå alle disse sidene under `client/src/pages/*` sammen med
admin-shellet. Det betydde:

- Admin-bundlen var 6.6 MB med alt — public-sidene utgjorde mesteparten.
- Endringer i en admin-komponent kunne utilsiktet ødelegge butikken.
- Ditt Produkt kunne ikke deployes uavhengig av MatrixCORE-admin.

Etter flyttingen:

- `dist/public/` (admin-bundlen) er kuttet ned.
- `dist/royal-tan/` (Ditt Produkt) er en helt egen artefakt på ~390 KB.
- Ditt Produkt deployes på egen container/CDN; admin har ikke lenger
  publikum-vendte ruter.
- SDK-en er bevist tilstrekkelig for en ekte front (ingen `/api/*`-fetch
  smugler seg inn — verifisert med `rg "fetch.*api" src/`).

## Kjøre lokalt

```bash
cp .env.example .env
# Endre VITE_MATRIXCORE_BASE_URL hvis admin ikke kjører på :5000.

cd artifacts/storefront-royal-tan
npx vite                     # dev-server på :5181
npx vite build               # bygger til dist/royal-tan
```

I monorepoet bruker vi parent-reposens `node_modules` via Vite-aliases
slik at man slipper en egen `npm install` i utviklings-modus. Når
storefronten deployes som standalone artefakt skal egen `npm install`
kjøres, og aliasene blir irrelevante.

## Build-pipeline

`npm run build` (rot-skriptet `script/build.ts`) bygger nå *begge*
klient-artefaktene parallelt:

```
dist/
├── public/         # admin-bundle  (Vite + tailwind + alt admin trenger)
├── royal-tan/      # storefront    (egen Vite-config, kun SDK-en)
└── index.cjs       # server (esbuild)
```

Hvis royal-tan-buildet feiler stopper hele `npm run build` — det er
intensjonen, slik at man oppdager kontrakt-brudd så tidlig som mulig.

## Hva er IKKE flyttet enda

- `client/src/pages/landing/DynamicCampaignPage.tsx` blir værende fordi
  admin-Studio sin `CampaignPagePreview` importerer den. Når Studio
  kobles om til en SDK-drevet preview kan denne også flyttes.
- `client/src/pages/partner/` (partner-portalen). Egen brukergruppe,
  egen sub-domain på sikt — adresseres i en senere oppgave.
- Tokeniserte staff-/transaksjons-ruter (`/csat/:token`,
  `/rapport/:token`, `/accept-invite/:token`, `/status`) blir værende
  i admin-bundlen fordi de ikke er publikum-trafikk.

## Hvis du legger til en side

1. Lag den under `src/pages/` og bruk `import { sdk } from "@/lib/sdk"`.
2. Trenger du data SDK-en ikke har? Legg til kontrakten i
   `shared/contracts/storefront-v1.ts` først, deretter SDK-metoden i
   `packages/storefront-sdk/src/index.ts`, deretter server-ruta.
3. **Aldri** `fetch("/api/...")` direkte. Hvis du fristes til det er det
   et signal om at kontrakten må utvides.
4. Registrer ruten i `src/App.tsx`.
