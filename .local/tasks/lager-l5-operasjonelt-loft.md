# Lager: Operasjonelt løft + refaktor (P4)

## What & Why
Når fundament, forecast, routing og transport-modul er på plass, mangler fortsatt fremover-rettet synlighet (stock-out-risk), cross-warehouse-balansering, treffsikkerhets-måling, kapasitets-grenser og synlig "Ledig nå" vs "Totalt". I tillegg er `Lager.tsx` en 1762-linjers monolitt som må splittes for vedlikehold.

## Done looks like
- Stock-out-risk-dashbord lister SKU+warehouse-kombinasjoner med stock-out-sannsynlighet > terskel innen 7/30/60 dg, basert på forecast fra L-2 + in-transit fra L-4.
- Cross-warehouse-balansering foreslår transfers når ett lager har overskudd og et annet er kritisk.
- Forecast-treffsikkerhet-rapport viser MAPE per SKU (faktisk vs. predikert) basert på persistert historikk.
- Lager-tabellen viser "Ledig nå" (totalt − reserved) i tillegg til totalt, og bruker `reserved` synlig i UI.
- Hvert warehouse har kapasitet (volum/vekt), og PO-er som sprenger kapasiteten gir advarsel.
- `Lager.tsx` er splittet i én fil per fane (Lager, Lokasjoner, Overføringer, Innkjøp, Bundles, Prisimport, Audit) under en felles hub-mappe — uten funksjonell endring.
- Lokasjons-fanen har `is_3pl`-filter og kolonne.

## Out of scope
- Supplier scorecard, multi-currency lagerverdi-rapport, AI-justering av forecast (egne strategiske tasks).
- Endringer i forecast-algoritmen (L-2 eier modellen).

## Steps
1. **Refaktor `Lager.tsx`** — Splitt monolitten i én fil per fane under en `Lager/`-mappe, behold `LAGER_HUB_TABS` som registry. Ingen funksjonsendring.
2. **"Ledig nå" + in-transit-kolonne** — Vis `reserved` og in-transit i lager-tabellen og drawer.
3. **Stock-out-risk-dashbord** — Ny fane/visning som leser forecast (L-2) + in-transit (L-4) og viser SKU+warehouse med risiko innen 7/30/60 dg.
4. **Cross-warehouse-balansering** — Job som foreslår transfers ved overskudd vs. kritisk; vis forslag som draft-transfers admin kan godkjenne.
5. **Treffsikkerhets-rapport** — Sammenlign persistert forecast mot faktisk salg, vis MAPE per SKU og toppliste over verste/beste prognoser.
6. **Kapasitet per warehouse** — Felter for maks volum/vekt + advarsel i PO- og transfer-flyt når kapasiteten sprenges. `is_3pl`-filter i lokasjons-fanen.

## Relevant files
- `client/src/pages/admin/_shell/Lager.tsx`
- `client/src/pages/admin/_shell/LagerDetaljDrawer.tsx`
- `server/services/inventory-service.ts`
- `server/routes/inventory-v2.ts`
- `shared/schema/inventory-ext.ts`
