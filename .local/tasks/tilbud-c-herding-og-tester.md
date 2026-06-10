# Tilbud — Backend-herding og test-dekning (Spor C)

## What & Why
Salgsmotoren har 0 tester, race i konvert-flow, manglende utløp-cron, manglende kobling mellom konverterte tilbud og customers-tabellen, og manglende validering på PATCH. Denne lukker disse hullene før vi bygger mer på toppen.

## Done looks like
- Utløpte tilbud (`expiresAt < NOW()`, status `sent`/`viewed`) får automatisk `status='expired'` av en cron-jobb minst hver time
- Konvert-flowen (både admin og public-token) kaller `ensureCustomer()` slik at ordrer alltid har `customerId`
- Konvert-flowen er transaksjonell og idempotent under samtidige trykk (radlås på `salesOffers`)
- `PATCH /api/admin/sales/offers/:id` validerer body med Zod og avviser endring av `id`, `token`, `convertedOrderId`, `convertedInvoiceId`, `status`
- `viewed`-status håndteres i frontend (label, badge-tone, KPI "åpen verdi" inkluderer den)
- Send/cancel/convert logger til `audit_logs` med `entity_type='sales_offer'`, `entity_id=offerId`, `action='offer.sent|offer.cancelled|offer.converted'`, og admin-bruker
- `searchCustomersForSales` har deterministisk ORDER BY (sist oppdatert kunde først)
- Minst 8 nye integrasjonstester dekker: list, create, send, cancel, convert (admin + public), expire-cron, PATCH-validering, race-tilfelle

## Out of scope
- Endringer i frontend-presentasjon (Spor D)
- Endringer i e-postmal/public-side (Spor B)
- Migrering til React Query (Spor D)

## Steps
1. **Utløp-cron** — Legg til `expireSalesOffers` som scheduler-jobb som setter status til `expired` på alle `sent`/`viewed`-tilbud med `expiresAt < NOW()` (idempotent, batch). Registrer i hourly-tasks-runneren.
2. **Konvert: transaksjon + ensureCustomer** — Wrap admin-convert og public-accept i `db.transaction`. Lås `salesOffers`-raden, kjør `ensureCustomer` på snapshot-feltene før ordre-insert, oppdater `salesOffers` til `accepted` med `convertedOrderId/convertedInvoiceId`.
3. **Zod på PATCH** — Lag `updateOfferInputSchema` som tillater notes, internalNotes, expiresAt, paymentMethod, paymentTerms, paymentLinkUrl, customer-snapshot-felter, lines (med re-beregning av totals). Avvis whitelistede felter eksplisitt.
4. **Viewed-status** — Utvid `OfferRow.status`-typen, `statusTone` og `statusLabel` med `viewed`. Inkluder `viewed` i `valueOpen`-KPI og i status-dropdown.
5. **Audit-logging** — Skriv hjelpe-funksjon `logOfferAction(action, offerId, adminId, meta)` som inserter til `auditLogs`. Kall fra `/send`, `/cancel`, `/convert` og public-accept (admin-id null der).
6. **Søk-orden** — Legg `orderBy(desc(customers.updatedAt))` på `searchCustomersForSales`.
7. **Tester** — Opprett `server/routes/sales-engine.test.ts` (eller integration-test under `server/scheduler/` for cron). Bruk eksisterende test-DB-pattern fra `low-stock-report.integration.test.ts`. Dekk minimum: opprett tilbud → send → token-fetch → accept → ordre opprettet med customerId; opprett → cancel → convert blokkeres; opprett → vent → expire-cron flytter status; PATCH avviser ulovlig felt; samtidig convert race lager kun én ordre.
8. **Smoke** — Kjør hele test-suiten via `bash scripts/run-tests.sh`. Bekreft at "Performance indexes verified" + grønn ny test-fil.

## Relevant files
- `server/routes/sales-engine.ts:246-254,256-270,273-342,381-450,601-606`
- `server/storage/sales-engine.ts:181-205,274-293`
- `server/scheduler/ecommerce-jobs.ts`
- `server/scheduler/index.ts`
- `server/auth.ts`
- `shared/schema/system.ts`
- `shared/schema/sales-engine.ts:109-161`
- `shared/schema/orders.ts:560,591`
- `client/src/pages/admin/_shell/Tilbud.tsx:27-37,69-76,124-136`
- `scripts/run-tests.sh`
