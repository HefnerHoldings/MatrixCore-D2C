# admin-mobile

Expo-app for drift-varsler. Eier av tilkoblede sider kan se drift-innboksen
og kvittere/snooze varsler uten å logge inn på admin-web. Push erstatter
det meste av e-post-spammen.

Adskilt fra `artifacts/mobile-demo/` (som demonstrerer kunde-rettet SDK).

## To faner

- **Innboks** — speiler `/admin/matrixcore/drift-innboks`. Pull-to-refresh,
  sveip venstre = snooze 1t, sveip høyre = marker løst. Tap åpner detalj
  med `Åpne i admin`-knapp.
- **Innstillinger** — kategorier × kanaler (innboks/e-post/push),
  stilletid, test-push-knapp, liste over registrerte enheter, logg ut.

## Innlogging (QR-pairing)

Ingen passord. I admin-web → Drift → Innstillinger → Mobile enheter
genereres en engangs-QR-kode (TTL 5 min). Skann i appen, og enheten
registreres mot riktig tenant + bruker. Session-token lagres i
`expo-secure-store` (90 dager).

QR-payload er JSON:

```json
{
  "v": 1,
  "kind": "matrixcore-mobile-pair",
  "token": "…",
  "baseUrl": "https://admin.dittfirma.no",
  "tenantId": "…",
  "userId": "…",
  "expiresAt": "2026-05-22T12:00:00.000Z"
}
```

## Kjøre lokalt

```bash
cd artifacts/admin-mobile
npm install
npx expo start
```

Åpne i Expo Go på telefonen (samme nettverk som maskinen din). For å
kunne pare mot en lokal dev-server må telefonen kunne nå Replit-domenet
(bruk Replit-preview-URL som `baseUrl` i QR-koden — admin-web bruker
`STOREFRONT_ADMIN_BASE_URL` automatisk).

## Push uten ekte deploy

1. Pair appen mot dev-server som over.
2. Trykk "Send test-varsel til denne enheten" i Innstillinger.
3. Hvis FCM/APNS-credentials mangler i miljøet, returnerer testen
   `skipped` — push-stacken er konfigurert via
   `FCM_SERVICE_ACCOUNT_JSON` / `APNS_AUTH_KEY` (system-default) eller
   per-tenant via `connectors_installed` (kind=`notification`).

## Bygg / deploy

Denne runden: kun Expo Go / EAS development build. App Store / Play
Store-publisering kommer som egen oppgave.

```bash
npx expo prebuild        # generer iOS/Android-prosjekter
eas build --profile development --platform ios
eas build --profile development --platform android
```

## Push-stack på serveren

Backend bruker eksisterende `server/services/push/` (FCM HTTP v1,
APNS HTTP/2, web-push). Når `dispatch()` (i
`server/services/notifications/dispatch.ts`) sender et drift-varsel
videre på push-kanalen, leveres det til alle aktive `mobile_devices`
for hver mottaker-bruker. Stilletid honoreres for ikke-kritiske
varsler.

## API-overflate

- `POST /api/admin/drift-inbox/mobile-pair/init` — admin lager QR-token
- `POST /api/mobile/drift-inbox/pair/confirm` — app bytter mot session
- `GET  /api/mobile/drift-inbox` — liste
- `GET  /api/mobile/drift-inbox/:id` — detalj
- `POST /api/mobile/drift-inbox/:id/{read|snooze|resolve}`
- `GET/PUT /api/mobile/drift-inbox/preferences`
- `GET/DELETE /api/mobile/drift-inbox/devices[/:deviceId]`
- `POST /api/mobile/drift-inbox/test-push`

## Test

```bash
npm test          # jest-expo (boot + parse-QR-payload-tester)
```
