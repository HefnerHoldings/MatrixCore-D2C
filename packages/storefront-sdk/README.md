# @matrixcore/storefront-sdk

Internt SDK for storefront-fronter (Royal Tan, Vita Pura, Nova Dea, …)
som snakker med MatrixCORE-admin via kontrakten under
`/api/storefront/v1/*`. Pakken eier ingen forretningslogikk og inneholder
ikke UI — bare en typed `fetch`-wrapper.

## Hvorfor

Front og admin er to forskjellige produkter (se
`docs/architecture/14-front-vs-admin.md`). Tidligere snakket fronten direkte
mot et stort knippe ad-hoc admin-endepunkter. Det gjorde det umulig å:

- versjonere kontrakten
- skru av enkelt-features per kunde-front
- bygge en ny front uten å duplisere kjennskap til 50+ rute-stier

Med SDK-en finnes det én "innfartsåre" til alt det fronten trenger.

## Installasjon (intern)

Pakken er privat og linkes inn i en front-app fra `packages/storefront-sdk`
gjennom relativ `file:` referanse, eller — når monorepoet flyttes til en
faktisk workspace-runner — `"@matrixcore/storefront-sdk": "workspace:*"`.

```jsonc
{
  "dependencies": {
    "@matrixcore/storefront-sdk": "file:../../packages/storefront-sdk"
  }
}
```

## Bruk

```ts
import { createStorefrontClient, FeatureDisabledError } from "@matrixcore/storefront-sdk";

const sdk = createStorefrontClient({
  baseUrl: import.meta.env.VITE_MATRIXCORE_BASE_URL!, // https://admin.matrixcore.no
  frontSlug: import.meta.env.VITE_FRONT_SLUG!,        // f.eks. "royal-tan"
});

const theme = await sdk.getTheme();
const caps  = await sdk.getCapabilities();

if (caps.features.reviews) {
  const reviews = await sdk.listReviews();
}

try {
  await sdk.submitReview({ /* ... */ });
} catch (err) {
  if (err instanceof FeatureDisabledError) {
    // Fronten skjuler review-UI fordi admin har skrudd av denne featuren.
  }
}
```

## Kontrakt

Pakken re-eksporterer alt fra `shared/contracts/storefront-v1.ts`. Det er
ÉN sannhet for både klient og server. Brytende endringer skal lage `v2`
ved siden av — gamle ruter beholdes.
