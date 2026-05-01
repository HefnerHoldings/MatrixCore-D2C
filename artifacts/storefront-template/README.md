# Storefront-template (Task #487)

Skeleton for nye storefront-fronter. Kopier hele mappen, gi den nytt
navn (`artifacts/storefront-<merke>/`), sett `VITE_FRONT_SLUG` i `.env` og
du har en kjørbar front som snakker mot MatrixCORE-admin gjennom
`@matrixcore/storefront-sdk`.

## Hva er med

- `src/main.tsx` + `src/App.tsx` — wouter-routing for de vanligste sidene.
- `src/lib/sdk.ts` — én sentral instans av `createStorefrontClient`.
- `src/pages/*` — minimal-implementasjoner av Home, Product, Category,
  Checkout, Takk, Portal og Vilkår.
- `vite.config.ts` + `tsconfig.json` — minste mulig konfig.
- `.env.example` — hvilke variabler fronten trenger.

Det er BEVISST tomt for branding/styling. Det er fronten sin sak — admin
sier bare hvilken farge som er primary (gjennom `/theme`).

## 5-stegs oppskrift

Se `docs/architecture/14-front-vs-admin.md` punkt 4.

## Kjøre lokalt

```bash
cp .env.example .env
# Sett VITE_FRONT_SLUG og VITE_MATRIXCORE_BASE_URL
npm install
npm run dev
```

Fronten henter merkevare og features fra admin via SDK-en. Hvis du skrur
av en feature i admin (Multi-front → Funksjoner per front), vil sidene
som bruker den featuren automatisk skjule UI-en.
