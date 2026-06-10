# Fraud — "Ventende promoteringer"-oversikt og batch-aksjoner

## Mål
`POST /api/admin/behavioral/signatures/promote` finnes og kjører automatisk promotering av kandidat-signaturer som har høy presisjon. Men:
- Det finnes ingen oversikt over hvilke signaturer som er kandidater og hvor langt de har kommet.
- Saksbehandleren må klikke seg gjennom én og én signatur i `FraudSignatures.tsx` for å godkjenne/avvise.
- Det er ingen audit av hvem som promoterte hva og når i bulk.

## Scope

### Backend-endringer
1. Nytt endepunkt `GET /api/admin/behavioral/signatures/pending-promotion` som returnerer alle signaturer med:
   - Status = `candidate`
   - Min. 5 observasjoner (terskel justerbar via query)
   - Beregnet presisjon (`fraud_hit_count / observation_count`)
   - Siste 10 matches per signatur (visitor_id, tidspunkt, ordre-id hvis tilkoblet)
2. Nytt endepunkt `POST /api/admin/behavioral/signatures/bulk-label` som tar `{ ids: string[], action: 'confirm' | 'retire', reason: string }` og oppdaterer alle i én transaksjon. Logger til `analyst_labels` per signatur.
3. Eksisterende `promote`-endepunkt utvides med dry-run-mode som returnerer hvilke signaturer ville bli promotert uten å gjøre det.

### UI
1. Ny seksjon "Ventende promoteringer" på `FraudSignatures.tsx` (eller egen tab).
2. **Tabell**:
   - Checkbox per rad
   - Signatur-fingerprint (kort hash)
   - Antall observasjoner
   - Antall fraud-treff (matches)
   - Beregnet presisjon (% med farget badge: rød < 50%, gul 50-80%, grønn > 80%)
   - Første-sett, sist-sett
   - "Vis matches"-knapp som ekspanderer rad og viser de siste 10 matches
3. **Bulk-aksjons-bar** (synlig når ≥1 valgt):
   - "Godkjenn valgte (N)" → modal med begrunnelse-felt → kaller bulk-label med action=confirm.
   - "Avvis valgte (N)" → samme flyt med action=retire.
4. **Auto-promote-knapp**: kjører eksisterende promote-endepunkt med dry-run først → modal viser preview → bekreft → kjører ekte.

## Akseptanse
- Liste viser alle kandidater som krysser terskel.
- "Vis matches" gir kontekst for godkjennings-beslutning.
- Bulk-godkjenn flytter alle valgte til `active` og logger én rad per i `analyst_labels`.
- Auto-promote dry-run viser preview før kjøring.

## Avhenger av
- Ingen, men relaterer til #341, #342, #345, #346, #347 (fraud-detalj-features).

## Filer som berøres
- `server/routes/admin-fraud-behavior.ts`
- `client/src/pages/admin/_shell/FraudSignatures.tsx`
- `client/src/hooks/useAdminApi.ts`
