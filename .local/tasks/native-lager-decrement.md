# Native Lager-decrement ved Standalone-Ordre

## What & Why
Tabellen `product_inventory` finnes med `stockQuantity`-kolonne, og synkroniseringskoden mot WooCommerce holder den oppdatert i `woo_only`/`hybrid`-modus. Men i standalone-modus (matrixCORE-native ordre uten Woo) er det INGEN kode-sti som dekrementerer lageret når en ordre betales eller sendes — det betyr at systemet kan selge negativt lager uten varsel.

Dette må fikses før standalone-modus kan tas i ordentlig produksjon, ellers oversells skjer stille.

## Done looks like
- Når en standalone-ordre går til betalt (via webhook eller intern transition), reduseres `product_inventory.stockQuantity` for hver ordrelinje med antallet som ble bestilt.
- Reduksjonen er atomisk og idempotent — samme webhook to ganger gir bare én reduksjon (utnytt eksisterende `payment_events`-dedupe).
- Hvis lageret går under `lowStockThreshold`, logges det (eksisterende low-stock-mekanisme i `intelligence.ts` brukes).
- Lageret er beskyttet mot å gå under null: hvis en ordre forsøker å dekrementere mer enn tilgjengelig, logges en advarsel og lageret settes til 0 (vi blokkerer ikke betalingen — den er allerede mottatt — men oversell varsles).
- Ved refund/retur (når `creditInvoice` eller refund-webhook kjøres) økes `stockQuantity` tilsvarende tilbake.
- I `woo_only`/`hybrid`-modus endres ingenting — Woo eier fortsatt lageret der.

## Out of scope
- Reservasjon av lager ved checkout-start (vurderes separat — krever TTL-håndtering).
- Multi-warehouse / lokasjons-styring.
- UI for manuell lagerkorreksjon.
- Endringer i Woo-sync-flyten.

## Steps
1. **Bestem trigger-punkt** — Bruk overgangen "ordre → paid" som decrement-trigger (i `markPaid` eller tilsvarende sentral funksjon i `shipment-service.ts` eller `invoice-service.ts`). Dette gir riktig timing fordi vi vet pengene er sikret før lageret røres.
2. **Implementer `decrementStockForOrder(orderId, mode)`** — Ny intern hjelper som leser ordrelinjer, slår opp produkt-id, og kjører atomisk `UPDATE product_inventory SET stock_quantity = GREATEST(0, stock_quantity - $qty)` per linje. Bare i `standalone`-mode.
3. **Implementer `restoreStockForOrder(orderId, mode)`** — Speil-funksjon som kjøres ved refund/kansellering.
4. **Hekt på webhook-flyten** — Kall decrement etter at ordrestatus er satt til paid i Vipps/Klarna/Stripe-webhook-handlerne. Kall restore i refund-grenen i samme handlere. Bruk samme idempotens-mekanisme som faktura-utstedelse (sjekk om vi allerede har dekrementert for denne `payment_event_id`).
5. **Logg oversell-tilfeller** — Når dekrementet treffer GREATEST(0, ...), skriv ERROR-log med ordreId og produktId slik at det fanges opp i admin-loggen.
6. **Test** — Lag fixture-baserte tester (i samme stil som `webhook-dispatchers.test.ts` fra Task #256) som verifiserer at to identiske webhook-events bare dekrementerer én gang, og at refund-event øker tilbake.

## Relevant files
- `server/services/threepl/shipment-service.ts`
- `server/services/payments/vipps-webhook-handler.ts`
- `server/services/payments/klarna-webhook-handler.ts`
- `server/services/payments/stripe-webhook-handler.ts`
- `server/services/invoice-service.ts`
- `shared/schema/intelligence.ts:582-610`
- `server/routes/intelligence.ts:160-200`
