# Admin mobil-app for drift-varsler

## What & Why
Eier av tilkoblede sider trenger å se drift-varsler og kvittere/snooze dem mens de er på farten — uten å logge inn på admin-web. Vi lager en dedikert Expo-app `artifacts/admin-mobile/` som speiler drift-innboksen og mottar push. Holdes bevisst minimalistisk: to faner (Innboks + Innstillinger). E-post-spammen elimineres i den andre oppgaven, push erstatter den.

Adskilt fra eksisterende `artifacts/mobile-demo/` slik at kunde-rettet utforskning ikke blandes med drift-app. Bruker eksisterende push-stack (`server/services/push/`) og `mobile_devices`-tabellen.

## Done looks like
- Nytt artifact `artifacts/admin-mobile/` (Expo + React Native + TypeScript) som bygger og kan startes med `npx expo start`.
- **Innlogging via QR-pairing**: I admin-web under Drift → Innstillinger → Mobile enheter genereres en engangs-QR-kode. Bruker scanner i appen, og enheten registreres mot riktig tenant + bruker i `mobile_devices`-tabellen og henter en langvarig session-token. Ingen passord på lite tastatur.
- **Fane 1 — Innboks**: Samme rader som admin-web (severity-stripe, tittel, kilde, tidspunkt). Tap åpner detalj-skjerm med full melding, metrics, og knapp «Åpne i admin» (deep-link til web). Sveip venstre = snooze 1t. Sveip høyre = marker løst. Pull-to-refresh. Uleste teller på fane-ikonet.
- **Fane 2 — Innstillinger**: Samme kategorier, kanaler og stilletid som admin-web — leser/skriver mot samme `/api/admin/drift-inbox/preferences`-endpoint. I tillegg: «Test push»-knapp som sender en lokal test-notifikasjon for å bekrefte at push fungerer. Liste over registrerte enheter med «Fjern denne enheten».
- Push mottas via FCM (Android) og APNS (iOS) gjennom eksisterende sender. Trykk på push åpner riktig detalj-skjerm i appen.
- Når `dispatch()` (fra forrige oppgave) sender til en bruker med push-kanal PÅ, leverer den til alle registrerte enheter. Stilletid respekteres for ikke-kritiske varsler.
- README i `artifacts/admin-mobile/` beskriver bygg/test/deploy for Expo, inkludert hvordan koble til lokal dev-server.

## Out of scope
- Native iOS/Android publishering til app-stores — kun Expo Go / dev-build i denne runden.
- Offline-modus, krypterte lokal-cache eller biometri — push-tap åpner detalj som tom skjerm hvis offline, da må man pulle.
- Cross-tenant-bytting i mobil-app — én tenant per device-registrering. Bruker med flere tenanter parrer flere ganger.
- Lokal redigering av terskler/system-innstillinger.

## Steps

1. **Sett opp Expo-artifact** — Initialiser `artifacts/admin-mobile/` (Expo SDK 51+, TypeScript, React Navigation tabs). Følg `artifacts`-skillet for korrekt artifact-oppsett. Gjenbruk `packages/mobile-sdk/` for enhetsregistrering.

2. **QR-pairing-flyt** — Backend-endpoint `POST /api/admin/drift-inbox/mobile-pair/init` genererer engangs-token (TTL 5 min) som returneres som QR. App skanner med `expo-barcode-scanner`, kaller `POST /api/mobile/drift-inbox/pair/confirm` med token + push-token + device-info, får tilbake en langvarig session-token som lagres sikkert (`expo-secure-store`).

3. **Innboks-skjerm** — Liste basert på `/api/mobile/drift-inbox` (samme datakontrakt som web-versjonen, men i mobil-format). Implementer pull-to-refresh, sveip-handlinger (`react-native-gesture-handler`), severity-fargestripe, og uleste-teller på fane-ikonet via badge.

4. **Detalj-skjerm + deep-link** — Tap på rad åpner detalj med full body, metrics fra `metadata`, og knapp «Åpne i admin» som åpner `STOREFRONT_ADMIN_BASE_URL` med riktig sti. Tap fra push-notifikasjon ruter direkte til samme skjerm.

5. **Innstillinger-skjerm** — Speiler admin-web sin innstillinger-drawer. Bruker samme `/api/admin/drift-inbox/preferences` (eller en `/api/mobile/...`-spegling). Test-push-knapp kaller backend som sender en notifikasjon til denne ene enheten. Liste over registrerte enheter med fjern-handling.

6. **Push-mottak** — `expo-notifications` + integrasjon med `server/services/push/`. Registrer FCM/APNS-token ved første kjøring, lagre via `mobile_devices`-tabellen. Håndter tap-på-push for dyplinking.

7. **Testing og dokumentasjon** — Jest/RTL-tester for navigasjon og pairing-flyt. README med hvordan kjøre lokalt (Expo Go), hvordan parre mot lokal dev-server (krever at telefon når Replit-domenet), og hvordan teste push uten ekte deploy. Storefront-test-suite og typecheck skal fortsatt være grønne.

## Relevant files
- `artifacts/mobile-demo/`
- `packages/mobile-sdk/`
- `server/services/push/index.ts`
- `shared/schema/mobile.ts`
- `.local/skills/artifacts/SKILL.md`
- `replit.md`
