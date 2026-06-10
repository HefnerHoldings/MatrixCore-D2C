# Mobile device-registry + deep links + remote config (K)

## What & Why
Push-infrastruktur (VAPID + FCM + APNs) er på plass, men hele resten av modul K mangler: device-registry, app-versjoner, deep-link-router, remote config, og at native-apper i det hele tatt kan bygges på MatrixCORE.

## Done looks like
- Device-tabell registrerer hver app-installasjon (platform, app-versjon, OS-versjon, push-token, locale, sist-sett)
- Push kan målrettes mot segment, kunde, eller device-attributter
- Deep-link-router: `matrixcore://order/123` og `https://...` åpner riktig skjerm med korrekt fallback til web
- Remote config: tenant kan styre app-konstanter (feature-flagger, farger, kampanje-banner, vedlikeholds-modus) uten å publisere ny app-versjon
- App-versjon-policy: minste støttet versjon, oppgraderings-prompt
- Native-SDK-skjelett (React Native først) som dekker auth, push, deep-links, remote config, tracking, cart, checkout

## Out of scope
- Faktisk app-binær-bygg-pipeline (kunden gjør selv)
- iOS/Android-spesifikk UI (SDK leverer kun forretnings-laget)

## Steps
1. **Device-registry-modell** — Tabell `mobile_devices` koblet til kunde, push-token-håndtering (rotasjon, deaktivering).
2. **Push-targeting-utvidelse** — Eksisterende push-tjeneste utvides til å plukke devices via segment-query.
3. **Deep-link-router** — Backend-konfig pr. tenant + native-SDK-modul som matcher URL → skjerm + parametere.
4. **Remote-config-tjeneste** — Tenant-admin redigerer config-blob, app henter ved oppstart + intervall, cachet lokalt.
5. **App-versjon-policy** — Minste-versjon-sjekk ved login, oppgraderings-prompt-flow.
6. **React Native SDK v0.1** — `packages/mobile-sdk/`, dekker auth, push-registrering, deep-link-håndtering, remote-config-hook, track-API.
7. **Demo-app** — `artifacts/mobile-demo/` Expo-app som viser SDK i bruk.

## Relevant files
- `server/services/push/`
- `server/routes/admin-mobile-app.ts`
- `shared/schema/`
- `docs/utvidelser/K-mobile.md`
