// Task #265 — Regresjonstester for native lager-decrement.
//
// Vi tester de rene helperne (`buildInventoryEventId`, `aggregateBySku`)
// som inventory-service eksponerer. Det dekker idempotens-kontrakten
// og linje-aggregering uten å trenge DB. Selve UPDATE-CTE-en testes
// indirekte via at kontrakten vår er at samme decrement-event-id
// dedupes via UNIQUE-constraintet på `payment_events.providerEventId`.
//
// Kjøres som del av `test`-validering (se scripts/run-tests.sh).

import { test } from "node:test";
import { strict as assert } from "node:assert";
import {
  buildInventoryEventId,
  aggregateBySku,
} from "./inventory-service";

// ---------------------------------------------------------------------------
// buildInventoryEventId — idempotens-kontrakt
// ---------------------------------------------------------------------------

test("inventory event-id: decrement og restore har separate id-rom", () => {
  const dec = buildInventoryEventId("decrement", "order_42");
  const res = buildInventoryEventId("restore", "order_42");
  assert.notEqual(dec, res);
});

test("inventory event-id: deterministisk fra (kind, orderId) — ingen Date.now", () => {
  // Hvis Date.now snek seg inn ville to identiske kall fått ulik id og
  // brutt UNIQUE-dedupe. Frys den deterministiske kontrakten.
  const a = buildInventoryEventId("decrement", "order_42");
  const b = buildInventoryEventId("decrement", "order_42");
  assert.equal(a, b);
  assert.equal(a, "inventory_decrement:order_42");
});

test("inventory event-id: forskjellig orderId = forskjellig id", () => {
  const a = buildInventoryEventId("decrement", "order_42");
  const b = buildInventoryEventId("decrement", "order_43");
  assert.notEqual(a, b);
});

test("inventory event-id: 1 webhook + 1 retry + 1 ny ordre = 2 unike id-er (1 dedupet)", () => {
  // Simuler UNIQUE-constraint på payment_events.providerEventId. To
  // identiske webhook-events for samme ordre skal dedupe; ny ordre
  // får sin egen id. Dette er hele lager-idempotens-kontrakten.
  const events: Array<{ kind: "decrement"; orderId: string }> = [
    { kind: "decrement", orderId: "order_A" },
    { kind: "decrement", orderId: "order_A" }, // retry
    { kind: "decrement", orderId: "order_B" }, // ny ordre
  ];
  const seen = new Set<string>();
  let processed = 0;
  let deduped = 0;
  for (const ev of events) {
    const id = buildInventoryEventId(ev.kind, ev.orderId);
    if (seen.has(id)) {
      deduped += 1;
    } else {
      seen.add(id);
      processed += 1;
    }
  }
  assert.equal(processed, 2);
  assert.equal(deduped, 1);
});

test("inventory event-id: decrement + restore for samme ordre kjører begge", () => {
  // Lifecycle: ordre paid (decrement) → ordre refunded (restore).
  // Begge skal slippes igjennom — separate id-rom.
  const seen = new Set<string>();
  seen.add(buildInventoryEventId("decrement", "order_A"));
  const restoreId = buildInventoryEventId("restore", "order_A");
  assert.equal(seen.has(restoreId), false);
});

// ---------------------------------------------------------------------------
// aggregateBySku — ordrelinje-aggregering
// ---------------------------------------------------------------------------

test("aggregateBySku: linjer med samme sku slås sammen", () => {
  const out = aggregateBySku([
    { sku: "SKU-1", quantity: 2 },
    { sku: "SKU-1", quantity: 3 },
    { sku: "SKU-2", quantity: 1 },
  ]);
  assert.equal(out.size, 2);
  assert.equal(out.get("SKU-1"), 5);
  assert.equal(out.get("SKU-2"), 1);
});

test("aggregateBySku: linjer uten sku filtreres bort", () => {
  // product_inventory.sku er nøkkelen — uten sku har vi ingenting å slå opp.
  const out = aggregateBySku([
    { sku: null, quantity: 5 },
    { sku: "SKU-1", quantity: 2 },
  ]);
  assert.equal(out.size, 1);
  assert.equal(out.get("SKU-1"), 2);
});

test("aggregateBySku: 0 og negative kvanta filtreres bort", () => {
  // Forsvarslinje: en korrupt ordre-linje med qty=0 eller -1 skal aldri
  // gi en UPDATE som kunne økt eller no-op'et lageret.
  const out = aggregateBySku([
    { sku: "SKU-1", quantity: 0 },
    { sku: "SKU-2", quantity: -1 },
    { sku: "SKU-3", quantity: 2 },
  ]);
  assert.equal(out.size, 1);
  assert.equal(out.get("SKU-3"), 2);
});

test("aggregateBySku: tom liste = tom Map (no-op-trygg)", () => {
  const out = aggregateBySku([]);
  assert.equal(out.size, 0);
});
