# Faktura-livssyklus

Task #223 (T2). Implementerer faktura-kjernen som driver alle ordre med
`engine='internal'`. Woo-ordre (`engine='woo'`) faktureres fortsatt via Woo
og speiles bare i `invoices`-tabellen som referanse.

## Lov-grunnlag

- **Bokføringsloven §10** — fakturanummer skal være entydig og uten hull.
- **Bokføringsforskriften §5-1-3** — krav til faktura-innhold (firma,
  org.nr, MVA-nummer dersom MVA-pliktig, nummer, dato, kunde, MVA-spes).
- **Bokføringsloven §13** — oppbevaringsplikt 5 år (regnskaps-dokumenter)
  og 10 år for primærdokumentasjon (vi velger 10 år).
- **Bokføringsforskriften §5-2-7** — KID skal være konsistent og
  reproduserbart fra fakturanummer.

## Datamodell

Definert i `shared/schema/billing.ts`. Eksisterende `invoices`-tabell fra
T1 utvides — nye kolonner: `deliveryMethod`, `kid`, `vatBreakdown` (jsonb),
`freeTextNote`, `pdfHash`, `archivedAt`, `voidedAt`, `voidReason`,
`creditNoteOf`.

Status-enum:

```
draft → ready_to_ship → issued → (overdue)
                              → reminder_sent → inkasso_notice → handed_off
                              → paid
                              → credited (kreditnota)
                              → voided (sekvens-bevarende void)
```

### `invoice_sequence`
Atomisk per kalender-år. Postgres advisory lock per `year` ved tildeling.
Kolonner: `year`, `nextNumber`. Format på endelig nummer:
`YYYY-NN-NNNNN` (år, valgt prefix `01` for nettbutikk-faktura, 5-sifret
løpenummer fra `nextNumber`).

### `invoice_ledger`
Uendret hendelses-logg. INSERT-only — aldri UPDATE eller DELETE. Hver rad
har `invoiceId`, `eventType` (issued/payment/credit/writeoff/void),
`amount` (positivt for fordring, negativt for innbetaling/kredit),
`reference`, `occurredAt`. Restkontroll = `SUM(amount)` per `invoiceId`.

### `invoice_archive`
Per fakturanummer: `pdfHash` (sha256), `pdfPath` (objekt-storage),
`retentionUntil` (issuedAt + 10 år), `archivedAt`. Brukes i revisjon.

## KID-generator

Mod-10 (Luhn-variant for KID). Implementasjon i
`server/services/billing/kid.ts`. Input: fakturanummer-tall (uten år/prefix).
Output: 7-12 sifre med kontroll-siffer på slutten. Stabil — samme nummer gir
alltid samme KID.

## Sekvensielt fakturanummer

`server/services/billing/sequence.ts` — `assignNextInvoiceNumber(year, txn)`:

1. Tar Postgres advisory lock på `hashtext('invoice_seq:' || year)`.
2. Leser `invoice_sequence.nextNumber` for året, oppretter raden om mangler.
3. Inkrementerer.
4. Returnerer `${year}-01-${pad5(number)}`.
5. Lock holdes til transaksjonen committer.

**Hull-bevaring**: hvis PDF-generering eller arkiv-skriving feiler etter
nummer-tildeling, skriver vi en `voided`-faktura med samme nummer og
`voidReason='pdf_generation_failed'` for å tilfredsstille Bokføringsloven
§10.

## To trigger-veier for `issueInvoice`

Begge går gjennom samme `InvoiceService.issueInvoice(orderId)`:

| `deliveryMethod` | Trigger                                            |
| ---------------- | -------------------------------------------------- |
| `in_package`     | Ved `GET /api/3pl/orders/pending` — så 3PL kan legge PDF i pakken |
| `email`          | Ved `POST /api/3pl/orders/:id/shipped`             |
| `portal_only`    | Eksplisitt admin-trigger (kunde henter på min-side)|

## `InvoiceService.issueInvoice(orderId)`

Pseudo-flyt (transaksjonell):

1. Last `Order` + `Customer` + `Front` + `CompanyProfile`.
2. `assignNextInvoiceNumber()` (atomisk).
3. Beregn KID fra nummer.
4. Oppdater `invoices`-rad: status='issued', `invoiceNumber`, `kid`,
   `issuedAt=NOW()`, `dueAt=NOW()+14d`, `amount`, `vatAmount`,
   `vatBreakdown`.
5. Generer PDF (`pdf.ts`) — try/catch: ved feil → void-faktura,
   transaksjon committes fortsatt.
6. SHA-256 av PDF, last opp til `/.private/invoices/{year}/{nummer}.pdf`,
   skriv `invoice_archive`-rad.
7. Skriv `invoice_ledger` rad: `eventType='issued'`,
   `amount=totalIncVat`.
8. Trigger regnskaps-bokføring (`accountingService.postInvoiceIssued`).
9. Returnerer `Invoice` med arkivert PDF-URL (signert).

## Sekvens-diagram (in_package)

```
3PL ─GET /api/3pl/orders/pending─▶ ThreePlRoutes
                                      │
                                      ▼ for each order with deliveryMethod=in_package:
                                   InvoiceService.issueInvoice(orderId)
                                      │
                                      ▼
                                   sequence.assignNext(year)
                                      │
                                      ▼
                                   pdf.generate() → archive.store() → ledger.write()
                                      │
                                      ▼
                                   accounting.postIssued()
                                      │
3PL ◀────── { orders, signedInvoiceUrl, plukkliste, angrerett } ──────
```

## Sekvens-diagram (email)

```
3PL ─POST /api/3pl/orders/:id/shipped {trackingNumber}─▶ ThreePlRoutes
                                      │
                                      ▼
                                   shipmentService.markShipped()
                                      │
                                      ▼  (if engine=internal AND deliveryMethod=email AND not yet issued)
                                   InvoiceService.issueInvoice(orderId)
                                      │
                                      ▼ (T3 hook — email-outbox queue)
                                   emailOutbox.enqueue("invoice.issued")
```

## Status-cron

Daglig: `WHERE status='issued' AND paid_at IS NULL AND due_at < NOW()`
→ status `overdue` + ledger-event. Påminnelse/inkasso-trigger ligger i T6.

## Endepunkt-katalog (faktiske signaturer)

Definert i `server/routes/billing-admin.ts`:

| Method | URL | Body / Query | Returns |
| ------ | --- | --- | --- |
| GET    | `/api/admin/billing/invoices`              | `?status=&q=&limit=` | `{ invoices: [{ invoice, extra }] }` |
| GET    | `/api/admin/billing/invoices/:id`          | — | `{ invoice, extra, ledger[], archive, pdfDownloadUrl }` |
| POST   | `/api/admin/billing/invoices/issue`        | `{ orderId, freeTextNote? }` | `{ invoice, invoiceNumber, kid, pdfPath, voided }` |
| POST   | `/api/admin/billing/invoices/:id/pay`      | `{ amount?, reference? }` | `{ ok }` |
| POST   | `/api/admin/billing/invoices/:id/credit`   | `{ reason? }` | `{ ok, creditNoteInvoiceId? }` |
| POST   | `/api/admin/billing/invoices/:id/writeoff` | `{ reason? }` | `{ ok }` |
| POST   | `/api/admin/billing/overdue/flag`          | — | `{ flagged }` |
| GET    | `/api/admin/billing/restkontroll`          | — | `{ rows: [{ invoiceId, invoiceNumber, outstanding, ageDays, bucket, dueAt }] }` |

Alle krever `requireAdmin`-middleware. PDF-nedlasting skjer via signert
URL i `pdfDownloadUrl`-feltet på detaljen (TTL 900 sek, generert mot
sidecar `/object-storage/signed-object-url`).

## Verifisert produksjonsflyt (smoke-test 2026-04-29)

```
POST /api/admin/billing/invoices/issue { orderId: "ord-test-1" }
  → invoice 2026-01-00001, kid 202601000013, status=cancelled, ledger[void]
  (PDF-arkivering feilet i dev-sidecaren — sekvens-bevarende void
   utløst automatisk; nummer 2026-01-00001 forbrukt iht. Bokføringsloven §10.)
```
