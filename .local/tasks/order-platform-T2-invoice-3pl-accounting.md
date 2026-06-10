# Ordre-arkitektur T2: Faktura + 3PL + Regnskap

## What & Why
Bygger selve faktura-kjernen, 3PL-integrasjonen og det lov-konforme regnskapslaget i én sammenhengende leveranse. Disse tre fasene henger så tett at å splitte dem ville gi en halv-fungerende mellomtilstand: faktura uten 3PL har ingen sendings-trigger, 3PL uten faktura-vedlegg kan ikke håndtere in-package-distribusjon, og faktura uten regnskap bryter Bokføringsloven straks første transaksjon kjøres.

Dekker fase 2, 3 og 4 i 13-fase-planen.

## Done looks like
- Admin kan se en faktura genereres med riktig sekvensielt fakturanummer, KID, MVA-spesifikasjon og tre-seksjons-PDF (firma, faktura, betaling+fritekst)
- Faktura kan sendes via e-post, legges i pakken (in_package), eller kun ligge tilgjengelig på kundeportalen — styrt av `deliveryMethod`-felt
- 3PL kan via API hente ordre klare for plukk, motta faktura-PDF som vedlegg, melde tilbake `shipped` med tracking-nummer, og fakturanummer-tildeling skjer atomisk ved pull (in_package) eller ved shipped-bekreftelse (e-post)
- Tracking-status pollet fra Postnord/Bring/Helthjem oppdaterer `shipments`-tabell og setter `deliveredAt` + `withdrawalDeadline`
- Hver faktura-hendelse skriver uendret rad til `invoice_ledger` for restkontroll
- Restkontroll-rapport viser åpne poster med aldersfordeling
- Periode-låsing produserer aggregert journalrapport (én sum per konto), CSV/SIE/SAF-T-eksport, og lagrer alle PDF-er immutabelt i objekt-lagring med retention-lock
- Bank-fil import (OCR/CAMT) finnes som rå opplastnings-flyt (matching i T6)

## Out of scope
- E-post-utsendinger med faktura som vedlegg (T3 — bruker hooks fra denne)
- Angrerettskjema-PDF og withdrawal-flow (T3)
- Checkout-fasade for kunder (T4)
- SMS-verifisering, identitets-graf, kreditt-regelmotor (T4)
- Tracking-firewall (T4)
- Bank-fil matching mot KID (T6)
- Inkasso-pipeline med påminnelser (T6)
- SAF-T-eksport-UI og regnskaps-konnektorer (T7 — backend-fundamentet legges her)
- PSP-konnektorer (T5/T8)

## Steps
1. **Dokumentasjon før bygging** — Skriv `docs/architecture/04-invoice-lifecycle.md`, `05-3pl-integration.md` og `06-accounting.md` med datamodell, status-livssyklus, sekvens-diagrammer og lov-referanser (Bokføringsloven §10/§13, Bokføringsforskriften §5-1, NS 4102-kontoplan).
2. **Faktura-datamodell** — Legg til `invoices`, `invoice_sequence` (atomisk år-basert), `invoice_ledger` (uendret transaksjonslogg), `invoice_archive` (hash + retention) i schema. Tilleggsfelt på `invoices`: `deliveryMethod`, `invoiceNumber`, `kid`, `vatBreakdown`, `freeTextNote`, `pdfHash`, `archivedAt`. Status-enum: draft/ready_to_ship/issued/overdue/reminder_sent/inkasso_notice/handed_off/paid/credited/voided.
3. **KID-generator + sekvensielt fakturanummer** — Implementer mod-10 KID basert på fakturanummer. Atomisk nummer-tildeling med advisory lock per kalender-år. Format `YYYY-NN-NNNNN`.
4. **Faktura-PDF-generator** — Tre-seksjons-mal (firma fra company_profile, faktura-detaljer, betaling+fritekst). Henter fritekst fra `invoices.freeTextNote` med fallback til `system_settings.defaultInvoiceNote`. Lagrer PDF til `/.private/invoices/{year}/{invoiceNumber}.pdf` med SHA-256-hash i `invoice_archive`.
5. **`InvoiceService.issueInvoice(orderId)`** — Hovedfunksjon som tildeler nummer, setter issuedAt+dueAt, genererer PDF, skriver til ledger, oppretter accounting_entries.
6. **Status-cron** — Daglig job som flagger `paid_at IS NULL AND due_at < now()` til status `overdue`.
7. **3PL-datamodell** — `shipments`-tabell med providerRef, trackingNumber, carrier, events (jsonb), shippedAt, deliveredAt. Partner-credentials i `system_settings.partners`.
8. **3PL-endepunkter** — `GET /api/3pl/orders/pending` (returnerer ordre + signed URL til faktura-/plukkliste-/angrerett-PDF, atomisk fakturanummer-tildeling for in_package), `POST /api/3pl/orders/:id/shipped` (setter shippedAt, oppretter shipment, trigger e-post via T3-hook, status-overgang), `POST /api/3pl/orders/:id/cancelled` (kreditnota), `POST /api/3pl/tracking/:trackingNumber` (status-events). Auth via API-nøkkel per partner. Idempotent.
9. **Tracking-poller** — Cron hver 6. time som kaller Postnord/Bring/Helthjem API per åpen sending. Skriver events til `shipments.events` og oppdaterer `deliveredAt` + setter `orders.withdrawalDeadline = deliveredAt + 14 dager`.
10. **Woo-shipment-mapping** — Når Woo-webhook setter ordre til completed/shipped, kall samme `markShipped`-tjeneste som 3PL-endepunktet bruker.
11. **Regnskaps-datamodell** — `accounting_entries`, `accounting_periods` (åpen/lukket-status), `bank_imports`, `unmatched_payments` (matching kommer i T6). NS 4102-kontoplan-konstanter (1500 Kundefordringer, 1920 Bank, 2700 Utgående mva, 3000 Salgsinntekt, 7830 Tap på fordringer).
12. **Bokførings-trigger ved faktura-hendelser** — Når invoice issued: skap entries Dr 1500 / Cr 3000 + 2700. Når payment received (kommer i T6): Dr 1920 / Cr 1500. Når kreditnota: revers. Når avskrivning: Dr 7830.
13. **Periode-låsing** — Endepunkt for å lukke regnskapsperiode: produserer aggregert journalrapport (én sum per konto + dimensjon), genererer CSV/SIE/SAF-T-fil, låser alle entries i perioden mot endring (`accounting_periods.status = 'closed'`).
14. **Immutabel arkivering** — Bruk eksisterende object_storage-integrasjon. Lagre faktura-PDF og bilag-PDF til `/.private/invoices/` og `/.private/accounting/`. Lagre hash + retention-deadline (10 år) i database.
15. **Bank-import opplasting** — Admin-side under nettbutikk-hub: last opp OCR-fil eller CAMT.054-XML. Parser leser innhold til `bank_imports` og `unmatched_payments`-rader. Faktisk matching mot KID kommer i T6.
16. **Admin-UI** — `nettbutikk/fakturaer`-side med liste, filtrering, søk. `nettbutikk/regnskap`-side med periode-oversikt, bank-import, restkontroll-snarvei. Faktura-detalj-drawer (eksisterer som FakturaDetaljDrawer.tsx — utvides).
17. **Dokumentasjon-oppdatering ved ferdig** — Oppdater alle tre arkitektur-dokumenter med faktisk endepunkt-signaturer, tabell-DDL, sekvens-diagrammer og eksempel-payloads. Spesielt viktig: 3PL-API-spec så en utvikler kan integrere ny lager-partner uten å lese kode. Oppdater datamodell-dok med ER-utvidelser.

## Architectural constraints
- **`engine`-flagget styrer**: woo-ordrer fakturerer via Woo (vi bare speiler), internal-ordrer fakturerer via dette systemet. Ingen UI-spørsmål — pure data-driven.
- **Faktura-klokken har to triggere**: `deliveryMethod='in_package'` setter issuedAt ved 3PL-pull, `deliveryMethod='email'` ved 3PL-shipped-callback. Begge går via samme `issueInvoice`-funksjon.
- **Sekvensielle fakturanummer uten hull**: hvis en utstedelse mislykkes etter nummer-tildeling, må vi opprette en void-faktura med samme nummer for å beholde sekvens (lov-krav).
- **Uendret ledger**: aldri UPDATE eller DELETE på `invoice_ledger` — bare INSERT av nye hendelser. Restkontroll = SUM over alle rader.
- **Object storage retention**: aldri slett faktura-PDF før 10 år har gått. Bruk retention-lock-funksjonalitet.
- **Hub-plassering**: faktura + regnskap + bank-import under `nettbutikk`. 3PL-konnektor-konfigurasjon under `koblinger`.

## Relevant files
- `shared/schema/orders.ts`
- `shared/schema/system.ts`
- `server/storage/orders.ts`
- `server/services/billing-adapter.ts`
- `server/routes/orders.ts`
- `server/woocommerce.ts`
- `client/src/pages/admin/_shell/Ordre.tsx`
- `client/src/pages/admin/_shell/FakturaAbo.tsx`
- `client/src/pages/admin/_shell/FakturaDetaljDrawer.tsx`
- `client/src/pages/admin/_shell/FakturaPdfMal.tsx`
- `client/src/pages/admin/_shell/fakturaHendelser.ts`
- `client/src/pages/admin/_shell/Refusjoner.tsx`
- `client/src/pages/admin/_routes.ts`
