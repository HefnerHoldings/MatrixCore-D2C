# mobile-demo

Expo-app som viser `@matrixcore/mobile-sdk` i bruk. Demoens kode er
referanse for kunder som bygger native iOS/Android-app oppå MatrixCORE.

## Hva demonstreres

- Device-registry: `registerDevice` ved oppstart, henter push-token via `expo-notifications`.
- App-versjon-policy: `checkAppVersion` — viser tving-oppgrader hvis blokkert.
- Remote-config: `fetchRemoteConfig` — viser `home.banner_text`-flag.
- Deep-links: `parseDeepLink` på både kald start (`getInitialURL`) og runtime (`addEventListener('url')`).
- Tracking: `track('app_opened', …)`.

## Kjøre lokalt

```bash
cd artifacts/mobile-demo
npm install
npx expo start
```

Sett `apiBaseUrl` og `apiKey` i `app.json > extra` til en kjørende
MatrixCORE-instans + en BaaS-key med scope `devices:read devices:write`.

## Ikke inkludert

- iOS/Android-spesifikk UI utover demo-skjermen
- App Store / Play Store-bygg-pipeline (kunden gjør selv via EAS Build)
- Persistent device-id (bruk `expo-secure-store` i prod)
