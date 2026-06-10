# Multi-front gavekort-balanse-system

## What & Why
Bygg det manglende gavekort-balanse-laget som lar kunder bruke ett gavekort på alle tre nettsteder (virena.no, vitapura.com, jerngryter.no). Dette er forutsetning for tilfredshets-undersøkelse-systemet (Task #2-#6) som skal dele ut 100, 300, 500 og 5 000 kr gavekort. I dag finnes kun `gift_card_designs` (visuelle templates) — selve transaksjons-laget mangler.

## Done looks like
- Et gavekort kan utstedes med valgfri verdi i øre, valgfri front-scope (én bestemt front eller global = alle tre), og valgfri utløpsdato (default 12 mnd)
- Gavekortet har en unik kode kunden får på e-post + viser i admin og på Min side
- Kunden kan bruke gavekortet i kassen på alle tre fronter (eller den fronten det er scopet til). Delvis bruk støttes — restbalanse beholdes
- Hver bruk skaper en transaksjon-rad med ordre-referanse, beløp, tidsstempel
- Admin kan se balanse, transaksjons-historikk og manuelt justere/refundere et gavekort
- Bokførings-rapport viser åpen forpliktelse (utstedt minus brukt minus utløpt)
- Eksisterende GavekortDesigner-side beholdes uendret; designs kobles til hver utstedelse

## Out of scope
- Kjøp av gavekort i butikken (fokus her er utstedelse fra interne flows som undersøkelse, video-anmeldelser, kundeservice)
- Gavekort-til-vennen-mottaker-flow (eier-overføring)
- Print/PDF-eksport av gavekort-design (gjøres via eksisterende GavekortDesigner)

## Steps
1. **Datamodell** — Opprett `gift_cards` (id, code, designId, frontScope ['front_id'|'global'], frontIds[], initialBalanceOre, currentBalanceOre, currency, issuedAt, expiresAt, status ['active','exhausted','expired','voided'], issueSource, customerEmail, metadata jsonb). Opprett `gift_card_transactions` (id, giftCardId, kind ['issue','redeem','refund','adjust','void'], amountOre, orderId, frontId, occurredAt, performedBy, note). Drizzle-skjema + ensure-tjeneste med ALTER TABLE IF NOT EXISTS.
2. **Issue-tjeneste** — `server/services/gift-card-service.ts` med funksjonene `issueGiftCard({frontScope, frontIds, amountOre, source, customerEmail, designId?})` som genererer unik kode (12 tegn alfanumerisk uten forvirrende tegn, prefiks `GC-`), oppretter rad og initial issue-transaksjon. Idempotency via source+sourceId.
3. **Redemption-API** — `POST /api/storefront/v1/gift-card/apply` (gated bak feature). Validerer kode, sjekker at gjeldende front matcher scope, returnerer `{balanceOre, applicableOre}` for kassen. `POST /api/order/create` aksepterer `giftCardCode + appliedAmountOre` og oppretter `redeem`-transaksjon som del av ordre-transaksjonen (atomisk).
4. **Cross-front-lesning** — Verifiser at storefront-v1 på alle tre fronter (virena, vitapura, jerngryter) leser samme `gift_cards`-tabell via samme `frontId`-resolver. Test at en `global`-scope kode aksepteres på alle tre, en `frontIds=['vitapura']`-scope kode kun på vitapura.
5. **Min side-integrasjon** — Ny endpoint `GET /api/account/gift-cards` som returnerer kundens aktive gavekort med saldo og transaksjons-historikk. Frontend "Mine gavekort"-seksjon på Min side.
6. **Admin-administrasjon** — Ny side `client/src/pages/admin/_shell/Gavekort-administrasjon.tsx` (under finanser-hub) med tabell over alle gavekort, filter, manuell utstedelse, manuell justering, void-knapp. Aktivitets-logg.
7. **Bokførings-rapport** — Endpoint `GET /api/admin/gift-cards/liability-report` returnerer total utstedt, total brukt, total utløpt, åpen forpliktelse per måned. Vises på finanser-dashbord.
8. **Tester** — Enhetstester for issue/redeem/refund. Integrasjonstest mot ekte test-DB som dekker: utstedelse, delvis bruk, full bruk, refund, scope-håndhevelse på 3 fronter, utløp. Concurrency-test (to samtidige redeems av samme kort må ikke gi negativ balanse).
9. **Funksjon-bryter** — Ny feature `gift_card_balance_system` i ADMIN_PAGE_CATALOG og storefront-feature-flagg. Default på.

## Relevant files
- `shared/schema/admin-modules.ts`
- `client/src/pages/admin/_shell/Gavekort.tsx`
- `server/routes/admin-modules.ts`
- `server/routes/storefront-v1.ts`
- `server/routes/orders.ts`
- `shared/feature-catalogs/admin-pages.ts`
