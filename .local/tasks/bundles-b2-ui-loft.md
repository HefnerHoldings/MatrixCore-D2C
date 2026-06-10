# Bundles B-2: UI-løft + quick wins

## What & Why
Refaktorer admin-siden `/admin/nettbutikk/bundles` så admin slipper å huske SKU-er, ser lager-status og max byggbare bundles, kan velge prismodell med live-forhåndsvisning, og får slett/dupliser/status-toggle direkte fra tabellen. Bytter også custom modal-overlay til shadcn Dialog for konsistent UX og a11y.

## Done looks like
- Komponent-rader i bundle-modalen har søkbar Combobox mot `/api/admin/products` i stedet for fritekst-SKU. Velger viser navn + SKU + miniatyrbilde.
- Hver komponent-rad i modalen viser "På lager: X stk" pr. lager + advarsel ved < threshold.
- Tabellen og modalen viser "Max byggbare nå"-badge (grønn/gul/rød) basert på `Math.floor(min(stock/qty))` over lagrene.
- Modalen har radioknapp-velger for prismodell (`fixed_total` / `% off` / `kr off` / `bxgy`) med live-forhåndsvisning av sluttpris og besparelse vs. sum-av-komponenter.
- Tabell-handlinger inkluderer Slett (med bekreftelse), Dupliser, og Status-toggle (Aktiv/Inaktiv) som fungerer uten å åpne modalen.
- Periodevelger 7/30/90 dager på klikk-panelet.
- Bilde-opplasting på bundle-nivå via eksisterende object-storage-integrasjon.
- "Forhåndsvis i butikk"-knapp åpner storefront-PDP for bundle i ny fane.
- Pris-felt holdes i øre i state (ikke kr), så ingen multiplikasjon med 100 ved lagring.
- Custom overlay byttet til shadcn `Dialog` med ESC-lukke og fokus-trap.
- Ny kolonne "Lager-status" med fargekodet pill basert på max byggbare.

## Out of scope
- Innsikt-side med kannibaliserings-rapport (B-3).
- Storefront-render av dynamic/variant-velgere (B-4).
- Endringer i schema eller backend-pris-evaluator (gjøres i B-1).

## Steps
1. **Combobox-komponent** for komponent-velger (gjenbruk samme mønster som rabatt-R-2 hvis tilgjengelig). Søker mot `/api/admin/products`.
2. **Lager-data-hook** — utvid eller gjenbruk eksisterende stock-hook for å hente `stock_per_warehouse` for valgte komponenter; cache i React Query.
3. **Max-byggbare-utregner** — pure helper i `client/src/lib/bundles.ts`. Brukes både i tabell og modal.
4. **PrisModellVelger-komponent** — radio + input + live-preview. Bruker `bundle-pricing.ts`-modulen fra B-1 via et ekko-endepunkt eller speil av samme regler client-side.
5. **Tabell-handlinger** — Slett (AlertDialog), Dupliser (POST som lager kopi med "(kopi)" i navn), Status-toggle (PATCH).
6. **Periodevelger på klikk-panel** — Tabs/Select for 7/30/90 dg; sender `?days=` til `/component-clicks`.
7. **Bilde-opplasting** — bruk eksisterende `useObjectUpload`-mønster.
8. **Forhåndsvis-knapp** — bygger storefront-URL fra `STOREFRONT_PUBLIC_URL` + bundle-slug.
9. **Bytt til shadcn Dialog** — flytt skjema-innholdet inn i `<Dialog>`/`<DialogContent>`.
10. **Pris-i-øre-refaktor** — fjern `*100`/`/100`-konverteringer; bruk `formatCurrency()` for visning (se replit.md-konvensjon).

## Relevant files
- `client/src/pages/admin/_shell/Bundles.tsx`
- `client/src/hooks/useAdminApi.ts:2054`
- `client/src/components/ui/dialog.tsx`
- `server/routes/inventory-v2.ts`
