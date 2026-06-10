# Salgsmotor: manuelle ordre, B2B, MVA per land

## What & Why
Vi kan i dag bare ta imot ordrer som kunden selv legger inn på fronten. Vi mangler: telefon-/messenger-ordrer (manuell ordre i admin), tilbud/draft-ordrer som sendes til kunde med betalingslenke, B2B-prislister med org.nr og forfallsregler, og MVA-håndtering per land med OSS/IOSS-felter for EU-salg. Denne bolken gir admin en fullverdig salgsmotor som dekker alle salgskanaler — ikke bare nettbutikk.

## Done looks like
- Admin kan opprette en ordre direkte i Nettbutikk → Ordre → "Ny manuell ordre" med kunde-søk, varelinjer, prisoverstyring og valg av betalingsmetode
- Admin kan lage en draft/tilbud, sende det på epost med betalingslenke, og se status (sett, betalt, utløpt)
- Kundespesifikke prislister (B2B-segment) gir andre priser/rabatter enn standard, fungerer både i admin og på fronten ved innlogging
- MVA-felt per land håndteres riktig på faktura, og OSS/IOSS-merking vises ved EU-salg
- Faktura-generering for B2B inkluderer organisasjonsnummer, forfall 14/30 dager og purrings-eskalering

## Out of scope
- Full ERP-integrasjon (kun salg-siden, ikke produksjon/leverandør-økonomi)
- Multi-valuta visning på fronten utover NOK/EUR/SEK (egen senere bolk)
- B2B-godkjennings-arbeidsflyter i flere ledd (én bestiller per kunde først)

## Steps
1. **Manuell ordre i admin** — "Ny ordre"-wizard: kunde-søk eller -opprett, varelinjer med søk i katalog, pris-overstyring med kommentar, betalingsmetode (faktura/Vipps/Klarna/Stripe), bekreftelses-epost.
2. **Draft/tilbud med betalingslenke** — Tilstand "draft" på ordre, generer signert URL, send via epost-template, vis åpne tilbud i admin med utløpsdato.
3. **B2B-prislister** — Datamodell `price_lists` og `price_list_assignments` på kunde/segment. Front og admin respekterer den aktive prislisten ved checkout og admin-ordre.
4. **MVA per land + OSS/IOSS** — Utvid faktura-modellen med `country_code`, `vat_rate`, `oss_scheme`. Beregn MVA basert på leveringsland. Generer OSS-rapport-eksport.
5. **B2B-faktura-flyt** — Faktura-template med org.nr-felt, forfalls-regler per kunde, automatisk purring etter 14/28/35 dager, deretter inkasso-handoff (eksisterer).
6. **Eksponer i admin** — Knapper og filtre for "Manuell", "Draft", "B2B", "EU-OSS" i Ordre-listen og Faktura-listen.

## Relevant files
- `server/routes/orders.ts`
- `server/services/billing/invoice-service.ts`
- `server/services/billing/sequence.ts`
- `server/services/billing/pdf.ts`
- `server/services/subscription-pricing.ts`
- `shared/schema/orders.ts`
- `shared/schema/billing.ts`
- `shared/schema/accounting.ts`
- `client/src/pages/admin/_routes.ts`
