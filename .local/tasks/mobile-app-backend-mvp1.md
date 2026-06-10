# Mobile-app-backend MVP-1 (Kategori K)

## What & Why
Åpner native-app-bygging for tenanter — del av "alle vertikaler"-løftet. Push-infrastruktur (VAPID) finnes, men ingen device-registry, deep-linking eller remote-config. MVP-1 leverer fundament for at en tenant kan ha en native iOS/Android-app som snakker med MatrixCORE.

## Done looks like
- Native-app registrerer device via `POST /api/public/v1/devices` med push-token, OS, app-versjon, locale.
- Server kan sende push til en device, et segment eller en bruker via eksisterende push-tjeneste — nå multi-platform (FCM + APNS i tillegg til VAPID web).
- Universal links / app links genereres for ordre-bekreftelser, kampanje-kjøring, min-side-deeplink. Storefront-e-post bruker dem.
- Remote app-config `GET /api/public/v1/app-config` styres fra admin: feature-flags per tenant + per app-versjon, ingen app-store-update nødvendig.
- In-app purchase receipt-validering for Apple/Google på medlemskap-tier (Kategori F-integrasjon).
- App store metadata sync: tenant kan eksportere produkt-tekst + bilder for App Store Connect / Play Console.

## Out of scope
- Native app-rammeverk (vi leverer kun backend; tenant velger Expo/Flutter/native).
- Code push (over-the-air-oppdatering av JS-bundle).
- Biometrisk auth (delegert til app-laget).

## Steps
1. **Datamodell** — `mobile_devices` (device_id, push_token, os, app_version, user_id, last_seen), `app_remote_config` (key, value, app_version_min/max, segment), `iap_receipts` i `shared/schema/mobile.ts`.
2. **FCM + APNS-adaptere** — Ny `server/services/push/` med transport-velger basert på device-os. Re-bruker eksisterende push-event-modell.
3. **Device-registry-API** — REST + idempotency på `POST /devices`, `DELETE /devices/:id`. Token-rotasjon ved app-restart.
4. **Universal links** — `apple-app-site-association` + `assetlinks.json` på storefront-domener, generert per tenant. Deep-link-router bygger app-URL fra ordre/kampanje/produkt.
5. **Remote config** — Admin-side under "Mobil-app", key-value-editor med segment-targeting. App henter via cachet endpoint (5 min TTL).
6. **IAP-validering** — `POST /api/public/v1/iap/validate` mot Apple/Google receipt-API, oppretter membership eller booking-event-billett ved success.
7. **App store metadata-eksport** — Knapp i admin som genererer ZIP med tekst + screenshots (1024x1024 + landscape).
8. **Multi-tenant scoping** — Push-token unikt per tenant, deep-links scoped til tenant-domene, audit-logg på remote-config-endringer.

## Relevant files
- `shared/schema/multi-tenant.ts`
- `server/services/notification-center/`
- `server/api-public/`
- `client/src/pages/admin/_shell/`
