// Task #1988 — Unit-test for evaluateCurrentAssignment (DB-fri).
// Vi mocker stockPerWarehouse-spørringen ved å bruke en ekte test-DB-
// fasade-stub, men siden helper-en kaller `db.select()` direkte er det
// enklere å teste den via en liten wrapper. Her tester vi den minimale
// rene logikken: inactive_warehouse-grenen og null-output for tom items.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { evaluateCurrentAssignment } from "./reroute-stale-warehouse-assignments";
import type { Warehouse } from "@shared/schema/inventory-ext";

function wh(over: Partial<Warehouse>): Warehouse {
  return {
    id: over.id ?? "wh1",
    code: "WH1",
    name: "Warehouse",
    type: "internal",
    address: null,
    city: null,
    zipCode: null,
    country: "NO",
    isDefault: false,
    isActive: over.isActive ?? true,
    notes: null,
    frontId: null,
    isThreepl: false,
    threeplPartnerId: null,
    servesCountries: null,
    priority: 100,
    shipFromName: null,
    shipFromStreet: null,
    shipFromZip: null,
    shipFromCity: null,
    shipFromCountry: null,
    servesPostalPrefixes: null,
    shipFromEmail: null,
    shipFromPhone: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  } as Warehouse;
}

describe("evaluateCurrentAssignment", () => {
  it("returnerer inactive_warehouse når lager mangler", async () => {
    const r = await evaluateCurrentAssignment({ warehouse: undefined, items: [] });
    assert.equal(r, "inactive_warehouse");
  });

  it("returnerer inactive_warehouse når lager er satt inaktivt", async () => {
    const r = await evaluateCurrentAssignment({
      warehouse: wh({ isActive: false }),
      items: [{ sku: "A", quantity: 1 }],
    });
    assert.equal(r, "inactive_warehouse");
  });

  it("returnerer null når aktivt lager og ingen SKU-er trengs (gavekort etc.)", async () => {
    const r = await evaluateCurrentAssignment({
      warehouse: wh({ isActive: true }),
      items: [{ sku: null, quantity: 1 }, { sku: "  ", quantity: 2 }],
    });
    assert.equal(r, null);
  });
});
