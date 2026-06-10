# Bundles B-3: Sesong + anti-kannibalisering + attribusjon

## What & Why
Gjør bundles operasjonelle uten manuelt arbeid: scheduler aktiverer/deaktiverer sesong-bundles automatisk, og en ny innsikt-side viser om bundles stjeler engangs-salg, samt full funnel fra komponent-klikk → kurv → kjøp.

## Done looks like
- Scheduler-job (5-min cron) flipper `bundles.is_active` (eller status-felt) basert på `valid_from`/`valid_to`. Idempotent — flipping én gang pr. transition logges i `automation_runs`.
- Tabellen i `Bundles.tsx` viser badge "Aktiveres om X dager" eller "Utløper om Y dager" der relevant.
- Ny side `/admin/nettbutikk/bundles/innsikt` med:
  - Kannibaliserings-rapport: bundle-salg vs. enkeltkomponent-salg samme periode, med kannibaliserings-prosent og netto-marginbidrag pr. bundle.
  - Funnel pr. bundle: komponent-klikk → add-to-cart → kjøp, koblet via `session_id`. Viser CTR og CR pr. komponent.
  - Periodevelger (7/30/90 dg) og front-velger.
- `bundle_component_clicks` (eller ny relatert tabell) utvides slik at klikk kan kobles til etterfølgende `cart_add` og `order` via `session_id`.
- Audit-historikk (fra B-1) vises i et drawer på bundle-raden — hvem opprettet/endret/pauset, med tidsstempel og diff.
- Eksplisitt rabatt-scope `bundle` i `discount_codes` så koder kan begrenses til bundles uten å misbruke product-scope.
- `pick_instructions` fra bundle (lagt til i B-1) sendes med i `/api/3pl/v1/pending`-payload.

## Out of scope
- Dynamic / variant / abo-bundles (B-4).
- AI-baserte bundle-forslag, auto-pris-sync, A/B-test (P4).

## Steps
1. **Scheduler-job** — `server/scheduler/bundle-season-flipper.ts`, registreres i hovedscheduleren. Skriver `automation_runs`-rad pr. transition.
2. **Storefront-event-kobling** — utvid event-loggingen i `server/routes/storefront-v1.ts` så `cart_add` og `purchase` lagrer `bundle_component_clicks.session_id`-referanse hvis sesjonen tidligere klikket en bundle-komponent.
3. **Innsikt-aggregat** — `server/services/bundle-insights.ts` med to funksjoner: `getCannibalizationReport(days, frontId)` og `getBundleFunnel(bundleId, days)`.
4. **API-ruter** — `/api/admin/bundles/insights/cannibalization` og `/api/admin/bundles/:id/funnel`.
5. **Innsikt-side** — `client/src/pages/admin/_shell/BundlesInnsikt.tsx`. Registrer i NerveShell-router.
6. **Audit-drawer** — gjenbruk eksisterende drawer-mønster, viser `bundle_audit_log`-rader for valgt bundle.
7. **Rabatt-scope `bundle`** — utvid `discount_codes.scope`-enum og scope-evaluator i checkout-pipeline.
8. **3PL pick_instructions** — legg feltet inn i 3PL-payload-builder.
9. **Badge i tabellen** — "Aktiveres om X dager" / "Utløper om Y dager" i `Bundles.tsx`.

## Relevant files
- `server/scheduler/`
- `server/routes/storefront-v1.ts`
- `server/routes/inventory-v2.ts`
- `client/src/pages/admin/_shell/Bundles.tsx`
- `shared/schema/inventory-ext.ts`
- `shared/schema/orders.ts`
