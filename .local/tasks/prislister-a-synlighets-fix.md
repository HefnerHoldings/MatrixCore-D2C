# Prislister — Synlighets-fix (Spor A)

## What & Why
Siden viser løgn: KPI-er og rad-undertekster står på 0 linjer/0 tildelinger uansett, prisene vises 100× for store, og tildelings-tabellen viser bare "—" der kundenavn skulle stått. Reparerer slik at admin faktisk kan stole på det de ser før vi bygger på resten.

## Done looks like
- Hver prisliste-rad viser korrekt antall linjer og tildelinger; KPI-kortene summer riktig
- Beløp i linje-tabellen vises som ekte kronebeløp (ikke 100×)
- Tildelings-tabellen viser kunde-/firmanavn for kunde-tildelinger og org.nr-navn der det finnes
- Feedback-meldingen forsvinner automatisk etter 4 sekunder
- Eksisterende tester forblir grønne

## Out of scope
- Koble prislister til ekte checkout/ordre-flyt (Spor B)
- UX-løft på autocomplete/redigering/CSV-import (Spor C)
- Audit-logging og nye tester (Spor D)

## Steps
1. **Server: utvid listPriceLists med counts** — Endre storage-funksjonen til å returnere `itemCount` og `assignmentCount` via `LEFT JOIN` + `COUNT(*)` group-by på `priceListItems` og `priceListAssignments`. Behold backwards-kompatibel skape.
2. **Server: utvid listPriceListAssignments med kunde-info** — `LEFT JOIN` mot `customers`-tabellen og returner `customerName`, `companyName` (fra `customers.name`/`customers.companyName`) ved siden av rå `customerId`/`orgNumber`.
3. **Frontend: ØRE-fix** — Bytt `formatNok(it.unitPriceExVat)` til `formatCurrency(it.unitPriceExVat, valgt liste sin currency)` (samme hook som Tilbud-A bruker, fra Task #1863).
4. **Frontend: feedback-timeout** — Wrap `setFeedback` i en setter som starter `setTimeout(() => setFeedback(null), 4000)`.
5. **Smoke** — Opprett en prisliste, legg til 2 linjer, tildel én eksisterende kunde. Bekreft KPI-tall, krone-beløp, og at "Kunde"-kolonnen viser navn.

## Relevant files
- `client/src/pages/admin/_shell/Prislister.tsx`
- `client/src/hooks/useAdminApi.ts:2054`
- `server/storage/sales-engine.ts:21-95`
- `server/routes/sales-engine.ts:456-475`
- `shared/schema/sales-engine.ts:22-101`
- `shared/schema/customers.ts`
