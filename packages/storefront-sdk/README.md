# @matrixcore/storefront-sdk

Internt SDK for storefront-fronter (Ditt Produkt, Ditt Selskap, Nova Dea, …)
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

### Tomt-tilstand i UI med `isFeatureDisabled`

Når admin slår av en funksjon for én front, returnerer kontrakten
`404 + { error: "feature_disabled", feature: "reviews", front: "royal-tan" }`.
SDK-en kaster da en `FeatureDisabledError`. I UI er det vanligvis enklere å
diskriminere på en helper-funksjon enn å gjøre `instanceof`-sjekker — særlig
i kode som splittes på tvers av bundles eller går gjennom en generisk
fetch-wrapper:

```tsx
import { useEffect, useState } from "react";
import { sdk, isFeatureDisabled, type ReviewListResponse } from "@matrixcore/storefront-sdk";

function Reviews() {
  const [reviews, setReviews] = useState<ReviewListResponse | "disabled" | null>(null);

  useEffect(() => {
    sdk.listReviews()
      .then(setReviews)
      .catch((err) => {
        // Snevr inn til akkurat denne featuren — andre 404-er bobler videre.
        if (isFeatureDisabled(err, "reviews")) {
          setReviews("disabled");
        } else {
          throw err;
        }
      });
  }, []);

  if (reviews === "disabled") {
    // Vis et tomt-tilstands-banner i stedet for en feil. Da skjønner kunden
    // at det ikke er noe galt med butikken — bare at funksjonen er av.
    return (
      <aside role="status">
        <strong>Anmeldelser er ikke tilgjengelig på denne butikken.</strong>
      </aside>
    );
  }

  if (!reviews) return <p>Laster …</p>;
  return <ul>{reviews.reviews.map((r) => <li key={r.id}>{r.body}</li>)}</ul>;
}
```

Du kan også kalle `isFeatureDisabled(err)` uten andre argument hvis du vil
fange enhver deaktivert funksjon i samme catch-blokk.

## Kontrakt

Pakken re-eksporterer alt fra `shared/contracts/storefront-v1.ts`. Det er
ÉN sannhet for både klient og server. Brytende endringer skal lage `v2`
ved siden av — gamle ruter beholdes.
