// Task #2375 — Tester for unified pris-resolver.
// Bruker node:test (matcher resten av profit-engine-suiten). Vi tester
// både feature-flag-helpere og resolver-presedens via mock av db-queryen
// — ingen reell DB-tilkobling, vi stubber drizzle-`select`-kjeden så
// testen kan kjøre uten DATABASE_URL.
import { test } from "node:test";
import { strict as assert } from "node:assert";

import { db } from "../../db";
import {
  unifiedPriceLists,
  unifiedPriceListItems,
  unifiedPriceListAssignments,
  contractPricingAgreements,
} from "@shared/schema";
import { isUnifiedPricingEnabled, resolveUnifiedPrice } from "./price-resolver";

// ----- Feature-flag-helpere -----

test("isUnifiedPricingEnabled: default off", () => {
  const orig = process.env.UNIFIED_PRICING_ENABLED;
  delete process.env.UNIFIED_PRICING_ENABLED;
  assert.equal(isUnifiedPricingEnabled(), false);
  if (orig !== undefined) process.env.UNIFIED_PRICING_ENABLED = orig;
});

test("isUnifiedPricingEnabled: '1' = on", () => {
  const orig = process.env.UNIFIED_PRICING_ENABLED;
  process.env.UNIFIED_PRICING_ENABLED = "1";
  assert.equal(isUnifiedPricingEnabled(), true);
  if (orig === undefined) delete process.env.UNIFIED_PRICING_ENABLED;
  else process.env.UNIFIED_PRICING_ENABLED = orig;
});

test("isUnifiedPricingEnabled: 'true' = on", () => {
  const orig = process.env.UNIFIED_PRICING_ENABLED;
  process.env.UNIFIED_PRICING_ENABLED = "true";
  assert.equal(isUnifiedPricingEnabled(), true);
  if (orig === undefined) delete process.env.UNIFIED_PRICING_ENABLED;
  else process.env.UNIFIED_PRICING_ENABLED = orig;
});

test("isUnifiedPricingEnabled: 'false' = off", () => {
  const orig = process.env.UNIFIED_PRICING_ENABLED;
  process.env.UNIFIED_PRICING_ENABLED = "false";
  assert.equal(isUnifiedPricingEnabled(), false);
  if (orig === undefined) delete process.env.UNIFIED_PRICING_ENABLED;
  else process.env.UNIFIED_PRICING_ENABLED = orig;
});

// ----- Resolver-presedens med stub-DB -----
//
// Stubber `db.select` slik at hver kall returnerer en kjede (.from().where()
// .innerJoin().where()) som ender i et array vi kontrollerer pr. test.
// Rekkefølgen matcher resolveUnifiedPrice: 1) contracts, 2) assignments
// joinet med lists, 3) items.

interface ListRow {
  id: string;
  tenantId: string | null;
  organizationId: string | null;
  brandId: string | null;
  currency: string;
  channel: string;
  priority: number;
  defaultDiscountPct: number;
  effectiveFrom: Date | null;
  effectiveTo: Date | null;
  active: boolean;
}
interface AssignmentRow {
  id: string;
  priceListId: string;
  customerId: string | null;
  businessAccountId: string | null;
  segmentKey: string | null;
  orgNumber: string | null;
  priority: number;
  effectiveFrom: Date | null;
  effectiveTo: Date | null;
}
interface ItemRow {
  id: string;
  priceListId: string;
  productId: string | null;
  variantId: string | null;
  productSlug: string | null;
  sku: string | null;
  productName: string | null;
  priceOre: number;
  minQuantity: number;
  fulfillmentMethod: string;
  cycleIndexMin: number | null;
  cycleIndexMax: number | null;
  effectiveFrom: Date | null;
  effectiveTo: Date | null;
}

interface MockState {
  contracts: unknown[];
  joinedRows: { assignment: AssignmentRow; list: ListRow }[];
  items: ItemRow[];
}

function defaultList(over: Partial<ListRow> = {}): ListRow {
  return {
    id: "L1",
    tenantId: "T1",
    organizationId: null,
    brandId: null,
    currency: "NOK",
    channel: "all",
    priority: 100,
    defaultDiscountPct: 0,
    effectiveFrom: null,
    effectiveTo: null,
    active: true,
    ...over,
  };
}
function defaultAssignment(over: Partial<AssignmentRow> = {}): AssignmentRow {
  return {
    id: "A1",
    priceListId: "L1",
    customerId: null,
    businessAccountId: null,
    segmentKey: null,
    orgNumber: null,
    priority: 100,
    effectiveFrom: null,
    effectiveTo: null,
    ...over,
  };
}
function defaultItem(over: Partial<ItemRow> = {}): ItemRow {
  return {
    id: "I1",
    priceListId: "L1",
    productId: "P1",
    variantId: null,
    productSlug: null,
    sku: null,
    productName: null,
    priceOre: 10000,
    minQuantity: 1,
    fulfillmentMethod: "all",
    cycleIndexMin: null,
    cycleIndexMax: null,
    effectiveFrom: null,
    effectiveTo: null,
    ...over,
  };
}

function installDbMock(state: MockState): () => void {
  // `db.select(...)` returnerer en chainable thenable. Vi sniffer hvilken
  // tabell `from(...)` mottar og bestemmer datasettet utfra det — ikke en
  // fragil call-counter (resolverens db-kall-rekkefølge varierer pr. path).
  const original = db.select.bind(db);
  // @ts-expect-error mock signatur (overstyrer bevisst i test).
  db.select = (..._args: unknown[]) => {
    const chain: Record<string, unknown> = {};
    let dataset: unknown[] = [];
    chain.from = (table: unknown) => {
      if (table === contractPricingAgreements) dataset = state.contracts;
      else if (table === unifiedPriceListAssignments) dataset = state.joinedRows;
      else if (table === unifiedPriceListItems) dataset = state.items;
      else if (table === unifiedPriceLists) dataset = state.joinedRows.map((r) => r.list);
      else dataset = [];
      return chain;
    };
    chain.where = () => chain;
    chain.innerJoin = () => chain;
    chain.orderBy = () => chain;
    chain.limit = () => chain;
    (chain as { then: (resolve: (v: unknown) => void) => void }).then =
      (resolve: (v: unknown) => void) => resolve(dataset);
    return chain;
  };
  return () => { db.select = original; };
}

test("resolveUnifiedPrice: returnerer null når ingen identifikator gitt", async () => {
  const restore = installDbMock({ contracts: [], joinedRows: [], items: [] });
  try {
    const r = await resolveUnifiedPrice({
      tenantId: "T1",
      productId: "P1",
      quantity: 1,
      channel: "b2c",
      skipPricingRules: true,
    });
    assert.equal(r, null);
  } finally {
    restore();
  }
});

test("resolveUnifiedPrice: assignment-eligible liste + linje-match returnerer pris", async () => {
  const list = defaultList({ id: "L1" });
  const assignment = defaultAssignment({ priceListId: "L1", customerId: "C1" });
  const item = defaultItem({ priceListId: "L1", productId: "P1", priceOre: 9900, minQuantity: 1 });
  const restore = installDbMock({ contracts: [], joinedRows: [{ assignment, list }], items: [item] });
  try {
    const r = await resolveUnifiedPrice({
      tenantId: "T1",
      productId: "P1",
      quantity: 1,
      channel: "b2c",
      customerId: "C1",
      skipPricingRules: true,
    });
    assert.ok(r);
    assert.equal(r.priceOre, 9900);
    assert.equal(r.source, "unified_list_item");
    assert.equal(r.priceListId, "L1");
  } finally {
    restore();
  }
});

test("resolveUnifiedPrice: velger høyeste matchende minQuantity (volum-trapp)", async () => {
  const list = defaultList();
  const assignment = defaultAssignment({ customerId: "C1" });
  const items = [
    defaultItem({ id: "I1", priceOre: 10000, minQuantity: 1 }),
    defaultItem({ id: "I5", priceOre: 8000, minQuantity: 5 }),
    defaultItem({ id: "I10", priceOre: 7000, minQuantity: 10 }),
  ];
  const restore = installDbMock({ contracts: [], joinedRows: [{ assignment, list }], items });
  try {
    const r = await resolveUnifiedPrice({
      tenantId: "T1", productId: "P1", quantity: 7, channel: "b2c", customerId: "C1", skipPricingRules: true,
    });
    assert.equal(r?.priceOre, 8000, "qty=7 skal treffe minQty=5-trinnet, ikke =1");
    assert.equal(r?.minQuantity, 5);
  } finally {
    restore();
  }
});

test("resolveUnifiedPrice: variant-eksakt match vinner over generisk", async () => {
  const list = defaultList();
  const assignment = defaultAssignment({ customerId: "C1" });
  const items = [
    defaultItem({ id: "Igen", variantId: null, priceOre: 10000 }),
    defaultItem({ id: "Ivar", variantId: "V9", priceOre: 8500 }),
  ];
  const restore = installDbMock({ contracts: [], joinedRows: [{ assignment, list }], items });
  try {
    const r = await resolveUnifiedPrice({
      tenantId: "T1", productId: "P1", variantId: "V9", quantity: 1, channel: "b2c",
      customerId: "C1", skipPricingRules: true,
    });
    assert.equal(r?.priceOre, 8500, "variant-eksakt skal vinne");
    assert.equal(r?.itemId, "Ivar");
  } finally {
    restore();
  }
});

test("resolveUnifiedPrice: assignment.priority lavere vinner over annen liste", async () => {
  const listA = defaultList({ id: "LA", priority: 100 });
  const listB = defaultList({ id: "LB", priority: 100 });
  // To assignments — A med priority 1 vinner.
  const aA = defaultAssignment({ id: "AA", priceListId: "LA", customerId: "C1", priority: 1 });
  const aB = defaultAssignment({ id: "AB", priceListId: "LB", customerId: "C1", priority: 50 });
  const items = [
    defaultItem({ id: "IA", priceListId: "LA", priceOre: 9000 }),
    defaultItem({ id: "IB", priceListId: "LB", priceOre: 5000 }),
  ];
  const restore = installDbMock({
    contracts: [],
    joinedRows: [{ assignment: aB, list: listB }, { assignment: aA, list: listA }],
    items,
  });
  try {
    const r = await resolveUnifiedPrice({
      tenantId: "T1", productId: "P1", quantity: 1, channel: "b2c", customerId: "C1", skipPricingRules: true,
    });
    assert.equal(r?.priceListId, "LA");
    assert.equal(r?.priceOre, 9000);
  } finally {
    restore();
  }
});

test("resolveUnifiedPrice: default_discount_pct fallback brukes når ingen linje matcher", async () => {
  const list = defaultList({ defaultDiscountPct: 10 });
  const assignment = defaultAssignment({ customerId: "C1" });
  const restore = installDbMock({ contracts: [], joinedRows: [{ assignment, list }], items: [] });
  try {
    const r = await resolveUnifiedPrice({
      tenantId: "T1", productId: "P1", quantity: 1, channel: "b2c", customerId: "C1",
      productBasePriceOre: 20000, skipPricingRules: true,
    });
    assert.equal(r?.source, "unified_list_default_discount");
    assert.equal(r?.priceOre, 18000);
    assert.equal(r?.defaultDiscountPct, 10);
  } finally {
    restore();
  }
});

test("resolveUnifiedPrice: fail-closed på org-scope når input mangler organizationId", async () => {
  // Listen er org-scopet til ORG-A. Kalleren oppgir IKKE organizationId
  // (potensielt utilsiktet bruk). Listen MÅ avvises.
  const list = defaultList({ organizationId: "ORG-A" });
  const assignment = defaultAssignment({ customerId: "C1" });
  const restore = installDbMock({
    contracts: [],
    joinedRows: [{ assignment, list }],
    items: [defaultItem({ priceOre: 5000 })],
  });
  try {
    const r = await resolveUnifiedPrice({
      tenantId: "T1", productId: "P1", quantity: 1, channel: "b2c", customerId: "C1", skipPricingRules: true,
      // organizationId bevisst utelatt
    });
    assert.equal(r, null, "org-scopet liste skal IKKE matche når input mangler organizationId");
  } finally {
    restore();
  }
});

test("resolveUnifiedPrice: fail-closed på org-scope ved feil organizationId", async () => {
  const list = defaultList({ organizationId: "ORG-A" });
  const assignment = defaultAssignment({ customerId: "C1" });
  const restore = installDbMock({
    contracts: [],
    joinedRows: [{ assignment, list }],
    items: [defaultItem({ priceOre: 5000 })],
  });
  try {
    const r = await resolveUnifiedPrice({
      tenantId: "T1", organizationId: "ORG-OTHER", productId: "P1", quantity: 1, channel: "b2c",
      customerId: "C1", skipPricingRules: true,
    });
    assert.equal(r, null);
  } finally {
    restore();
  }
});

test("resolveUnifiedPrice: org-scope matcher når organizationId er likt", async () => {
  const list = defaultList({ organizationId: "ORG-A" });
  const assignment = defaultAssignment({ customerId: "C1" });
  const restore = installDbMock({
    contracts: [],
    joinedRows: [{ assignment, list }],
    items: [defaultItem({ priceOre: 5000 })],
  });
  try {
    const r = await resolveUnifiedPrice({
      tenantId: "T1", organizationId: "ORG-A", productId: "P1", quantity: 1, channel: "b2c",
      customerId: "C1", skipPricingRules: true,
    });
    assert.equal(r?.priceOre, 5000);
  } finally {
    restore();
  }
});

test("resolveUnifiedPrice: channel-filter — b2c-input matcher ikke b2b-liste", async () => {
  const list = defaultList({ channel: "b2b" });
  const assignment = defaultAssignment({ customerId: "C1" });
  const restore = installDbMock({
    contracts: [],
    joinedRows: [{ assignment, list }],
    items: [defaultItem({ priceOre: 5000 })],
  });
  try {
    const r = await resolveUnifiedPrice({
      tenantId: "T1", productId: "P1", quantity: 1, channel: "b2c", customerId: "C1", skipPricingRules: true,
    });
    assert.equal(r, null);
  } finally {
    restore();
  }
});

test("resolveUnifiedPrice: cycle-index-filter — cycle 1 matcher ikke item som krever cycle>=2", async () => {
  const list = defaultList({ channel: "subscription" });
  const assignment = defaultAssignment({ customerId: "C1" });
  const item = defaultItem({ priceOre: 5000, cycleIndexMin: 2 });
  const restore = installDbMock({ contracts: [], joinedRows: [{ assignment, list }], items: [item] });
  try {
    const r = await resolveUnifiedPrice({
      tenantId: "T1", productId: "P1", quantity: 1, channel: "subscription", cycleIndex: 1,
      customerId: "C1", skipPricingRules: true,
    });
    assert.equal(r, null, "cycleIndex=1 < min=2 skal IKKE matche");
  } finally {
    restore();
  }
});

test("resolveUnifiedPrice: cycle-index-filter — cycle 3 matcher item som krever cycle>=2", async () => {
  const list = defaultList({ channel: "subscription" });
  const assignment = defaultAssignment({ customerId: "C1" });
  const item = defaultItem({ priceOre: 5000, cycleIndexMin: 2 });
  const restore = installDbMock({ contracts: [], joinedRows: [{ assignment, list }], items: [item] });
  try {
    const r = await resolveUnifiedPrice({
      tenantId: "T1", productId: "P1", quantity: 1, channel: "subscription", cycleIndex: 3,
      customerId: "C1", skipPricingRules: true,
    });
    assert.equal(r?.priceOre, 5000);
  } finally {
    restore();
  }
});

test("resolveUnifiedPrice: fulfillment-eksakt linje vinner over 'all' uavhengig av rekkefølge", async () => {
  const list = defaultList({ channel: "b2b" });
  const assignment = defaultAssignment({ customerId: "C1" });
  // To linjer for samme produkt+qty: én generisk ('all') og én eksakt
  // ('threepl'). Vi setter den generiske FØRST i arrayen for å bevise at
  // utvelgelsen ikke avhenger av DB-rekkefølge.
  const items = [
    defaultItem({ id: "Igen", priceOre: 10000, fulfillmentMethod: "all" }),
    defaultItem({ id: "I3pl", priceOre: 8500, fulfillmentMethod: "threepl" }),
  ];
  const restore = installDbMock({ contracts: [], joinedRows: [{ assignment, list }], items });
  try {
    const r = await resolveUnifiedPrice({
      tenantId: "T1", productId: "P1", quantity: 1, channel: "b2b",
      fulfillmentMethod: "threepl", customerId: "C1", skipPricingRules: true,
    });
    assert.equal(r?.itemId, "I3pl", "fulfillment-eksakt skal vinne over 'all'");
    assert.equal(r?.priceOre, 8500);
  } finally {
    restore();
  }
});

test("resolveUnifiedPrice: cycle-eksplisitt linje vinner over generisk uten cycle-vindu", async () => {
  const list = defaultList({ channel: "subscription" });
  const assignment = defaultAssignment({ customerId: "C1" });
  const items = [
    defaultItem({ id: "Igen", priceOre: 10000 }),
    defaultItem({ id: "Icyc", priceOre: 8000, cycleIndexMin: 1, cycleIndexMax: 5 }),
  ];
  const restore = installDbMock({ contracts: [], joinedRows: [{ assignment, list }], items });
  try {
    const r = await resolveUnifiedPrice({
      tenantId: "T1", productId: "P1", quantity: 1, channel: "subscription", cycleIndex: 2,
      customerId: "C1", skipPricingRules: true,
    });
    assert.equal(r?.itemId, "Icyc", "cycle-eksplisitt skal vinne over uten cycle-vindu");
    assert.equal(r?.priceOre, 8000);
  } finally {
    restore();
  }
});

test("resolveUnifiedPrice: wholesale_cross_org-channel matcher liste på samme channel (ingen remap)", async () => {
  // Tidligere ble wholesale_cross_org remappet til b2b ved pricing-rules,
  // og fulfillment "threepl" til "3pl". Nå sendes begge gjennom uendret.
  // Denne testen bekrefter end-to-end at en wholesale_cross_org-liste
  // matcher input av samme channel.
  const list = defaultList({ channel: "wholesale_cross_org" });
  const assignment = defaultAssignment({ customerId: "C1" });
  const item = defaultItem({ priceOre: 6500, fulfillmentMethod: "threepl" });
  const restore = installDbMock({ contracts: [], joinedRows: [{ assignment, list }], items: [item] });
  try {
    const r = await resolveUnifiedPrice({
      tenantId: "T1", productId: "P1", quantity: 1, channel: "wholesale_cross_org",
      fulfillmentMethod: "threepl", customerId: "C1", skipPricingRules: true,
    });
    assert.equal(r?.priceOre, 6500);
    assert.equal(r?.priceListId, "L1");
  } finally {
    restore();
  }
});

test("resolveUnifiedPrice: kontrakt vinner over assignment-liste", async () => {
  const list = defaultList();
  const assignment = defaultAssignment({ businessAccountId: "BA1" });
  const item = defaultItem({ priceOre: 9000 });
  // Stub kontrakt: aktiv, dekker P1, tier minVolume=1 → 7000 ore.
  const contract = {
    id: "CON1",
    tenantId: "T1",
    businessAccountId: "BA1",
    productId: "P1",
    variantId: null,
    status: "active",
    validFrom: null,
    validTo: null,
    tiers: [{ minVolume: 1, priceOre: 7000 }],
  };
  const restore = installDbMock({
    contracts: [contract],
    joinedRows: [{ assignment, list }],
    items: [item],
  });
  try {
    const r = await resolveUnifiedPrice({
      tenantId: "T1", productId: "P1", quantity: 1, channel: "b2b",
      businessAccountId: "BA1", skipPricingRules: true,
    });
    assert.equal(r?.source, "contract");
    assert.equal(r?.priceOre, 7000);
    assert.equal(r?.contractId, "CON1");
  } finally {
    restore();
  }
});
