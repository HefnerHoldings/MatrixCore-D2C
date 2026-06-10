# Ordre-arkitektur T6: Kunde-360 + inkasso + bank-import-matching

## What & Why
Bygger kunde-vendt synlighet (Kunde-360-utvidelse, review-kø) og automatisert oppfølging av ubetalte fakturaer (påminnelser, inkassovarsel, Riverty-eksport, bank-fil-matching mot KID). Dekker fase 9 og 10 i 13-fase-planen.

Eksisterende `Kunde360Drawer.tsx`, `KundeDetalj.tsx`, `KundeVerkstedet.tsx` utvides — bygger ikke fra null. Eksisterende `customer-portal.ts` brukes for kundeportal-faner.

## Done looks like
- Kunde-360 har fem nye faner: Dokumenter, Vilkår, Fingerprint, Sporing, Reskontro — i tillegg til eksisterende Ordrer
- Identitets-graf vises som visuell node-graf per kunde med klikkbare noder for å navigere til andre koblede kunder
- Review-kø-side viser ordre med fraudScore 61–90 sortert etter eldste først, med graf-snapshot, fingerprint, identitets-flagg, og godkjenn/avvis-knapp
- Godkjenning av ordre i review-kø trigger `tracking-flush` (T4) som batch-fyrer events
- Saksmappe-eksport-knapp lager zip med alle dokumenter, fingerprint-snapshot, vilkårsversjon, e-post-headers (DKIM/SPF) og sporing — for tvist-håndtering
- Påminnelses-cron sender vennlig påminnelse 1 dag etter forfall, lov-pålagt inkassovarsel 14 dager etter forfall, oversendelse 28 dager etter
- Riverty-eksport lager CSV (eller API-call hvis konfigurert) med alle fakturaer markert for handoff
- Bank-fil-import (OCR/CAMT fra T2) kjører automatisk matching mot KID, oppretter `payment_received`-events i `invoice_ledger`, setter `invoices.paidAt`
- Ikke-matchede innbetalinger havner i admin-flyt for manuell tilordning

## Out of scope
- SAF-T-eksport (T7)
- Regnskaps-konnektorer til Tripletex/Fiken (T7)
- Vipps/Klarna (T8)
- BankID

## Steps
1. **Dokumentasjon før bygging** — Utvid `docs/architecture/06-accounting.md` med inkasso-pipeline, bank-import-matching-algoritme, Riverty-format. Ny `docs/architecture/09b-customer-360-and-review.md` med Kunde-360-fanene, review-kø-flyt, saksmappe-format.
2. **Datamodell** — `invoice_reminders` (invoiceId, kind: reminder_1/reminder_2/inkasso_notice/handoff, sentAt, dueByLawAt, feeAmount), `payment_matches` (innbetaling → faktura, manuell eller auto), `unmatched_payments` (utvidet fra T2 med review-felter).
3. **Bank-fil-parser** — OCR/BBS-format og CAMT.054 ISO 20022-XML. For hver innbetaling: ekstraher KID, beløp, betalt-dato, betalers konto. Skriv til `unmatched_payments` først.
4. **Auto-matching** — Cron kjører etter hver bank-import: for hver `unmatched_payment` med KID, finn `invoices.kid = X`, sjekk beløp matcher (med ±1 NOK toleranse for delvis betaling), opprett `payment_matches`-rad + `payment_received`-event i `invoice_ledger` + sett `invoices.paidAt`. Bokfør Dr 1920 / Cr 1500 (T2-hooks).
5. **Manuell-matching-UI** — Side under nettbutikk-hub: liste over ikke-matchede innbetalinger med søk på beløp/dato, knapp "tilordne til faktura" som viser kandidater.
6. **Inkasso-cron `invoice-collections-tick`** — Daglig kl 09:00. For hver ubetalt faktura: dager-siden-forfall avgjør utsending. +1 dag = påminnelse 1 (uten gebyr). +14 dager = inkassovarsel (med 14-dagers betalingsfrist, lov-pålagt formulering). +28 dager = handoff til Riverty.
7. **Påminnelses-maler** — Tre nye standardmaler i T3-systemet: vennlig påminnelse, inkassovarsel (lov-konform), handoff-bekreftelse. Vedlegg: oppdatert faktura-PDF med påminnelses-gebyr.
8. **Riverty-eksport** — CSV-format med kolonner Riverty krever (kunde, faktura, beløp, dato, KID). Endepunkt `POST /api/admin/collections/handoff` som markerer alle modne fakturaer + genererer eksport-fil. API-modus som senere alternativ.
9. **Kunde-360 Dokumenter-fane** — Liste alle `customer_documents` for kunden (gruppert etter type), klikk åpner PDF i drawer. Filter på dato + type.
10. **Kunde-360 Vilkår-fane** — Vis hver `customer_consents`-rad med vilkårsversjon, akseptert-tidspunkt, IP, user-agent, metode (checkbox/digital signatur). Snarvei til å vise full vilkårstekst.
11. **Kunde-360 Fingerprint-fane** — Vis `order_fingerprints` per ordre: IP, geolokasjon, UA, skjerm, tidssone, canvas-hash, audio-hash, doNotTrack. Highlight når fingerprints varierer betydelig på tvers av ordre fra samme kunde.
12. **Kunde-360 Sporing-fane** — Tidslinje av alle `shipments.events` for kundens ordre. Vis withdrawal-deadline-nedteller per leverte ordre.
13. **Kunde-360 Reskontro-fane** — Liste alle åpne fakturaer med status, alder, forfall, total. Sum åpen reskontro øverst. Aldersfordeling-mini-chart.
14. **Identitets-graf-visualisering** — Node-graf-komponent (D3 eller vis-network) som viser kundens phone/email/address/name-noder og kantene mellom. Klikk på node → vis andre kunder som deler den noden. Highlight noder som har fyrt mutasjons-signaler.
15. **Review-kø-side** — Ny side under nettbutikk-hub `nettbutikk/review`. Liste over ordre med trackingGateStatus=pending_review. Per ordre vis: graf-snapshot, fingerprint, fraud-flag-liste, score, godkjenn/avvis-knapper. Avvisning kansellerer ordre + sender e-post.
16. **Godkjenn-flyt** — Ved godkjenning: sett `trackingGateStatus='approved'` + `trackingApprovedBy=admin-id` → `tracking-flush-tick` (T4) plukker opp og fyrer events.
17. **Saksmappe-eksport** — Knapp i Kunde-360 og review-kø: lager zip med alle dokumenter (PDFer), fingerprint-snapshot (json), vilkårsversjon (PDF), e-post-headers fra Resend-API (DKIM/SPF-bevis), shipments-events (json), graf-snapshot (json + render). Filnavn `kunde-{id}-saksmappe-{dato}.zip`.
17b. **Kundeportal — Fakturaer-fane** — Utvid kundeportalen med `/portal/fakturaer`-side som viser kundens egne fakturaer: status (utstedt/forfalt/betalt), beløp, KID, forfall, nedlasting av PDF, betalings-instruksjoner. Henter fra eksisterende `invoices` + `invoice_ledger` filtrert på kundens `customerId`. Ingen admin-data lekker — rate-limit + auth via eksisterende magic-code-flow.
18. **Dokumentasjon-oppdatering ved ferdig** — Oppdater begge dokumenter med faktiske faner, endepunkter, cron-konfig, Riverty-format-spec, og guide for hvordan en utvikler legger til ny inkasso-partner eller ny Kunde-360-fane.

## Architectural constraints
- **Inkasso-frister er lov-pålagte**: 14 dager fra forfall til inkassovarsel kan sendes (Inkassoloven §9). Ikke shortcut.
- **Bank-import-matching må logge ALL aktivitet**: hver match og hver mismatch logges i `invoice_ledger` + `payment_matches` for revisjon.
- **Saksmappe må kunne reproduseres**: alle vedlegg må være immutable arkiverte fra T2 — vi henter, ikke regenererer.
- **Review-kø-godkjenning er audit-pliktig**: `trackingApprovedBy` + tidspunkt + ordre-snapshot lagres permanent.
- **Hub-plassering**: review under `nettbutikk/review`, inkasso under `nettbutikk/inkasso`, bank-import under `nettbutikk/regnskap/import`.
- **Identitets-graf-visning er read-only**: ingen redigering av kanter — disse genereres bare av faktiske ordrer.

## Relevant files
- `client/src/pages/admin/_shell/Kunde360Drawer.tsx`
- `client/src/pages/admin/_shell/KundeDetalj.tsx`
- `client/src/pages/admin/_shell/KundeVerkstedet.tsx`
- `client/src/pages/admin/_shell/SvindelSenter.tsx`
- `server/routes/customer-portal.ts`
- `server/fraud-engine.ts`
- `shared/schema/orders.ts`
- `client/src/pages/admin/_routes.ts`
