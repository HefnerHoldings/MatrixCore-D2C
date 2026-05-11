// Task #1971 — Unit-tester for routing-engine. Kjører kun mot
// `decideRouting` (ren funksjon), så vi unngår DB-avhengighet.
// Bruker node:test (matcher resten av server-suiten — se scripts/run-tests.sh).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { decideRouting } from "./warehouse-router";
import type { Warehouse } from "@shared/schema/inventory-ext";

function wh(over: Partial<Warehouse>): Warehouse {
  return {
    id: over.id ?? "wh1",
    code: over.code ?? "WH1",
    name: over.name ?? "Warehouse 1",
    type: over.type ?? "internal",
    address: over.address ?? null,
    city: over.city ?? null,
    zipCode: over.zipCode ?? null,
    country: over.country ?? "NO",
    isDefault: over.isDefault ?? false,
    isActive: over.isActive ?? true,
    notes: over.notes ?? null,
    frontId: over.frontId ?? null,
    isThreepl: over.isThreepl ?? false,
    threeplPartnerId: over.threeplPartnerId ?? null,
    servesCountries: over.servesCountries ?? null,
    priority: over.priority ?? 100,
    shipFromName: over.shipFromName ?? null,
    shipFromStreet: over.shipFromStreet ?? null,
    shipFromZip: over.shipFromZip ?? null,
    shipFromCity: over.shipFromCity ?? null,
    shipFromCountry: over.shipFromCountry ?? null,
    servesPostalPrefixes: over.servesPostalPrefixes ?? null,
    shipFromEmail: over.shipFromEmail ?? null,
    shipFromPhone: over.shipFromPhone ?? null,
    createdAt: over.createdAt ?? new Date(),
    updatedAt: over.updatedAt ?? new Date(),
  } as Warehouse;
}

describe("decideRouting", () => {
  const order = {
    id: "ord-1",
    countryCode: "NO",
    items: [{ sku: "A", quantity: 2 }],
  };

  it("returnerer no_warehouse når ingen aktive lager finnes", () => {
    const d = decideRouting({ order, warehouses: [], stockByWarehouseSku: new Map() });
    assert.equal(d.warehouseId, null);
    assert.equal(d.reason, "no_warehouse");
  });

  it("ruter til eneste aktive lager (single_warehouse) uten stock-sjekk", () => {
    const w = wh({ id: "only", isDefault: true });
    const d = decideRouting({ order, warehouses: [w], stockByWarehouseSku: new Map() });
    assert.equal(d.warehouseId, "only");
    assert.equal(d.reason, "single_warehouse");
  });

  it("respekterer manuell overstyring", () => {
    const a = wh({ id: "a", priority: 10 });
    const b = wh({ id: "b", priority: 50 });
    const d = decideRouting({
      order: { ...order, warehouseId: "b" },
      warehouses: [a, b],
      stockByWarehouseSku: new Map(),
    });
    assert.equal(d.warehouseId, "b");
    assert.equal(d.reason, "manual_override");
  });

  it("velger lavest priority blant land-dekkende lager med stock", () => {
    const a = wh({ id: "a", priority: 50, servesCountries: ["NO"] });
    const b = wh({ id: "b", priority: 10, servesCountries: ["NO"] });
    const stock = new Map([
      ["a", new Map([["A", 10]])],
      ["b", new Map([["A", 10]])],
    ]);
    const d = decideRouting({ order, warehouses: [a, b], stockByWarehouseSku: stock });
    assert.equal(d.warehouseId, "b");
    assert.equal(d.reason, "country_priority_stock");
  });

  it("filtrerer bort lager som ikke betjener landet", () => {
    const se = wh({ id: "se", priority: 10, servesCountries: ["SE"] });
    const no = wh({ id: "no", priority: 100, servesCountries: ["NO"] });
    const stock = new Map([
      ["se", new Map([["A", 10]])],
      ["no", new Map([["A", 10]])],
    ]);
    const d = decideRouting({ order, warehouses: [se, no], stockByWarehouseSku: stock });
    assert.equal(d.warehouseId, "no");
  });

  it("faller tilbake til land-dekkende uten stock når ingen har nok", () => {
    const a = wh({ id: "a", priority: 10, servesCountries: ["NO"] });
    const b = wh({ id: "b", priority: 50, servesCountries: ["NO"] });
    const stock2 = new Map([
      ["a", new Map([["A", 0]])],
      ["b", new Map([["A", 1]])],
    ]);
    const d2 = decideRouting({ order, warehouses: [a, b], stockByWarehouseSku: stock2 });
    assert.equal(d2.warehouseId, "a");
    assert.equal(d2.reason, "country_priority_no_stock");
  });

  it("faller tilbake til default-lager når ingen betjener landet", () => {
    const se = wh({ id: "se", priority: 10, servesCountries: ["SE"] });
    const def = wh({ id: "def", priority: 200, servesCountries: ["DK"], isDefault: true });
    const d = decideRouting({
      order: { ...order, countryCode: "FR" },
      warehouses: [se, def],
      stockByWarehouseSku: new Map(),
    });
    assert.equal(d.warehouseId, "def");
    assert.equal(d.reason, "default_fallback");
  });

  it("postnummer-prefiks løfter matchende lager foran lavere priority", () => {
    // Oslo-lager har postnummer-prefix '0' men dårligere priority enn det
    // generelle NO-lageret. Postnummer 0150 (Oslo) skal likevel rute til Oslo.
    const oslo = wh({ id: "oslo", priority: 100, servesCountries: ["NO"], servesPostalPrefixes: ["0", "1"] });
    const general = wh({ id: "gen", priority: 10, servesCountries: ["NO"] });
    const stock = new Map([
      ["oslo", new Map([["A", 10]])],
      ["gen", new Map([["A", 10]])],
    ]);
    const d = decideRouting({
      order: { ...order, postalCode: "0150" },
      warehouses: [oslo, general],
      stockByWarehouseSku: stock,
    });
    assert.equal(d.warehouseId, "oslo");
  });

  it("postnummer-prefiks-mismatch ekskluderer lager med prefix-config", () => {
    // Oslo-lager har prefix '0', kunde i 5000 (Bergen). Oslo skal ikke velges
    // selv om priority er bedre — fall back til generelt NO-lager.
    const oslo = wh({ id: "oslo", priority: 10, servesCountries: ["NO"], servesPostalPrefixes: ["0"] });
    const general = wh({ id: "gen", priority: 100, servesCountries: ["NO"] });
    const stock = new Map([
      ["oslo", new Map([["A", 10]])],
      ["gen", new Map([["A", 10]])],
    ]);
    const d = decideRouting({
      order: { ...order, postalCode: "5000" },
      warehouses: [oslo, general],
      stockByWarehouseSku: stock,
    });
    assert.equal(d.warehouseId, "gen");
  });

  it("er deterministisk ved like priority (id ASC)", () => {
    const a = wh({ id: "a-id", priority: 10, servesCountries: ["NO"] });
    const b = wh({ id: "b-id", priority: 10, servesCountries: ["NO"] });
    const stock = new Map([
      ["a-id", new Map([["A", 10]])],
      ["b-id", new Map([["A", 10]])],
    ]);
    const d = decideRouting({ order, warehouses: [b, a], stockByWarehouseSku: stock });
    assert.equal(d.warehouseId, "a-id");
  });
});
