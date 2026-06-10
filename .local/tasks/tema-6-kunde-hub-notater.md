# Kunde-Hub, notater, aktivitet og sanntid

## What & Why
Kunde-Hub mangler kommunikasjons-features (SMS), trygg merge, og notat/aktivitets-tidslinjen mangler forfatter-info, sanntid og eksport. Denne tasken samler alt rundt kunde-tidslinjen og notater.

## Done looks like
- Personlige SMS kan sendes fra Kunde-Hub.
- Sammenslåing av kunder krever bekreftelse før permanent sletting.
- Notater viser hvem som skrev/redigerte og når (server-bekreftet tidsstempel).
- Notater og utkast oppdateres i sanntid når kollegaer endrer dem.
- Sletting av andres notater krever bekreftelses-dialog.
- Aktivitets-tidslinjen lar supportere kommentere direkte; viser teller som badge på fanen i andre hub-er; kan eksporteres til CSV for revisjon.

## Out of scope
- Ny CDP-modell.

## Steps
1. **SMS fra Kunde-Hub** — UI + endepunkt som bruker eksisterende Twilio-integrasjon.
2. **Trygg merge** — Bekreftelses-dialog + audit-logg før permanent sletting.
3. **Notat-historikk og forfatter** — Server-side `created_by`/`updated_by`/timestamps; UI viser dette.
4. **Sanntid for notater** — Bruk eksisterende WS-broadcast for å pushe endringer.
5. **Bekreftelse ved sletting** — Dialog når brukeren sletter andres notater.
6. **Aktivitets-tidslinjen** — Inline-kommentarer; badge-teller på faner; CSV-eksport.

## Relevant files
- `client/src/pages/admin/kunde-hub/`
- `server/routes/admin-customers*.ts`

## Dekker forslag
#10, #12, #110, #112, #113, #117, #118, #119, #126, #127
