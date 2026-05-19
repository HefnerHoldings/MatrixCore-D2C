# @matrixcore/mobile-sdk

React Native / Expo SDK for native MatrixCORE-apper. Tynt forretnings-lag
oppå `/api/v1/*` (BaaS). Eier ingen UI.

## Moduler

| Modul | Fil | Funksjon |
|---|---|---|
| `createMobileClient` | `src/client.ts` | Felles HTTP-klient med BaaS-key |
| `registerDevice` | `src/device.ts` | Registrer device + push-token |
| `useRemoteConfig` | `src/remote-config.ts` | Hent feature-flags |
| `checkAppVersion` | `src/app-version.ts` | Min-supported-versjon + upgrade-prompt |
| `parseDeepLink` | `src/deep-links.ts` | Match `matrixcore://`/`https://`-URL til skjerm |
| `track` | `src/tracking.ts` | Send analytics-event til CDP |
| `cart`, `checkout` | `src/commerce.ts` | Cart + checkout-API |
| `login`, `logout` | `src/auth.ts` | OAuth-PKCE-flow mot `/api/v1/oauth` |

## Bruk

```ts
import { createMobileClient, registerDevice, useRemoteConfig } from "@matrixcore/mobile-sdk";

const client = createMobileClient({
  baseUrl: "https://api.royaltan.no",
  apiKey: "rt_live_xxx",
  appBundleId: "no.royaltan.app",
  appVersion: "1.4.2",
});

await registerDevice(client, { deviceId, pushToken, os: "ios" });
const config = await client.remoteConfig.fetch();
```

Se `artifacts/mobile-demo/` for full Expo-app.
