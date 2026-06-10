# K. Mobile device-registry, deep-links og remote-config

> Task #2871 — implementasjon av kategori K. Bygger på push-infrastrukturen (VAPID + FCM + APNS) som ble innført i task #2491/#2524 og utvider med device-registry, app-versjon-policy, deep-link-router, remote-config, og en React Native SDK.

## Mål

Gi MatrixCORE-tenanter alt forretningslaget som kreves for å bygge native iOS/Android-app på toppen av plattformen — uten å gå via tredjepart som Firebase Remote Config eller Branch.io. Native-UI bygger kunden selv (kategori K leverer kun forretnings-laget).

## Status (mai 2026)

Levert i denne task'en:

- Device-registry (`mobile_devices`) — registrert pr installasjon med push-token + os-info.
- Push-targeting — `sendPush({ kind: 'device' | 'user' | 'segment' })` plukker devices via CDP-segment-medlemskap.
- Remote-config (`app_remote_config`) — admin-CRUD + `/api/v1/app-config` med semver + os-filter.
- App-versjon-policy (`app_version_policies`) — admin-CRUD + `/api/v1/app-version-check` med `action='ok'|'upgrade'|'block'`.
- Deep-link-router — server-side `buildDeepLink` + well-known AASA/assetlinks pr front, klient-side `parseDeepLink` i SDK.
- Universal links / app links — `/.well-known/apple-app-site-association` + `/.well-known/assetlinks.json` per host.
- React Native SDK v0.1 (`packages/mobile-sdk/`) — `auth`, `device`, `remote-config`, `app-version`, `deep-links`, `tracking`, `commerce`.
- Demo-app (`artifacts/mobile-demo/`) — Expo + SDK, viser boot-sekvens.

## Datamodell

| Tabell | Eier | Brukes til |
|---|---|---|
| `mobile_devices` | shared/schema/mobile.ts | Hver app-installasjon: push-token, os, app-versjon, locale, sist sett |
| `app_remote_config` | shared/schema/mobile.ts | Feature-flags pr tenant + (bundle, os, segment, versjon-range) |
| `app_version_policies` | shared/schema/mobile.ts | Min-supported + latest versjon pr (tenant, bundle, os) |
| `iap_receipts` | shared/schema/mobile.ts | App Store / Play Store-kvitteringer (membership-integrasjon) |
| `app_store_metadata` | shared/schema/mobile.ts | Lokalisert App Store / Play-metadata pr front |

## API-overflate

### Public (BaaS, `/api/v1/*`)

| Metode | Path | Funksjon |
|---|---|---|
| POST | `/api/v1/devices` | Idempotent upsert pr `(tenant, device_id)` — rotér push-token |
| DELETE | `/api/v1/devices/:id` | Soft-unregister (settes `unregistered_at`) |
| GET | `/api/v1/app-config` | Henter remote-config-blob filtrert på `app_version` + `os` |
| GET | `/api/v1/app-version-check` | Returnerer `action='ok'\|'upgrade'\|'block'` + upgrade-URL |

Alle public-endepunkter krever BaaS-key med scope `devices:read` (GET) eller `devices:write` (mutating).

### Admin (`/api/admin/mobile/*`)

| Metode | Path | Funksjon |
|---|---|---|
| GET | `/devices` | Liste registrerte enheter |
| POST | `/push` | Send push til device/user/segment |
| GET | `/config` | Liste remote-config-rader |
| POST/PATCH/DELETE | `/config[/:id]` | CRUD remote-config |
| GET | `/version-policies` | Liste versjon-policy-rader |
| POST/PATCH/DELETE | `/version-policies[/:id]` | CRUD versjon-policy |
| GET | `/applinks/:frontId` | Hent AASA + assetlinks-JSON for front |
| GET | `/metadata-export/:frontId.zip` | App Store / Play-metadata-eksport |

### Native SDK (`@matrixcore/mobile-sdk`)

Tynn HTTP-wrapper, ingen UI. Re-eksporterer:

```ts
createMobileClient, registerDevice, unregisterDevice,
fetchRemoteConfig, checkAppVersion,
parseDeepLink, buildDeepLink,
track, identify,
addToCart, getCart, startCheckout,
startOAuthLogin, exchangeAuthCode, refreshAccessToken, logout
```

Se `packages/mobile-sdk/README.md` for bruks-eksempel og `artifacts/mobile-demo/App.tsx` for full Expo-integrasjon.

## Universal links / app links

- AASA serveres på `https://<front>/.well-known/apple-app-site-association` (`well-known-app-links.ts`).
- Android assetlinks på `https://<front>/.well-known/assetlinks.json`.
- Konfig leses fra `fronts.settings.mobileApp = { appleAppIds, androidApps, paths }`.
- Path-default: `/min-side/*`, `/kampanje/*`, `/produkt/*`, `/medlemskap/*`, `/ordre/*`.

Tenanter kan også hente forhåndsbygd JSON via `GET /api/admin/mobile/applinks/:frontId` hvis de selv hoster `.well-known/` på et statisk CDN.

## Sikkerhet og personvern

- Push-token er unik pr `(tenant, push_token)` — samme device kan registrere seg på flere tenants (Ditt Produkt + Ditt Selskap), men hver tenant ser kun sine egne tokens.
- Soft-delete (`unregistered_at`) ved bruker-avregistrering — ingen hard delete (audit/historikk).
- Auto-unregister når FCM/APNS/web-push svarer 404/410 ⇒ token og rad merkes som ugyldig.
- Per-tenant push-credentials via `connectors_installed` (kind=`notification`, provider `fcm`/`apns`/`web_push`) + `connector_secrets`. Faller til env-default hvis ikke satt.

## Out of scope (gjort av kunden / fremtidig task)

- iOS/Android-spesifikk UI utover demo-skjerm.
- App Store / Play Store bygg-/release-pipeline (EAS Build / Fastlane).
- Persistent device-id-lagring i appen (bruk `expo-secure-store`).
- A/B-test-targeting i remote-config (segment-targeting er definert i schema, men `app-config`-endepunktet returnerer kun ikke-segmenterte rader i MVP).
