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

## Bank-import-matching (T6)

Etter at en bank-fil er parset til `unmatched_payments` (T2-flyt), kjøres
auto-matchings-algoritmen `server/services/billing/payment-matching.ts`:

```
for each unmatched_payment WHERE matched_invoice_id IS NULL:
  if !payment.kid: continue (krever manuell tilordning)
  if !validateKid(payment.kid): continue
  invoice = SELECT FROM invoices i
            JOIN invoice_extra ix ON ix.invoice_id = i.id
            WHERE ix.kid = payment.kid
              AND i.status IN ('issued', 'overdue', 'reminder_sent')
  if !invoice: continue
  outstanding = SUM(invoice_ledger.amount) WHERE invoice_id = invoice.id
  if abs(payment.amount - outstanding) <= 100:  # ±1 NOK toleranse
     - INSERT payment_matches (paymentId, invoiceId, matchKind='auto')
     - INSERT invoice_ledger (eventType='payment', amount=-payment.amount)
     - UPDATE invoices SET status='paid', paid_at=payment.value_date
     - postInvoicePaid()  → Dr 1920 / Cr 1500 (T2-hooks)
     - UPDATE unmatched_payments SET matched_invoice_id, matched_at
  else:
     - flagge for manuell vurdering (delvis betaling)
```

Toleransen ±1 NOK dekker øre-runding fra forskjellige PSPer. Større avvik
havner i manuell-tilordnings-flyten — admin avgjør om det er delvis
betaling, gebyr-trukket, eller feil.

Hver match logges i `payment_matches` (audit-tabell) i tillegg til
`invoice_ledger`, så vi har bevisbyrden ved revisjon.

### Manuell tilordning

UI: `/admin/nettbutikk/regnskap-import` viser ikke-matchede innbetalinger
sortert nyest først, med søk på beløp/dato/payerName. Admin velger en
innbetaling og endepunktet `POST /api/admin/collections/match` tar
`{ paymentId, invoiceId }` og kjører samme bokførings-flyt som auto-match,
men med `matchKind='manual'` og `matchedBy=<admin-username>`.

## Inkasso-pipeline (T6)

Daglig kl 09:00 (norsk tid) kjører `invoice-collections-tick`. For hver
faktura som er `issued`, `overdue` eller `reminder_sent` med åpen
restanse:

| Dager etter forfall | Handling | Lov-grunnlag |
| ------------------- | -------- | ------------ |
| ≥ 1 | Vennlig påminnelse (uten gebyr) | God forretningsskikk |
| ≥ 14 | Inkassovarsel m/14-dagers betalings­frist | Inkassoloven §9 |
| ≥ 28 | Handoff til inkasso-partner (Riverty) | Inkassoforskriften |

Hver utsending opprettes som `invoice_reminders`-rad så vi aldri sender
samme reminder to ganger. Ledger-rad i `invoice_ledger` med
`eventType='reminder'` eller `eventType='inkasso'` skrives parallellt.

Påminnelses-malene ligger i T3-template-systemet:

- `invoice_reminder_1` — vennlig påminnelse
- `invoice_reminder_inkasso_notice` — lov-konformt inkassovarsel
- `invoice_reminder_handoff` — handoff-bekreftelse

Vedlegg: oppdatert faktura-PDF (med ev. påminnelses-gebyr på rad
i fakturaen). PDF-en arkiveres i `invoice_archive` med samme nummer +
suffix `-r1`/`-r2`/`-r3`.

### Riverty-handoff

`POST /api/admin/collections/handoff` markerer alle modne fakturaer
(28+ dager forfalt, ikke allerede handed off) og produserer CSV med
disse kolonnene Riverty krever (versjon 2025-09):

| Kolonne | Eksempel |
| ------- | -------- |
| `kunde_navn` | Anna Bergersen |
| `kunde_epost` | anna@... |
| `kunde_telefon` | +4798765432 |
| `kunde_adresse` | Storgata 1, 0155 Oslo |
| `faktura_nummer` | 2026-01-00042 |
| `kid` | 202601000423 |
| `belop_ore` | 49900 |
| `forfall_dato` | 2026-04-15 |
| `valuta` | NOK |
| `referanse` | order-uuid |

Filen skrives til `/.private/collections/riverty/{YYYY-MM-DD}-{batchId}.csv`.
`invoice_reminders.kind = 'handoff'` og
`invoice_extra.inkassoNoticeAt = NOW()` settes.

Senere kan API-modus aktiveres ved å implementere
`CollectionsPartner`-interface i `server/services/billing/riverty-export.ts`
— returnerer da `{ batchId, externalRef }` istedenfor å skrive lokal CSV.

### Inkasso-partner-abstraksjon

```ts
export interface CollectionsPartner {
  id: string;            // 'riverty' | 'lindorff' | ...
  exportBatch(invoices: InvoiceForHandoff[]): Promise<{
    batchId: string;
    externalRef?: string;
    csvPath?: string;
  }>;
}
```

Ny partner = ny modul som eksporterer en `CollectionsPartner`-instans.
Cron'en velger partner basert på `system_settings.collections_default`.

## Tripletex-konnektor (Task #2376)

Tripletex er den første eksterne regnskaps-konnektoren med ekte API-kall.
Implementasjonen ligger i `server/services/accounting/connectors/tripletex.ts`
og bruker `tripletex-client.ts` for auth + retry.

### Auth (session-token)

Tripletex bruker en to-token-modell + en kort-levd session-token:

1. Admin lagrer `consumerToken` (utstedt av Tripletex til API-konsumenten)
   og `employeeToken` (personlig nøkkel for brukeren som skal eie postene)
   på konnektor-raden i admin-UI. Tokens lever i SecretStore via
   `resolveAccountingConnectorConfig`. Som siste utvei leses
   `TRIPLETEX_CONSUMER_TOKEN` / `TRIPLETEX_EMPLOYEE_TOKEN` fra env.
2. `getSessionToken()` slår `PUT /v2/token/session/:create?consumerToken=…&employeeToken=…&expirationDate=…`
   og cacher resultatet pr. `(consumerToken, employeeToken, apiBase)` til
   `expirationDate - 60 s`. Refresh skjer ved 401 eller når cachen utløper.
3. Alle øvrige kall sender `Authorization: Basic base64("0:<sessionToken>")`.

### Retry / feilhåndtering

`tripletexFetch()` håndterer:

- **5xx** og **429** retries med eksponentiell backoff (200 ms → 600 ms → 1.8 s,
  maks 3 forsøk). Honorer `Retry-After`-header når den finnes.
- **401** trigger ett refresh-forsøk og deretter retry uten å telles som
  vanlig forsøk.
- **4xx** (utenom 401/429) er permanent feil og kastes som `TripletexApiError`.
  Konnektor-laget logger feilen i `automation_runs` med `kind='tripletex_<op>'`
  og `status='failed'`.

### Idempotens

To-lags vern: lokal tabell + Tripletex-side oppslag.

Lokal tabell `accounting_sync_log` (`shared/schema/accounting.ts`,
migrasjon `migrations/0044_accounting_sync_log.sql`):

| kolonne | bruk |
|---|---|
| `connector_row_id` | FK mot `accounting_connectors.id` |
| `kind` | `voucher` \| `customer` \| `attachment` \| `period_close` \| `payments_pull` |
| `ref` | lokal nøkkel (`${period}#${voucherNumber}`, `customerId`, `invoiceId`, `period`) |
| `external_id` | ID returnert av Tripletex |
| `synced_at`, `status`, `error_message`, `payload` | audit |

`UNIQUE(connector_row_id, kind, ref)` gjør at andre kall til samme push
finner eksisterende rad og hopper over Tripletex-kallet. `pushJournal`
splitter `PeriodCloseReport.vouchers` i ett bilag per `voucherNumber` og
sjekker hver `ref` før den POSTer.

**Tripletex-side recovery** (krasjer mellom POST og lokal `recordSync`):

- `pushJournal` sender lokal ref i feltet `externalVoucherNumber`. Før POST
  spør den `GET /ledger/voucher?dateFrom&dateTo&fields=id,externalVoucherNumber`;
  treff betyr at forrige push lyktes, vi gjenbruker `id` og logger lokalt.
- `syncCustomer` slår opp på `organizationNumber` (eller `email`) før POST.
- `attachVoucherFile` slår opp `/ledger/voucher/{id}?fields=id,attachment`;
  finnes vedlegg allerede, regnes operasjonen som fullført.

Alle Tripletex-side oppslag bruker `maxAttempts: 1` og degraderer stille
til "fall gjennom til POST" hvis selve oppslaget feiler — slik at midlertidige
nettverksfeil ikke blokkerer hovedflyten.

For kunde-mapping speiles `external_id` også til `connector_customer_links`
(brukt av toveis-pull i Task #455).

### Endepunkter brukt

| Operasjon | HTTP | Path |
|---|---|---|
| `pushJournal` | POST | `/ledger/voucher?sendToLedger=true` |
| `attachVoucherFile` | POST (multipart) | `/ledger/voucher/{id}/attachment` |
| `fetchPayments` | GET | `/bank/statement/transaction?dateFrom=…&dateTo=…` |
| `syncCustomer` | POST/PUT | `/customer` / `/customer/{id}` |
| `fetchCustomers` | GET | `/customer?changedSince=…` |
| `closePeriod` | PUT | `/ledger/accountingPeriod/{id}` (med `lockDate`) |
| `fetchChartOfAccounts` | GET | `/ledger/account` |
| `testConnection` | GET | `/token/session/>whoAmI` |

### Stub-fallback

Hvis verken row-config eller env-variabler gir både `consumerToken` og
`employeeToken`, faller alle metoder tilbake til en logging-stub som
returnerer `ok=true` med syntetiske `tripletex-stub:*`-referanser. Det
gjør det trygt å ha Tripletex installert i dev/test-miljø uten ekte
hemmeligheter.

### Admin-status

`GET /api/admin/accounting/connectors/:id/sync-summary` returnerer
"Tilkoblet"-status (basert på `last_test_ok`) + siste vellykkede synk
pr. `kind`. NerveShell-siden `RegnskapsKonnektor.tsx` viser dette under
hver Tripletex-konnektor-card.

## Verifisert flyt (smoke-test 2026-04-29)

1. `POST /api/admin/accounting/seed` → kontoplan seedet med 9 NS4102-rader (1500, 1920, 2700, 2710, 2720, 3000, 3100, 3200, 7830).
2. `POST /api/admin/accounting/periods/ensure { year:2026, month:4 }` → ny åpen periode.
3. `GET /api/admin/accounting/periods` → returnerer perioden.
4. `GET /api/admin/accounting/bank-imports` → tom liste (klar for opplasting).
5. T6: `POST /api/admin/accounting/bank-import` (multipart) → upload + parse, deretter auto-matching cron (`runMatchingForImport`) → `payment_matches` opprettet, `invoices.paidAt` satt, ledger + accounting_entries skrevet.
6. T6: `POST /api/admin/collections/match { paymentId, invoiceId }` → manuell match med `matchKind='manual'`, `matchedBy=<admin>`.
7. T6: `POST /api/admin/collections/handoff` → CSV i `/.private/collections/riverty/`, `invoice_reminders.kind='handoff'` for alle modne.
8. T6: `invoice-collections-tick` (daglig 09:00) → reminder-rad + e-post-utsending for hver overdue.
