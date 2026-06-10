# B2B utvidelse (Kategori D)

## What & Why
B2B MVP-1 (#2441) leverte RFQ-flyt, multi-currency og checkout-gates. Pris-resolver (#2375) og kreditt-sjekk (#2377) er på plass. Det som gjenstår: D2 bedriftskontoer med flere innkjøpere og kjøps-godkjennings-hierarki, D6 kontrakts-pris med volum-trapper og auto-tracking, RFQ→tilbud-PDF-utsending med branding, og forfalls-pipeline (purring + inkasso-eksport).

## Done looks like
- Bedrifts-konto har flere innkjøpere med roller (innkjøper/godkjenner/admin), kjøps-grenser per innkjøper, og automatisk eskalering til godkjenner over grense.
- Godkjennings-flyt: innkjøper sender ordre → godkjenner får e-post + admin-varsel → godkjenner trykker "godkjenn" → ordre prosesseres.
- Kontrakts-pris: admin definerer volum-trapper (0–100 stk = 50 kr, 101–500 = 45 kr, 500+ = 40 kr), kunde-spesifikk eller segment-basert.
- Auto-tracking sammenligner faktisk volum siste 12 mnd mot kontrakts-trinn, justerer pris automatisk ved trinn-skifte.
- RFQ→tilbuds-PDF: ett klikk genererer branded PDF (per-tenant logo + farger), e-postes via Resend, kunde signerer digitalt.
- Forfalls-pipeline: purring 1 (7 dgr), purring 2 (14 dgr), purring 3 (21 dgr) automatisk via e-post + SMS, eksport til Lindorff/Visma ved 30 dgr.

## Out of scope
- B2B-storefront-redesign (eksisterende storefront med B2B-login #2453 består).
- Multi-currency-payout (egen leveranse under M).

## Steps
1. **Datamodell utvidelse** — `b2b_accounts.users` (med roller + grenser), `b2b_purchase_approvals`, `b2b_contracts` (volum-trapper), `b2b_dunning_actions` i `shared/schema/b2b.ts`.
2. **Bedrifts-konto-UI på storefront** — Innkjøper ser sin grense, ser pending approval-status, godkjenner ser kø.
3. **Godkjennings-flyt** — Server-logikk: ordre over grense → state `awaiting_approval`, e-post + push til godkjenner, audit-logg per beslutning.
4. **Kontrakts-pris-resolver** — Plugger inn i unified pris-resolver (#2375): hvis B2B-kunde har kontrakt, bruk volum-trinn-pris.
5. **Volum-tracking-job** — Daglig scheduler som beregner siste-12-mnd-volum per kontrakt-kunde-produkt, justerer trinn-bruk fremover.
6. **RFQ→tilbuds-PDF** — Puppeteer-rendering av HTML-mal med tenant-branding, lagres i private object-storage, e-postes med signed link.
7. **Forfalls-pipeline** — Scheduler-job kjører daglig, finner forfalt-faktura per dag-grense, sender purring (e-post + SMS), eskalerer til Lindorff/Visma-eksport ved 30 dgr.
8. **Admin B2B-side** — Dashboard for bedrifts-kontoer, kontrakts-editor, godkjennings-kø, forfalls-pipeline-status.

## Relevant files
- `server/services/b2b/`
- `server/services/profit-engine/`
- `server/services/scheduler/`
- `server/services/email/`
- `shared/schema/b2b.ts`
- `client/src/pages/admin/_shell/`
- `artifacts/storefront-template/`
