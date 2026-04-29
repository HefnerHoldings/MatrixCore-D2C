# Rapporter, SAF-T og regnskaps-konnektorer

Task #228 (T7). Bygger rapport-laget som regnskapsfører/revisor trenger,
SAF-T-eksport for Skatteetaten, og første sett konnektorer mot
eksterne regnskapssystemer.

## Lov-grunnlag

- **Bokføringsloven §10** — fortløpende bokføring uten hull i sekvens.
- **Bokføringsloven §13** — oppbevaringsplikt 10 år for primær-doks.
- **Skattebetalingsloven §5-1** og **Bokføringsforskriften §7-8** —
  Skatteetaten kan kreve SAF-T på 14 dagers varsel ved bokettersyn.
- **SAF-T Financial v1.30** — Skatteetatens XML-spec
  ([dokumentasjon](https://www.skatteetaten.no/bedrift-og-organisasjon/starte-og-drive/rutiner-regnskap-og-kassasystem/saf-t-regnskap/dokumentasjon/)).
- **MVA-meldingen** — periodevis grunnlag per sats; vi eksporterer
  grunnlag, admin sender selv eller via regnskapsfører.

## Rapport-katalog

Alle rapporter genereres av `ReportService`
(`server/services/accounting/report-service.ts`). Hver rapport
returnerer både JSON-data (for UI) og PDF/CSV-buffer (for nedlasting).
SAF-T er XML.

| Slug | Tittel | Hovedinput | Format |
| --- | --- | --- | --- |
| `restkontroll` | Restkontroll | `asOf` (default: i dag) | PDF, CSV |
| `aldersfordeling` | Aldersfordeling kundefordringer | `asOf` | PDF, CSV |
| `mva-grunnlag` | MVA-grunnlag per termin | `period` (`YYYY-MM` eller `YYYY-Q1..Q4`) | PDF, CSV |
| `salgsjournal` | Salgsjournal | `period` | PDF, CSV |
| `kundespesifikasjon` | Kundespesifikasjon | `customerId`, `period` | PDF, CSV |
| `periodeavslutning` | Periodeavslutning (samle-bilag) | `period` (`YYYY-MM`) | PDF, CSV |
| `saf-t` | SAF-T full-eksport | `period` (`YYYY-MM`) | XML |

### Rapport-detaljer

**Restkontroll** — én linje per åpen `invoices`-rad. Åpen balanse =
`SUM(invoice_ledger.amount)` per `invoiceId`. Sortert etter forfall,
gruppert per kunde med sub-sum.

**Aldersfordeling** — buckets `0-30 / 31-60 / 61-90 / 91+` dager
forfalt. Samme datakilde som restkontroll, men aggregert per kunde og
bucket. PDF har sum per bucket nederst.

**MVA-grunnlag** — per MVA-sats (25%, 15%, 12%, 6%, 0%): grunnlag
(eks. mva) + utgående mva. Kalkuleres fra `accounting_entries` på
salgs-kontoer (3000-3299) gruppert med sin tilknyttede MVA-konto
(2700/2710/2720). Tilsvarer postene 1-9 i MVA-meldingen.

**Salgsjournal** — kronologisk liste over `invoices` med `status IN
('issued', 'paid', 'overdue', 'reminder_sent', 'inkasso')` i perioden.
Felter: fakturanummer, dato, kunde, beløp eks. mva, mva, totalt,
betalt-status. Sum-rad nederst.

**Kundespesifikasjon** — for én kunde i perioden: alle fakturaer +
alle innbetalinger fra `invoice_ledger`, sortert kronologisk. IB
(inngående balanse — sum åpen ved periode-start), bevegelser, UB
(utgående balanse).

**Periodeavslutning** — aggregerer `accounting_entries` i perioden
per konto og front-dimensjon, produserer journalrapport (én sum
debet + én sum kredit per konto-dimensjon-par). Kan eksporteres
til regnskapssystem som ÉN samle-postering. Lukker også perioden
(`accounting_periods.status = 'closed'`) hvis admin trykker «Lukk &
eksporter». Lukking er irreversibel.

**SAF-T** — se eget kapittel under.

## SAF-T v1.30 — skjema-mapping

XML-namespace: `urn:StandardAuditFile-Taxation-Financial:NO`.

```
AuditFile
├── Header (versjon, periode, programvare, firma-info)
├── MasterFiles
│   ├── GeneralLedgerAccounts        ← accounting_accounts (NS 4102)
│   ├── Customers                    ← customers (kun de med invoices i perioden)
│   ├── Suppliers                    ← (utelatt — vi har ingen leverandørgjeld i T7)
│   ├── TaxTable                     ← MVA-satser fra chart-of-accounts.ts
│   └── AnalysisTypeTable            ← `Front` som analysis-type for dimensjonFront
├── GeneralLedgerEntries
│   └── Journal[]                    ← bilag gruppert per voucher_number
│       └── Transaction[]            ← entries innen samme voucher
│           └── Line[]               ← debet/kredit-rader
└── SourceDocuments
    └── SalesInvoices
        └── Invoice[]                ← invoices + invoice items i perioden
```

### Mapping-tabell

| SAF-T element | Intern kilde |
| --- | --- |
| `Header.AuditFileVersion` | Konstant `1.30` |
| `Header.AuditFileCountry` | `NO` |
| `Header.AuditFileDateCreated` | NOW (ISO-dato) |
| `Header.SoftwareCompanyName` | `MatrixCore` |
| `Header.SoftwareID` | `matrixcore` |
| `Header.SoftwareVersion` | Pakkeversjon |
| `Header.Company` | `companyProfiles` der `isDefault = true` |
| `Header.SelectionCriteria.PeriodStart/End` | Periode-grenser |
| `MasterFiles.GeneralLedgerAccounts.Account` | `accounting_accounts` rader |
| `MasterFiles.Customers.Customer` | `customers` med `invoices` i perioden |
| `MasterFiles.TaxTable.TaxTableEntry.TaxCode/Description` | MVA-satsene fra `chart-of-accounts.ts` |
| `GeneralLedgerEntries.Journal.Transaction.Line.AccountID` | `accounting_entries.account` |
| `GeneralLedgerEntries.Journal.Transaction.Line.DebitAmount/CreditAmount` | `accounting_entries.debit/credit` (i NOK, 2 desimaler) |
| `SourceDocuments.SalesInvoices.Invoice.InvoiceNo` | `invoices.invoiceNumber` |
| `SourceDocuments.SalesInvoices.Invoice.DocumentTotals` | Sum eks/inkl. mva |
| `SourceDocuments.SalesInvoices.Invoice.Line.OrderReferences` | `orders.id`, `orderItems` |

### Validering

Den genererte XML-en valideres mot Skatteetatens XSD før den lagres.
Hvis valideringen feiler skrives ingen fil — eksport-kjøringen
markeres som `failed` i `accounting_exports` med XSD-feilmeldingen.

XSD-en lever i koden som en lett struktur-validator
(element-rekkefølge, obligatoriske felt, talltyper). Full XSD ligger i
`server/services/accounting/saft-schema.ts` og kan senere byttes ut
mot offisiell `xsd-validator` om vi får inn et lib uten avhengigheter
mot OS-bibloteker.

## Konnektor-arkitektur

### Interface

```ts
// server/services/accounting/connectors/types.ts
export interface AccountingConnector {
  readonly id: string;             // 'csv' | 'tripletex' | 'fiken' | ...
  readonly displayName: string;
  readonly description: string;
  readonly requiredConfigFields: ConnectorConfigField[];

  pushJournal(periodReport: PeriodCloseReport, ctx: PushContext): Promise<PushResult>;
  pushCustomers(customers: CustomerExport[], ctx: PushContext): Promise<PushResult>;
  fetchChartOfAccounts(ctx: PushContext): Promise<RemoteAccount[]>;
  testConnection(ctx: PushContext): Promise<TestResult>;
}
```

`PushContext` inneholder konfig-verdier (API-token, bruker-ID, m.m.)
hentet fra `accounting_connectors.config`.

### Konnektor-registry

Registry-en (`server/services/accounting/connectors/registry.ts`)
peker fra `id` til implementasjon. Når admin velger en konnektor
under `koblinger/regnskap` lagres `id` + `config` i
`accounting_connectors`. Push-jobben slår opp i registry-en.

### Inkluderte konnektorer

| ID | Status | Kommentar |
| --- | --- | --- |
| `csv` | Klar (default fallback) | Generisk CSV — fungerer i alle systemer |
| `sie4` | Klar | SIE 4-format som de fleste regnskapssystemer kan importere |
| `tripletex` | Stub (klar API-shape, mock-respons) | Faktisk API-kobling kommer når admin velger Tripletex og legger inn token |
| `fiken` | Stub | Samme som Tripletex |
| `poweroffice` | Stub | Samme |
| `visma` | Stub | Samme |
| `conta` | Stub | Samme |

Stubene returnerer et kontrollerbart `PushResult` slik at hele
flyten (lagring, audit-trail, retries) kan testes uten faktisk
ekstern kall. Når en kunde aktiverer en konnektor erstatter vi
`stub`-implementasjonen med ekte HTTP-klient — interface og UI
endres ikke.

### Push-flyt og audit-trail

1. Admin trigger push (manuelt eller auto etter periode-låsing).
2. `ReportService.periodClose(period)` produserer aggregert rapport.
3. Konnektor.pushJournal kalles med rapporten.
4. Resultat lagres i `accounting_exports`:
   - `connectorId`, `period`, `kind` (`journal` / `customers` / `saft`),
     `status` (`success` / `failed` / `partial`),
     `voucherCount`, `payloadHash` (sha256 av eksportert data),
     `externalRef` (referanse-ID returnert fra ekstern API),
     `errorMessage` om feil, `createdBy`, `createdAt`.

`payloadHash` brukes for å avgjøre om en gjentatt eksport faktisk
inneholder ny data — duplikat-eksporter avvises med samme hash.

## Hub-plassering

| URL | Komponent | Hva |
| --- | --- | --- |
| `/admin/matrixcore/regnskap-rapport` | `RegnskapsRapport` | Rapport-katalog, periode-velger, format-velger, generering |
| `/admin/koblinger/regnskap` | `RegnskapsKonnektor` | Konnektor-konfig, test, push-historikk |

Eksisterende sider bevares uendret:

- `/admin/nettbutikk/regnskap` — `Regnskap.tsx` — operative regnskaps-data (perioder, bank-import, journal).
- `/admin/nettbutikk/fakturaer` — `Fakturaer.tsx` — restkontroll-snutt på faktura-nivå.

## Sikkerhet og audit

- Alle endepunkter ligger bak `requireAdmin`.
- SAF-T-genereringen kan ta tid (store perioder) — kjøres som
  background job, status pollet via `GET /api/admin/accounting/exports/:id`.
- Ferdige XML-/PDF-/CSV-eksporter lagres i object storage under
  `${PRIVATE_OBJECT_DIR}/accounting/exports/<exportId>.{xml,pdf,csv}`.
- En periode kan ikke åpnes igjen etter at den er lukket — korreksjoner
  må føres som motpost i åpen periode (god regnskapsskikk).

## Hvordan legge til en ny konnektor

1. Implementer `AccountingConnector`-interface i ny fil under
   `server/services/accounting/connectors/`.
2. Registrer i `registry.ts` med `register(connector)`.
3. Konnektoren dukker automatisk opp som valg under
   `koblinger/regnskap`. UI-en bruker `requiredConfigFields` for å
   bygge formet for konfig-inntasting.
4. Lagre eventuelle hemmeligheter (API-tokens) i
   `accounting_connectors.config` (kryptert via plattformens
   `secret_value`-API). Push-jobber leser dem ved behov.

## Fremtidig arbeid (ikke i T7)

- Periodisk MVA-melding direkte til Skatteetaten via Altinn.
- A07/A08 lønnsrapportering.
- Faktisk API-kobling for hver av stub-connectorene når en
  kunde aktiverer dem.
