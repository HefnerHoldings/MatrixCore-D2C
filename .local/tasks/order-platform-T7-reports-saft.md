# Ordre-arkitektur T7: Rapporter + SAF-T + regnskaps-konnektorer

## What & Why
Bygger rapport-laget som regnskapsfører og revisor trenger, SAF-T-eksport (Standard Audit File for Tax) som Skatteetaten kan kreve på 14 dagers varsel ved bokettersyn, og første konnektor til eksternt regnskapssystem (CSV-fallback + valgt API basert på brukerens svar).

Dekker fase 11 i 13-fase-planen.

## Done looks like
- Admin har syv standard-rapporter under matrixcore-hub: restkontroll, aldersfordeling, MVA-grunnlag per termin, salgsjournal, kundespesifikasjon, periodeavslutning, SAF-T full
- Hver rapport er PDF + CSV (SAF-T er XML)
- SAF-T XML følger Skatteetatens v1.30-spesifikasjon med GeneralLedgerEntries, Customers, SalesInvoices, TaxTable, MasterFiles
- Periodeavslutning produserer aggregert journalrapport som kan bokføres som ÉN samle-postering i eksternt regnskapssystem
- Konnektor-arkitektur lar admin velge regnskaps-system (Tripletex/Fiken/PowerOffice/Visma/Conta) og pushe periode-rapporter via API
- CSV-eksport som universell fallback hvis ingen API-konnektor er valgt
- Hver eksport logges i `accounting_exports` med hash, antall bilag, ekstern referanse, status

## Out of scope
- A07/A08 lønn-rapportering (ikke relevant for ordre-arkitekturen)
- Periodisk MVA-melding direkte til Skatteetaten (admin eksporterer grunnlag, sender selv eller via regnskapsfører)
- Integrasjon mot Altinn
- Vipps/Klarna (T8)

## Steps
1. **Dokumentasjon før bygging** — Skriv `docs/architecture/10-reports-and-saft.md` med rapport-katalog, SAF-T-skjema-mapping, regnskaps-konnektor-arkitektur (interface), lov-referanser (Skattebetalingsloven, SAF-T forskrift).
2. **Rapport-tjeneste** — `ReportService` med metoder: `restkontroll(asOf)`, `agingAR(asOf)`, `vatBasis(period)`, `salesJournal(period)`, `customerLedger(customerId, period)`, `periodClose(period)`. Hver returnerer både JSON-data (for UI) og PDF/CSV-buffer (for nedlasting).
3. **PDF-rapport-generator** — Felles mal med firma-header (fra `company_profiles`), tittel, periode-info, tabell-data, sum-rad, sidefot med generering-tidspunkt + bruker.
4. **Restkontroll-rapport** — Liste alle `invoices` med åpen balanse (fra `invoice_ledger`-sum) per kunde, sortert etter forfall. Sum åpen totalt + per kunde.
5. **Aldersfordeling** — Buckets 0-30/31-60/61-90/91+ dager forfalt. Per kunde og total.
6. **MVA-grunnlag** — Per MVA-sats (25% / 15% / 12% / 6% / 0%): grunnlag + utgående mva for perioden. Tilsvarer rader i MVA-melding.
7. **Salgsjournal** — Kronologisk liste over alle utstedte fakturaer i perioden med fakturanummer, kunde, beløp, MVA, betalt-status.
8. **Kundespesifikasjon** — Per kunde: alle fakturaer + innbetalinger i perioden, IB + UB, transaksjons-historikk fra `invoice_ledger`.
9. **Periodeavslutning** — Aggregerer alle `accounting_entries` i perioden per konto, produserer journalrapport (én sum per konto) + låser perioden (`accounting_periods.status='closed'`). Kan brukes som samle-bilag i eksternt regnskapssystem.
10. **SAF-T-generator** — Bygg XML iht. SAF-T Financial v1.30. Mappe interne tabeller til SAF-T-skjema: `MasterFiles/GeneralLedgerAccounts` ← NS 4102-kontoplan, `Customers` ← customers, `SalesInvoices` ← invoices + invoice items, `TaxTable` ← MVA-satser, `GeneralLedgerEntries` ← accounting_entries gruppert per journal. Valider mot XSD.
11. **`AccountingConnector`-interface** — Felles abstraksjon: `pushJournal(periodReport)`, `pushCustomers(customers)`, `fetchChartOfAccounts()`. Implementeres av flere connectors.
12. **CSV-fallback-konnektor** — Universell fallback: lager CSV i SIE 4-format eller generisk konto/debet/kredit-format som de fleste regnskapssystemer kan importere.
13. **Tripletex-konnektor (eller valgt prim)** — Implementerer interface mot Tripletex API. Konfig: bruker-ID, API-token. Push periode-journal som én samle-bilag. Hvis bruker ikke har valgt enda, leveres bare CSV-fallback med stub for senere konnektorer.
14. **Eksport-cron** — Etter periode-låsing: hvis konnektor er valgt og auto-eksport er på, push automatisk. Logg til `accounting_exports`.
15. **Admin-UI** — Ny side `matrixcore/rapport/regnskap` med rapport-katalog, periode-velger, format-velger (PDF/CSV/SAF-T), generér-knapp + nedlasting. Ny side `koblinger/regnskap` for konnektor-konfig.
16. **SAF-T-eksport-knapp** — Egen knapp "Eksporter SAF-T for periode" med periode-velger, generering kan ta tid (background job med status-polling), nedlastingslenke når ferdig.
17. **Dokumentasjon-oppdatering ved ferdig** — Oppdater `10-reports-and-saft.md` med faktisk SAF-T-mapping-tabell, eksempel-XML, konnektor-konfig per system, og guide for hvordan en utvikler legger til ny regnskaps-konnektor.

## Architectural constraints
- **SAF-T må valideres mot XSD**: ikke produserer ugyldig XML — Skatteetaten avviser.
- **Periode-låsing er irreversibel**: bilag i lukket periode kan ikke endres. Korrigeringer må føres som motpost i åpen periode (god regnskapsskikk).
- **Konnektor-eksport er audit-trail**: hver kjøring logges med hash av data + ekstern referanse-ID for sporing.
- **Hub-plassering**: rapporter under `matrixcore/rapport`, regnskaps-konnektorer under `koblinger/regnskap`.

## Relevant files
- `shared/schema/orders.ts`
- `shared/schema/system.ts`
- `client/src/pages/admin/_shell/RapportBygger.tsx`
- `client/src/pages/admin/_shell/KoblingerHub.tsx`
- `client/src/pages/admin/_routes.ts`
