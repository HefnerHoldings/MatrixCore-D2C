# Admin-dokumentasjon — Oversikt

Dette er den sentrale dokumentasjonen for hvordan admin-systemet fungerer.

## Hvorfor denne dokumentasjonen finnes

Tidligere har samme ord (f.eks. "konvertering", "ordre", "omsetning") betydd forskjellige ting i forskjellige deler av admin. Det har skapt forvirring i rapportering og beslutningstaking. Denne dokumentasjonen er sannhetskilden for:

- Hva hvert begrep betyr
- Hvordan tall regnes ut
- Når data registreres og hvor det havner
- Hvilken attribusjonsmodell som brukes hvor

## Innhold

| # | Fil | Hva den dekker |
|---|---|---|
| 01 | [Begreper](./01-begreper.md) | Sentral ordliste — start her |
| 02 | [Datamodell](./02-data-modell.md) | Tabeller, felter, relasjoner |
| 03 | [Livssyklus](./03-livssyklus.md) | Fra annonseklikk til firet konvertering |
| 04 | [Attribusjon](./04-attribusjon.md) | First-touch / last-touch / hybrid |
| 05 | [Rapportering](./05-rapportering.md) | Hva betyr hvert tall i admin |
| 06 | [Status-pipeline](./06-status-pipeline.md) | Ordrestatuser og overganger |
| 07 | [Tracking og events](./07-tracking-og-events.md) | Touchpoints, funnel, conversions |
| 08 | [Forbedringsplan](./08-forbedringsplan.md) | Quick wins + langsiktige endringer |

## Målgruppe

- **Ikke-tekniske admin-brukere:** Les 01, 05, 06.
- **Marketing/CRO:** Les 03, 04, 05, 07.
- **Utviklere:** Les alle, spesielt 02 og 03.

## Versjonering

Dette dokumentet oppdateres parallelt med kodebasen. Hver gang en kategori endres, skal tilhørende fil oppdateres samtidig — gjerne i samme PR/commit.
