# Modul K — Mobile + native-app-backend fullføres

## What & Why
Push-infrastruktur (VAPID + FCM via #2524 + APNS via #2524) er levert. Gjenstående er device-registry, deep-linking + universal links, remote app-config, in-app purchase + receipt validation (Apple/Google) og app store metadata sync. Åpner native-app-bygging på MatrixCORE.

## Done looks like
- Native-app registrerer device-id + OS-versjon + app-versjon ved oppstart; admin ser device-liste pr. kunde.
- Deep-links (`matrixcore://produkt/123`) og universal links åpner rett skjerm i appen.
- App-feature-flags styres fra admin uten app-store-oppdatering.
- Apple/Google in-app purchase-kvitteringer valideres serverside og resulterer i medlemskap/subscription.
- App store metadata (skjermbilder, beskrivelse, lokalisering) synkes fra admin til App Store Connect / Google Play.
- Modul-kortet viser "Levert" for K.

## Out of scope
- Bygge selve native-appen (egen artifact-vurdering).
- React Native-skjelett (krever artifacts-skill).

## Steps
1. **Device-registry** — Tabell for devices (token, OS, app-versjon, sist-sett) koblet til customer; brukes for push-targeting.
2. **Deep-linking + universal links** — Konfig pr. tenant (app-id, host), serverside association-files (.well-known), router-mapping.
3. **Remote app-config** — Endepunkt under public BaaS som leverer feature-flags pr. tenant + app-versjon; appen cacher med TTL.
4. **In-app purchase + receipt validation** — Apple App Store Server API + Google Play Developer API for kvittering-verifisering, mapping til membership/subscription.
5. **App store metadata sync** — Admin-UI for metadata pr. lokalisering, push til App Store Connect og Google Play via API.
6. **Oppdater modul-katalogen** — Status "Levert".

## Relevant files
- `server/services/push/`
- `shared/schema/` (devices, app-config)
- `docs/utvidelsesmuligheter-backend.md:169-174`
- `client/src/pages/admin/_shell/matrixcore/backendModulesCatalog.ts`
