# B2B bedriftskontoer-UI + godkjenningshierarki + forfalls-pipeline (D)

## What & Why
Modul D har sterk pris-resolver, kreditt-sjekk, og RFQ→tilbud-flyt. Det som gjenstår er bedriftskonto-UI med flere innkjøpere, kjøps-godkjennings-hierarki, og forfalls-/inkasso-pipeline.

## Done looks like
- En bedriftskunde kan ha flere brukere med ulike roller (Innkjøper, Godkjenner, Admin)
- Innkjøper kan opprette ordre opp til sin grense; over grensen → krever godkjenning
- Godkjenner får varsel (e-post + in-app), kan godkjenne/avvise med begrunnelse
- Bedrifts-admin styrer brukere, grenser, leverings-adresser, kostnads-steder
- Forfalls-pipeline: forfalls-rapport pr. dag, automatiske påminnelser (3/7/14/30 dager), eskalering til inkasso etter konfig
- Inkasso-eksport (CSV) i format som de største norske inkasso-byråene aksepterer
- Kontrakts-pris-volum-trapper med faktisk tracking av oppnådd volum

## Out of scope
- Punchout-integrasjon mot kunde-ERP (kommer senere)
- Direkte API-integrasjon mot inkasso-byrå (CSV først)

## Steps
1. **Bedriftskonto-modell** — `business_accounts`, `business_account_users`, `business_account_roles`, `business_account_limits`.
2. **Godkjennings-flow** — Ny `purchase_approvals`-tabell, hekt på checkout for å pause ordre over grensen, varsler godkjenner, lar dem godkjenne/avvise.
3. **Bedrifts-admin-UI** — Selvbetjent portal i `/min-side` for bedrifts-admin: bruker-håndtering, grenser, levering, kostnadssteder.
4. **Forfalls-pipeline** — Nattlig jobb som plukker forfalte fakturaer, sender påminnelse via eksisterende e-post-tjeneste, oppdaterer status.
5. **Inkasso-eksport** — Generator for CSV-format som matcher Lindorff/Kredinor/Sergel/Visma-spec.
6. **Kontrakts-volum-tracking** — Lagre kumulativt volum pr. kontrakt, vis i pris-resolver-debugger.
7. **PDF-tilbuds-generator m/ branding** — Brukes i RFQ→tilbud, signert lenke, tracking av åpning/aksept.

## Relevant files
- `server/services/b2b/`
- `server/services/profit-engine/price-resolver.ts`
- `client/src/pages/min-side/`
- `shared/schema/b2b.ts`
- `docs/architecture/b2b-credit.md`
