# Finans-avstemming og tviste-innboks

## What & Why
Den største gjenværende grunnen til at admin må logge inn i Stripe-, Klarna- og Vipps-portalene er finansiell avstemming (settlements/payouts) og tviste-håndtering (disputes/chargebacks). Vi har per-ordre-data, men ikke daglig aggregert utbetaling fra hver leverandør, og ingen UI for å motta og svare på tvister. Denne bolken henter inn daglig utbetalingsdata, kobler den mot bank-importen vi allerede har, og bygger en samlet tviste-innboks som lar økonomi gjøre hele jobben fra admin.

## Done looks like
- Daglig avstemmings-vy i Nettbutikk → Regnskap viser per provider per dag: brutto, gebyr, netto, antall transaksjoner, og status "matchet/ikke matchet" mot bank-utdrag
- Drill-down fra hver utbetalingslinje viser hvilke ordrer/refusjoner den dekker
- Ny side Nettbutikk → Tvister viser åpne tvister fra alle tre providere med frist-nedtelling, dokument-opplasting og svar-knapp
- Varsler i Driftskø når en payout uteblir mer enn 24 timer etter forventet, eller når en tvist har frist innen 72 timer
- Ingen daglige innlogginger i Stripe Dashboard, Klarna Merchant Portal eller Vipps Portal er nødvendig for økonomi-rutiner

## Out of scope
- MVA-rapportering per land (dekkes i salgsmotor-utvidelser)
- Endring av betalingsleverandørenes konfigurasjon (gjøres fortsatt i deres portaler)
- Manuell utstedelse av kreditnotaer utenom refusjons-flyten (eksisterer allerede)

## Steps
1. **Datamodell for utbetalinger og tvister** — Tabeller for `provider_payouts` (felles felt: provider, payoutId, periode, brutto, gebyr, netto, valuta, status) og `payout_lines` (ordreId, beløp, gebyr) samt `provider_disputes` (provider, disputeId, ordreId, beløp, status, frist, evidence-vedlegg)
2. **Pull-jobber per provider** — Daglig henting av Stripe Balance Transactions, Klarna Settlements (CSV/API), Vipps Daglig Rapport. Idempotent på `(provider, payoutId)`. Logges i Driftskø.
3. **Dispute-pipeline** — Kombiner webhook-mottak (sann-tids varsel) med pull (sannhet) for hver provider. Lagre evidence-utkast lokalt før innsending.
4. **Avstemming-vy** — Ny seksjon under Nettbutikk → Regnskap: tabell med en linje per dag-per-provider, kolonner brutto/gebyr/netto/match-status, klikk åpner drill-down. Sammenlign mot bank-import.
5. **Tviste-innboks** — Ny side Nettbutikk → Tvister med filter på provider/status/frist, opplasting av dokumentasjon, svar-knapp som pusher til riktig provider-API.
6. **Driftsvarsler** — Utvid `driftsko-alerts` med to nye terskler: payout uteblitt og dispute-frist nær. Varsler går til allerede konfigurert SMS/epost.

## Relevant files
- `server/services/payments/stripe-adapter.ts`
- `server/services/payments/klarna-adapter.ts`
- `server/services/payments/vipps-adapter.ts`
- `server/services/payments/vipps-reconcile.ts`
- `server/services/payments/registry.ts`
- `server/services/billing/payment-matching.ts`
- `server/services/billing/invoice-service.ts`
- `server/services/notifications/driftsko-alerts.ts`
- `shared/schema/payments.ts`
- `shared/schema/billing.ts`
- `client/src/pages/admin/_routes.ts`
- `client/src/pages/admin/_shell/_shell.tsx`
