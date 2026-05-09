// Task #1883 — Tester for InventoryVersionMismatchError-kontrakten.
//
// Selve `applyStockMovement` lever inne i `server/routes/inventory-v2.ts`
// (privat helper) og krever DB. Vi tester her selve feil-klassen som
// definerer 409-kontrakten ut mot klienter, samt at navnet matcher
// det som routen ser etter med `instanceof`.

import { test } from "node:test";
import { strict as assert } from "node:assert";
import { InventoryVersionMismatchError } from "../inventory-service";

test("InventoryVersionMismatchError: bærer sku + versjons-info", () => {
  const err = new InventoryVersionMismatchError("RT-001", 5, 7);
  assert.equal(err.sku, "RT-001");
  assert.equal(err.expectedVersion, 5);
  assert.equal(err.currentVersion, 7);
  assert.equal(err.name, "InventoryVersionMismatchError");
  // Norsk feilmelding ut mot UI — må nevne både forventet og gjeldende
  // versjon så admin kan se at noen andre har endret raden.
  assert.match(err.message, /RT-001/);
  assert.match(err.message, /5/);
  assert.match(err.message, /7/);
});

test("InventoryVersionMismatchError: instanceof Error så tradisjonell try/catch fanger den", () => {
  const err = new InventoryVersionMismatchError("X", 0, 1);
  assert.ok(err instanceof Error);
  assert.ok(err instanceof InventoryVersionMismatchError);
});
