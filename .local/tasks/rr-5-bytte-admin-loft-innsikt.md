# RR-5 Bytte-flow, admin-løft, inspector-PWA og innsikt

## What & Why
Lukke det siste gapet i retur-systemet: la kunden bytte vare i stedet for å bare få refund (mersalg-mulighet), gi admin et skikkelig arbeidsverktøy med faner per type og massehandlinger, gi 3PL/lager en mobil-vennlig inspeksjons-PWA, og gi ledelsen innsikt (returrate per SKU, fraud-flagg i Kunde360, AI-assist). Avhenger av RR-1, RR-2, RR-3 og RR-4 — bygges først når hele kjernen står.

## Done looks like
- **Bytte (type "bytt"):** Når kunden velger Bytt i RR-1-skjemaet og oppgir ny variant/størrelse, lager systemet en placeholder ny ordre koblet til retur-requesten. Ved `received_inspecting → as_new` krediteres returen, ny ordre debiteres samtidig — netto 0 ved like priser, prisdifferanse oppgjøres mot kunden.
- **Admin-faner:** `Returbehandling.tsx` deles i fire faner: "Angrerett (auto-flow)", "Reklamasjoner (manuell)", "Bytt", "Inspeksjons-kø". Filter for dato, type, status, beløp, fraud-flagg, abo/engangs.
- **Massehandlinger:** Bulk-godkjenn (med bekreftelses-modal som viser totalbeløp og kundeantall), bulk-avvis med felles begrunnelse, eksport til CSV.
- **Audit-tidslinje** i drawer: alle events (decision, status-overgang, e-post sendt, refund, cancel) med tidsstempel og aktør.
- **Inspector-PWA:** Minimal manifest + service worker over inspector-skjermen fra RR-3. Liste-skjerm, kamera-opplasting, offline-kø for når 3PL-medarbeider er i kjelleren uten dekning.
- **Returrate-rapport:** Ny seksjon under `/admin/innsikt` som viser % retur per SKU/produkt/kategori/kanal/kohort. Drill-down på grunn-kode (heatmap produkt × grunn).
- **Fraud-rapport:** Liste over kunder med høyest retur-rate siste 90 dg. Flagg i Kunde360-drawer ("3 returer siste 90 dg") med direkte lenke til retur-historikk.
- **AI-assist (Orb):** I drawer kan saksbehandler trykke "Foreslå svar" — Orb genererer utkast basert på request_type, grunn, foto-vurdering og kundehistorikk. Bruker eksisterende ai-prompts-store-mønster.
- **NPS-trigger:** Når retur lukkes (refunded eller rejected), trigge survey via eksisterende survey-flow med kontekst.
- **Kobling retur ↔ support-thread:** Threadene som ble auto-opprettet i RR-2 vises i drawer under egen fane, og svar på tråden synker til kunden via samme kanal som ordinær support.

## Out of scope
- Direkte 3PL-API-integrasjon for inspeksjon (manuell PWA er nok i denne runden).
- Maskinlærings-modell for fraud-scoring (heuristikker i RR-1 + denne tasken er nok foreløpig).
- Custom rabattregler ved bytte (prisdifferanse er rå sum).

## Steps
1. **Bytte-datamodell** — `withdrawal_requests` får `exchangeOrderId` (FK, nullable) + `exchangeRequestedVariantId`. Egen funksjon `createExchangeOrder(request, variant)` som kalles ved `as_new`-inspeksjon. Bruk eksisterende sales-engine.
2. **Bytte-UI (storefront)** — Utvid type-velgeren i RR-1-skjemaet med variant-velger når Bytt valgt. Vis prisdifferanse live.
3. **Admin-faner + filter** — Refaktor `Returbehandling.tsx` til faner; vurder om noen seksjoner bør splittes ut til egne komponentfiler for å unngå monolitt.
4. **Massehandlinger** — Bulk-endepunkt på server med dry-run-respons (totalbeløp + antall) før commit. Bekreftelses-modal i UI med samme tall.
5. **Audit-tidslinje** — Lett komponent som leser fra eksisterende audit + `subscription_events`/`order_events` filtrert på return-id.
6. **Inspector-PWA** — Web-manifest, service worker, IndexedDB-kø for opplastinger som mislykkes offline. Ny rute under admin-shell men responsive for mobil.
7. **Returrate-rapport** — Aggregat-spørringer på `withdrawal_requests` × `order_items`, presentert som tabell + heatmap. Cache via SharedCache.
8. **Fraud-flagg i Kunde360** — Les fra `return_fraud_signals` (RR-1) i kunde-drawer, vis badge + lenke. Lite filter på kunde-listen for "høy retur-rate".
9. **AI-assist** — Ny prompt-template i `ai-prompts-store.ts` ("retur-svar-utkast") + endepunkt som henter kontekst og kaller eksisterende AI-klient med fallback.
10. **NPS + support-thread-kobling** — Hook i refund-success / reject-handler som trigger survey. Drawer-fane som lister tilknyttede support-threads.
11. **Tester** — Bytte-orden-opprettelse + krediterings-balanse, bulk-godkjenn dry-run vs. commit, PWA offline-kø, returrate-aggregat-spørring, fraud-flagg-badge.

## Relevant files
- `client/src/pages/admin/_shell/Returbehandling.tsx`
- `server/routes/withdrawals-admin.ts`
- `server/routes/admin-refunds.ts`
- `shared/schema/billing.ts`
- `shared/schema/sales-engine.ts`
- `server/services/ai-prompts-store.ts`
- `server/routes/admin-support-threads.ts`
- `client/src/pages/admin/_shell` (Kunde360Drawer)
- `artifacts/storefront-royal-tan/src/pages/AngrerettRetur.tsx`
- `artifacts/storefront-template/src/pages`
