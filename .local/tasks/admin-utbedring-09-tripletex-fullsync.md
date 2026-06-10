# Tripletex-fullsync og connector-bredde

## What & Why
Tripletex-koblingen pusher bilags-forslag, men admin må fortsatt logge inn i Tripletex for å feste bilags-vedlegg, sjekke betalinger, godkjenne perioder og bytte mellom kunder/produkter. Vi har også låst oss til Tripletex — Fiken/PowerOffice/Visma-kunder kan ikke bruke systemet uten ny utvikling. Denne bolken fullfører Tripletex-toveis-synken og generaliserer connector-mønsteret slik at andre regnskaps-systemer kan kobles på uten kode-endringer i kjernen.

## Done looks like
- Hver gang en faktura genereres, pushes PDF-en automatisk som vedlegg på riktig Tripletex-bilag
- Betalinger registrert i Tripletex synkes tilbake til våre fakturaer (status "betalt" oppdateres automatisk)
- Kunder opprettet i admin synkes til Tripletex; kunder opprettet i Tripletex synkes til oss
- Periode-godkjenning kan trigges fra admin når avstemming er ferdig
- En ny side under Koblinger → Regnskap lar admin velge connector (Tripletex/Fiken/PowerOffice/Visma) per front
- Connector-config (API-nøkler, kontoplan-mapping) er i admin, ikke i kode

## Out of scope
- Multi-firma-konsolidering på regnskapssiden (én firma per front)
- Skatt-rapportering utover OSS (gjøres fortsatt i regnskaps-system)
- Time-tracking-integrasjon (ikke relevant for D2C)

## Steps
1. **Bilags-vedlegg auto-push** — Når Tripletex-bilag opprettes, last opp tilhørende PDF (faktura/kvittering) som vedlegg via Tripletex Voucher Attachment API.
2. **Pull av betalinger** — Daglig pull av betalte fakturaer fra Tripletex, match mot våre `invoices`, oppdater status og lagre i `accounting_events`.
3. **Toveis kunde-synk** — Webhook eller polling som speiler kunde-opprettelse/oppdatering begge veier, med konflikt-håndtering (siste-vinner med audit).
4. **Periode-godkjenning** — Admin-knapp som ber Tripletex lukke en regnskaps-periode etter at vår avstemming er ferdig (fra finans-bolken).
5. **Connector-abstraksjon** — Definer en `AccountingConnector`-interface (chartOfAccounts, postVoucher, attachVoucherFile, fetchPayments, syncCustomer, closePeriod). Tripletex blir referanse-implementasjonen.
6. **Fiken/PowerOffice/Visma-implementasjoner** — Implementer interfaceet for de tre andre, med admin-konfigurasjons-UI for valg, API-nøkler og kontoplan-mapping per front.

## Relevant files
- `server/services/accounting/connectors/tripletex.ts`
- `server/services/accounting/saft.ts`
- `server/services/billing/invoice-service.ts`
- `server/services/billing/payment-matching.ts`
- `server/services/billing/pdf.ts`
- `shared/schema/accounting.ts`
- `shared/schema/billing.ts`
- `client/src/pages/admin/_routes.ts`
