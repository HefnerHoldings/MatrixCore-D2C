# Tilbud — Kritiske fix (Spor A)

## What & Why
Tilbud-siden viser tomme kolonner og 100x for høye beløp pga felt-mapping og ØRE-bug. Reparerer slik at admin faktisk kan lese listen før vi bygger på resten.

## Done looks like
- "Kunde", "Org.nr", "E-post" og "Kopier link"-knappen vises korrekt for hvert tilbud i listen
- Beløp i tabellen, KPI-kortene og NyOrdreModal-summary viser riktig kronebeløp (ikke 100x)
- `replit.md`-gotchaen for ØRE-konvensjonen er korrigert til å reflektere at `salesEngine.totalIncVat` er ØRE
- Eksisterende tester forblir grønne

## Out of scope
- Endre status-domenet (viewed-håndtering kommer i Spor C)
- Bytte fra rå fetch til React Query (Spor D)
- Public side `/tilbud/:token` (Spor B)
- E-postutsending fra "Send"-knappen (Spor B)

## Steps
1. **Server: utvid GET /api/admin/sales/offers-respons** — Map DB-rader til et stabilt frontend-DTO med `companyName`, `orgNumber`, `email`, `totalIncVatOre`, `publicUrl` (bygget via `buildOfferPublicUrl(token)`). Behold rå-feltene for `getSalesOffer`-detalj.
2. **Frontend: oppdater OfferRow-typen og kolonner** — Bytt felt-navn til de nye, og bruk `formatCurrency(amountInOre, currency)` (hooken fra Task #1863) på `totalIncVatOre` og `valueOpen`-KPI-en. Fjern `formatNok`-bruk på disse feltene.
3. **NyOrdreModal: ØRE-fix på summary** — Bytt de tre `formatNok(totals.subtotal/vat/total)`-kallene til `formatCurrency(amount, "NOK")`.
4. **Korriger gotcha** — Oppdater "Pris-felter er ØRE i DB"-seksjonen i `replit.md` så `salesEngine.totalIncVat` flyttes fra KR-listen til ØRE-listen, og `subtotalExVat`/`vatTotal` legges til.
5. **Smoke** — Start app, åpne `/admin/nettbutikk/tilbud`, bekreft at minst ett eksisterende tilbud viser firma + e-post + korrekt kronebeløp + lenke-knapp.

## Relevant files
- `client/src/pages/admin/_shell/Tilbud.tsx`
- `client/src/pages/admin/_shell/NyOrdreModal.tsx:320,330-332,402`
- `client/src/hooks/useAdminApi.ts:2054`
- `server/routes/sales-engine.ts:183-189`
- `server/storage/sales-engine.ts:146-165`
- `shared/schema/sales-engine.ts:109-161`
- `replit.md`
