# RR-3 Tilstandskontroll og kreditering-gate

## What & Why
Innføre en eksplisitt tilstandskontroll når retur-pakken ankommer lager/3PL, og lukke det største nåværende risikohullet: at admin kan trykke "krediter" før varen er sjekket — eller før den i det hele tatt er mottatt (R7, R8, R24 i gjennomgangen). Etter denne tasken kan PSP-refund kun trigges hvis det finnes en `return_inspection`-rad med en beregnet refund-sum, og dobbeltklikk er umulig pga. idempotency-key.

Kan kjøre i parallell med RR-2 — denne røret ligger nedstrøms godkjennelse, ikke i selve beslutningen.

## Done looks like
- Ny tabell `return_inspection`: `withdrawalRequestId`, `conditionCode` (`as_new|used|damaged|incomplete`), `inspectorId`, `photos[]`, `notes`, `restockingFeeOre`, `calculatedRefundOre`, `inspectedAt`.
- `return_policies`-tabell med regler per `conditionCode` × evt. produkt-kategori. Default fra `system_settings.return_policy`: 0 % fee for `as_new`, 30 % for `used`, 100 % (ingen refund) for `damaged`. Admin kan overstyre per kategori.
- Enkel inspector-skjerm i admin (`/admin/nettbutikk/rma/inspeksjon`) som lister ankomne returer (`status='received'` eller `received_inspecting`), åpner én av gangen og lar lager-medarbeider velge tilstand, ta/laste opp foto, skrive notat. Ved bekreft beregnes refund automatisk fra policy + restocking fee, og status settes til `received_inspecting → ready_for_refund`.
- Kreditering-knappen i `Returbehandling.tsx` er **disabled** med tooltip når det ikke finnes en `return_inspection` med `calculatedRefundOre` satt — hard-gate både i UI og på server (`POST /api/admin/refunds` 409 hvis mangler).
- PSP-refund-endepunktet krever `Idempotency-Key`-header; samme key returnerer cached respons innen 24 t (lagres i ny `refund_idempotency_keys`-tabell eller eksisterende cache).
- Retur-frakt-policy konfigurerbar i `system_settings.return_policy`: `customer_pays | we_pay | conditional_above_amount`. Trekker fra refund når kunden betaler.
- Ved `damaged` opprettes en egen "tvist"-flagg på returen som åpner en `support_thread` for manuell vurdering.
- Når refund lykkes: dekrementer `discount_code_uses` (R-1-mekanikk), restock kun hvis `as_new`, oppdater regnskap (kreditnota), oppdater `customer.totalRevenue`/RFM/CLV. Audit-log per steg.

## Out of scope
- Selve auto-godkjennelses-motoren (RR-2).
- E-post med metode etter approve og signed-URL status-side (RR-4).
- Bytte-flow og PWA-app for 3PL (RR-5 — denne tasken gir kun web-skjerm i admin).
- Kobling til 3PL-API for automatisk inspeksjon — vi bygger manuell skjerm nå; API-kobling vurderes senere.

## Steps
1. **Schema** — Lag `return_inspection`, `return_policies`, og `refund_idempotency_keys` via Drizzle + `db:push -- --force`. Idempotente DDL i en `return-inspection-ensure.ts` parallelt med eksisterende `refunds-ensure.ts`-mønster.
2. **Refund-beregning** — Funksjon `calculateRefundForInspection(request, inspection, policy)` som tar høyde for restocking fee, retur-frakt-policy, og delvis retur (linjer fra `refund_line_items`). Ren, testbar.
3. **Inspector-skjerm** — Ny rute under admin-shell: liste over ankomne returer + detalj-skjerm med tilstandsvelger, foto-opplasting (object storage) og notat. Bruk eksisterende admin-i18n-mønster.
4. **Hard-gate på refund** — Endre `POST /api/admin/refunds` (`server/routes/admin-refunds.ts`) til å avvise med 409 hvis ingen `return_inspection.calculatedRefundOre` finnes. Frontend-knapp disabled med samme begrunnelse.
5. **Idempotency** — Krev `Idempotency-Key`-header; lagre payload-hash + respons og returner cached. Logg dobbeltklikk-forsøk.
6. **Side-effekter ved suksess** — Restock kun ved `as_new`, dekrementer rabattkode-bruk, oppdater regnskap (kreditnota), customer-aggregater, RFM/CLV. Pakk inn i transaksjon.
7. **Admin-konfig** — Lite skjema under `/admin/innstillinger` (eller ny seksjon i RMA) for å justere `return_policies` og retur-frakt-policy uten å redigere JSON direkte.
8. **Tester** — Refund-beregning (alle conditionCodes × policy-kombinasjoner), hard-gate (ingen inspeksjon → 409), idempotency (dobbel POST → samme respons), restocking-trigger (kun `as_new`), tvist-trigger ved `damaged`.

## Relevant files
- `server/routes/admin-refunds.ts`
- `server/routes/withdrawals-admin.ts`
- `server/services/refunds-ensure.ts`
- `shared/schema/billing.ts:313-410`
- `client/src/pages/admin/_shell/Returbehandling.tsx`
- `server/storage/subscriptions.ts`
