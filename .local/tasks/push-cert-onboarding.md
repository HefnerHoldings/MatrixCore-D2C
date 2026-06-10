# Push-sertifikat-onboarding per tenant

## What & Why
Push-koden (FCM/APNS/web-push) er fullt implementert via
`server/services/push/`, men sertifikater må legges inn i
`connector_secrets` per tenant. I dag finnes ingen admin-UI for dette
— det må gjøres via direkte DB-insert eller env-var-default. For
selvbetjent tenant-onboarding må vi ha skjema.

## Done looks like
- Ny seksjon "Push-varsler" under MatrixCore → Innstillinger der
  tenant-admin kan lime inn FCM service-account JSON, APNS .p8 + key
  ID + team ID + bundle ID, og web-push VAPID-nøkler.
- Lagring krypteres i `connector_secrets` med riktig kind/provider.
- "Send test-push"-knapp som faktisk leverer til admin-brukerens
  registrerte enhet og rapporterer ok/feil.
- Status-rad pr. provider: konfigurert / ikke konfigurert / siste
  leveranse-feil.

## Out of scope
- App Store / Play Store-publisering — eget spor (#3087).
- Multi-bundle-id-støtte for APNS.

## Steps
1. **Skjema** — Admin-UI med tre tabs (FCM/APNS/Web Push), validering
   av JSON og PEM, lagre via `/api/admin/connectors/push`.
2. **Backend** — PUT-rute som skriver til `connectors_installed` +
   `connector_secrets`, leser eksisterende status.
3. **Test-push** — Knapp som kaller eksisterende `sendPush()` mot
   admins egen mobile-device-rad og viser leveranse-svar inline.

## Relevant files
- `server/services/push/`
- `server/routes/admin-mobile-drift.ts`
- `shared/schema/mobile.ts`
- `client/src/pages/admin/_shell/matrixcore/Innstillinger.tsx`
