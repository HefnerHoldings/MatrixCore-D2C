// Task #1721 — Unit-test for `frontLowStockAlertSchema.excludedSkus`.
//
// Schema-laget er kontrakten mellom admin-UI-et som setter
// `alert_settings.lowStock.excludedSkus` og scheduler-spørringen i
// `loadLowStockForFront` (server/scheduler/low-stock-report.ts) som
// filtrerer SKU-ene ut. Hvis trim/dedup-transformasjonen i schemaet
// regresserer kan en partner havne i en situasjon der den samme SKU-en
// står i `excludedSkus` med whitespace eller duplikater og dermed slipper
// gjennom — eller motsatt: en SKU med padding havner aldri i NOT IN-
// klausulen. Disse testene låser den observerbare kontrakten.

import { test } from "node:test";
import { strict as assert } from "node:assert";
import { frontLowStockAlertSchema } from "@shared/schema";

test("frontLowStockAlertSchema: excludedSkus trimmes", () => {
  const parsed = frontLowStockAlertSchema.parse({
    excludedSkus: ["  SKU-1  ", "SKU-2\t"],
  });
  assert.deepEqual(parsed.excludedSkus, ["SKU-1", "SKU-2"]);
});

test("frontLowStockAlertSchema: excludedSkus dedupliseres etter trim", () => {
  const parsed = frontLowStockAlertSchema.parse({
    excludedSkus: ["SKU-A", " SKU-A", "SKU-A ", "SKU-B"],
  });
  assert.deepEqual(parsed.excludedSkus, ["SKU-A", "SKU-B"]);
});

test("frontLowStockAlertSchema: excludedSkus default er tom array", () => {
  const parsed = frontLowStockAlertSchema.parse({});
  assert.deepEqual(parsed.excludedSkus, []);
});

test("frontLowStockAlertSchema: ren whitespace-element avvises av min(1)", () => {
  // Zod's `.string().trim().min(1)` kjører trim før min-sjekken, så en
  // ren whitespace-streng kollapser til "" og avvises som validerings-
  // feil. Dette låser kontrakten slik at admin-UI-et ikke "stille" kan
  // sende inn tomme-strenger som så slipper igjennom som ekskluderings-
  // wildcard.
  assert.throws(() => {
    frontLowStockAlertSchema.parse({ excludedSkus: ["   "] });
  });
});
