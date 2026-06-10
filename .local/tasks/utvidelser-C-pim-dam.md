# Kategori C — PIM/DAM MVP-1

## What & Why
For at multi-channel salg (kategori B) og søk (kategori G) skal fungere, må produkt-data være ren ett sted. MVP-1 etablerer produkt-master med variantmatrise, et grunnleggende DAM med smart-tagging, og approval-workflow (kladd → review → publisert) speilet etter Article Hub. Channel-mapping og feed-generering kommer i V1.

## Done looks like
- Produkt-redaktør kan opprette en produkt-master i `/admin/pim/produkter/<id>` med felter, variantmatrise (størrelse × farge × materiale → SKU/EAN pr. variant) og lokaliserte tekster (nb/en).
- Bilder og video lastet opp i `/admin/dam` får automatisk AI-tagging (CLIP eller GPT-4o vision) og kan filtreres på tag, brand, fargepalett.
- Et produkt har status `draft → in_review → published`; bare publiserte produkter eksponeres på storefront.
- En attribute-validering (f.eks. "Amazon krever GTIN") flagges på produktet før publisering.
- Audit-logg viser hvem som endret hvilken attributt når.

## Out of scope
- Channel-mapping-engine til Amazon/Meta/Google (kommer i V1, krever B).
- Feed-generering (XML/CSV) (kommer i V1).
- Bulk-import fra Excel (kommer i V2).
- Flerspråklig AI-oversettelse av kanal-felter (kommer i V2).

## Steps
1. **Skjema-konsolidering** — Utvid `shared/schema/pim.ts` og `dam.ts` med `productAttributeValidations`, `productVariantMatrix`, `assetEmbeddings`, `assetTagJobs`, alle med `tenant_id` + `brand_id`.
2. **Variantmatrise-tjeneste** — Bygg `server/services/pim/variant-matrix.ts` med `expandMatrix`/`collapseMatrix`/`generateSku`-funksjoner.
3. **Asset-pipeline** — `server/services/dam/upload.ts` (Sharp-resize + tagging-job-kø), `dam-tagger-adapter.ts` med pluggbar CLIP/GPT-4o-implementasjon.
4. **Approval-workflow** — Reuse mønster fra Article Hub: status-felt + transition-rules + audit + notifikasjon ved review-request.
5. **Admin-UI PIM** — `/admin/pim/produkter` (liste + filter), `/admin/pim/produkter/<id>` (master-editor med variantmatrise-rutenett), `/admin/pim/attributter` (attribute-skjema-editor).
6. **Admin-UI DAM** — `/admin/dam` (galleri med tag-filter), `/admin/dam/<id>` (asset-detalj med versjoner), drag-drop-upload med progress.
7. **Storefront-eksponering** — Oppdater `/api/storefront/v1/products` til å lese fra PIM-master og respektere publish-status.

Approval-workflow speiler Article Hub. AI-tagging kan kjøres synkront ved upload (lite volum) eller via job-queue (stort volum). Brand-eierskap fra #2294.

## Relevant files
- `docs/utvidelser/C-pim-dam.md`
- `shared/schema/pim.ts`
- `shared/schema/dam.ts`
- `shared/schema/products.ts`
- `shared/schema/multi-tenant.ts`
