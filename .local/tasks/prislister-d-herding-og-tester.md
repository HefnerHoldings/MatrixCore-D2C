# Prislister — Herding, audit og tester (Spor D)

## What & Why
Modulen har 0 tester, ingen audit-logging, ingen unik-index på items (samme SKU kan legges til to ganger), PATCH-endepunktet på items er uten Zod, og resolve-flyten er ikke-deterministisk når en kunde matcher flere tildelinger. Denne lukker hullene før modulen får produksjons-trafikk.

## Done looks like
- Forsøk på å legge til samme `(priceListId, sku)` eller `(priceListId, productSlug)` to ganger gir 409 (ikke silent-write)
- `PATCH /api/admin/sales/price-list-items/:id` validerer body med Zod, avviser endring av `id`/`priceListId`
- Alle CRUD-mutasjoner (opprett/slett liste, items, assignments) skriver til `audit_logs` med `entity_type='price_list'|'price_list_item'|'price_list_assignment'`, `action='*.created|*.updated|*.deleted'`, og admin-bruker
- `resolvePriceListForCustomer` har deterministisk prioritet: kunde-tildeling > org.nr-tildeling, og innen samme type sorteres nyeste `updatedAt` først
- Minst 10 nye integrasjonstester dekker: list-med-counts, opprett, dupliserte items (409), PATCH-validering, assignment CRUD, resolve-prioritet (kunde vs org.nr, nyeste vinner), lookup med minQty, lookup med defaultDiscountPct, cache-invalidering

## Out of scope
- Endringer i UI/UX (Spor C)
- Endringer i checkout-integrering (Spor B)

## Steps
1. **Unik-index på items** — Schema: legg til `unique("price_list_items_list_sku_idx").on(priceListId, sku)` og samme for `productSlug` (begge nullable, så bruk `WHERE sku IS NOT NULL`-partial-index der støttet, ellers tillat NULL-multiplikasjon). Push via `npm run db:push -- --force`. Backend: fang unique-constraint og returner 409 med klar melding.
2. **Zod på items-PATCH** — Lag `updatePriceListItemSchema` med kun de feltene som faktisk skal kunne endres (`productName`, `productSlug`, `sku`, `unitPriceExVat`, `minQty`). Avvis whitelistede felter eksplisitt.
3. **Audit-logging** — Hjelpe-funksjon `logPriceListAction(action, entity_type, entity_id, adminId, meta)` som inserter til `auditLogs`. Kall fra alle mutasjons-routes.
4. **Prioritet i resolve** — Oppdater `resolvePriceListForCustomer`: kjør to spørringer (kunde først, org.nr som fallback), begge med `ORDER BY priceListAssignments.updatedAt DESC, priceLists.updatedAt DESC LIMIT 1`. Returner første treff.
5. **Tester** — Opprett `server/routes/price-lists.test.ts` (integration). Bruk samme test-DB-pattern som `low-stock-report.integration.test.ts`. Dekk minimum scenariene listet i "Done looks like".
6. **Smoke** — Kjør hele test-suiten via `bash scripts/run-tests.sh`. Bekreft "Performance indexes verified" + grønn ny test-fil.

## Relevant files
- `shared/schema/sales-engine.ts:50-101`
- `shared/schema/system.ts`
- `server/routes/sales-engine.ts:456-534`
- `server/storage/sales-engine.ts:21-135`
- `server/scheduler/low-stock-report.integration.test.ts` (test-mønster-referanse)
- `scripts/run-tests.sh`
- `migrations/`
