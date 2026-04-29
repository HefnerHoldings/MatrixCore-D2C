# Regnskaps-arkitektur

Task #223 (T2). Bygger lov-konformt regnskapslag som speiler hver
faktura-hendelse til doble bokførings-rader på NS 4102-kontoplan.

## Lov-grunnlag

- **Bokføringsloven §3** — pliktig regnskap.
- **Bokføringsloven §10** — fortløpende bokføring.
- **Bokføringsloven §13** — oppbevaringsplikt (10 år for primær-doks).
- **Bokføringsforskriften §5-9** — periode-låsing.
- **Skattedirektoratets SAF-T-format** — eksport-spec.

## Kontoplan (NS 4102 — relevante)

| Konto | Navn |
| ----- | ---- |
| 1500  | Kundefordringer |
| 1920  | Bankinnskudd |
| 2700  | Utgående merverdiavgift, høy sats (25%) |
| 2710  | Utgående merverdiavgift, lav sats (15% mat) |
| 2720  | Utgående merverdiavgift, redusert (12%) |
| 3000  | Salgsinntekt, avgiftspliktig høy sats |
| 3100  | Salgsinntekt, avgiftspliktig lav sats |
| 3200  | Salgsinntekt, avgiftsfri |
| 7830  | Tap på fordringer |
| 8060  | Valutagevinst/-tap |

Konstanter: `server/services/accounting/chart-of-accounts.ts` →
`NS4102_ACCOUNTS`.

## Datamodell

`shared/schema/accounting.ts`:

### `accounting_accounts`
Kontoplan-katalog. Seedes ved oppstart fra `NS4102_ACCOUNTS`.
Kolonner: `code` (PK-string), `name`, `kind` (asset/liability/income/
expense/equity), `vatRate`, `isActive`.

### `accounting_periods`
| Felt | Type |
| --- | --- |
| `id` | uuid |
| `year` | integer |
| `month` | integer |
| `status` | `open` / `closed` |
| `closedAt` | timestamp |
| `closedBy` | text (admin user id) |
| `journalReportPath` | text (object-storage) |
| `safTPath` | text |
| `csvPath` | text |
| `siePath` | text |
| `controlSum` | bigint (sum debet = sum kredit) |

Unik indeks på `(year, month)`.

### `accounting_entries`
| Felt | Type |
| --- | --- |
| `id` | uuid |
| `periodId` | uuid (FK) |
| `entryDate` | date |
| `voucherNumber` | text |
| `account` | text (FK accounting_accounts.code) |
| `debit` | bigint (øre) |
| `credit` | bigint (øre) |
| `currency` | text default NOK |
| `description` | text |
| `dimensionFront` | uuid (frontId for analyse) |
| `invoiceId` | uuid (link tilbake) |
| `paymentEventId` | uuid |
| `createdAt` | timestamp |

Indekser: `periodId`, `account`, `invoiceId`, `entryDate`.

**Uendret når perioden er lukket** — sjekkes i service-laget før insert.

### `bank_imports`
| Felt | Type |
| --- | --- |
| `id` | uuid |
| `filename` | text |
| `format` | `ocr` / `camt054` / `bbs_giro` |
| `uploadedBy` | text |
| `uploadedAt` | timestamp |
| `rawPath` | text (object-storage) |
| `parsedAt` | timestamp |
| `lineCount` | integer |
| `unmatchedCount` | integer |

### `unmatched_payments`
Linjer fra `bank_imports` som ennå ikke er matchet til invoice (matching
i T6).

| Felt | Type |
| --- | --- |
| `id` | uuid |
| `bankImportId` | uuid |
| `valueDate` | date |
| `amount` | bigint (øre) |
| `kid` | text |
| `payerName` | text |
| `payerAccount` | text |
| `reference` | text |
| `raw` | jsonb |
| `matchedInvoiceId` | uuid (null til T6) |
| `matchedAt` | timestamp |

## Bokførings-trigger

`server/services/accounting/entries.ts`:

| Hendelse | Bokføring |
| -------- | --------- |
| `invoice.issued` (totalsum X med MVA Y) | Dr 1500 X / Cr 3000 (X-Y) + Cr 2700 Y |
| `payment.received` (T6) | Dr 1920 / Cr 1500 |
| `invoice.credited` | revers av issued |
| `invoice.writeoff` | Dr 7830 / Cr 1500 |

Hver bokføring resulterer i 2+ `accounting_entries`-rader med samme
`voucherNumber` (`V-{year}-{seq}`). Sum debet = sum kredit per voucher
sjekkes før commit.

## Periode-låsing

`POST /api/admin/accounting/periods/:year/:month/close`:

1. Sjekker alle `invoices` i perioden er `issued` eller `paid` (ingen
   draft).
2. Genererer aggregert journalrapport (en sum per `account` +
   `dimensionFront`) → CSV under `/.private/accounting/{year}-{month}/journal.csv`.
3. Genererer SIE 4-fil → `journal.sie`.
4. Genererer SAF-T (XML) → `journal.saft.xml`.
5. Setter `accounting_periods.status='closed'`, `closedAt`, `closedBy`,
   skriver kontroll-sum.
6. Etter lukking: alle nye entries i samme periode REJECTES (kaster
   `PeriodLockedError`).

## Immutabel arkivering

Bruker eksisterende `javascript_object_storage`-integrasjon.

| Type | Path | Retention |
| ---- | ---- | --------- |
| Faktura-PDF | `/.private/invoices/{year}/{nummer}.pdf` | 10 år |
| Periode-rapporter | `/.private/accounting/{year}-{month}/*` | 10 år |
| Bank-import rå-fil | `/.private/accounting/bank/{importId}.{ext}` | 10 år |

Hash (sha256) lagres i `invoice_archive` / `accounting_periods`. Lese-
endepunkt verifiserer hash før den serverer PDF-en (deteksjon hvis noen
manipulerer object-storage).

## Bank-import opplasting

`POST /api/admin/accounting/bank-imports` med multipart-fil. Format
detekteres på MIME + innhold:

- **OCR-fil** (BBS-giro flate-fil) — `text/plain`, parses linje-for-linje.
- **CAMT.054** — XML, parses med xml2js.

Hver linje → `unmatched_payments`-rad. Faktisk matching mot KID kommer
i T6.

## Endepunkter (faktisk implementert)

Definert i `server/routes/accounting-admin.ts`, alle krever `requireAdmin`:

| Method | URL | Body / Query | Returns |
| ------ | --- | --- | --- |
| POST   | `/api/admin/accounting/seed`                       | — | `{ accounts: [...] }` (idempotent NS4102-seed) |
| GET    | `/api/admin/accounting/accounts`                   | — | `{ accounts: [...] }` |
| GET    | `/api/admin/accounting/periods`                    | — | `{ periods: [...] }` |
| POST   | `/api/admin/accounting/periods/ensure`             | `{ year, month }` | `{ period }` |
| GET    | `/api/admin/accounting/periods/:id/journal`        | — | `{ rows: [{ account, dimensionFront, totalDebit, totalCredit }] }` |
| GET    | `/api/admin/accounting/periods/:id/entries`        | `?account=&from=&to=` | `{ entries: [...] }` |
| POST   | `/api/admin/accounting/periods/:id/close`          | — | `{ ok, controlSum, csvPath, siePath, safTPath }` |
| POST   | `/api/admin/accounting/bank-import`                | multipart `file` | `{ id, format, lineCount }` |
| GET    | `/api/admin/accounting/bank-imports`               | — | `{ imports: [...] }` |
| GET    | `/api/admin/accounting/unmatched`                  | `?bankImportId=` | `{ rows: [...] }` |

## Verifisert flyt (smoke-test 2026-04-29)

1. `POST /api/admin/accounting/seed` → kontoplan seedet med 9 NS4102-rader (1500, 1920, 2700, 2710, 2720, 3000, 3100, 3200, 7830).
2. `POST /api/admin/accounting/periods/ensure { year:2026, month:4 }` → ny åpen periode.
3. `GET /api/admin/accounting/periods` → returnerer perioden.
4. `GET /api/admin/accounting/bank-imports` → tom liste (klar for opplasting).
