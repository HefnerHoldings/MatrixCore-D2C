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
  expandBundlesInAggregate,
  validatePOReceiptLines,
  canTransitionPO,
  canTransitionTransfer,
  findInsufficientStock,
  type BundleDefinition,
  type POLineState,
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

// ---------------------------------------------------------------------------
// expandBundlesInAggregate — Task #450 bundle-ekspandering
// ---------------------------------------------------------------------------

test("expandBundles: ingen bundles definert = uendret Map", () => {
  const input = new Map([["SKU-1", 2], ["SKU-2", 3]]);
  const out = expandBundlesInAggregate(input, []);
  assert.equal(out.size, 2);
  assert.equal(out.get("SKU-1"), 2);
  assert.equal(out.get("SKU-2"), 3);
});

test("expandBundles: bundle erstattes med komponenter * antall", () => {
  const bundles: BundleDefinition[] = [
    {
      bundleSku: "BUNDLE-A",
      components: [
        { sku: "COMP-1", quantity: 2 },
        { sku: "COMP-2", quantity: 1 },
      ],
    },
  ];
  const input = new Map([["BUNDLE-A", 3]]);
  const out = expandBundlesInAggregate(input, bundles);
  assert.equal(out.has("BUNDLE-A"), false);
  assert.equal(out.get("COMP-1"), 6);
  assert.equal(out.get("COMP-2"), 3);
});

test("expandBundles: bundle + standalone-SKU på samme komponent slås sammen", () => {
  const bundles: BundleDefinition[] = [
    { bundleSku: "BUNDLE-A", components: [{ sku: "COMP-1", quantity: 2 }] },
  ];
  const input = new Map([["BUNDLE-A", 1], ["COMP-1", 5]]);
  const out = expandBundlesInAggregate(input, bundles);
  assert.equal(out.get("COMP-1"), 7);
});

test("expandBundles: SKU som ikke er bundle passerer urørt", () => {
  const bundles: BundleDefinition[] = [
    { bundleSku: "BUNDLE-X", components: [{ sku: "COMP-X", quantity: 1 }] },
  ];
  const input = new Map([["SKU-PLAIN", 4]]);
  const out = expandBundlesInAggregate(input, bundles);
  assert.equal(out.get("SKU-PLAIN"), 4);
  assert.equal(out.has("COMP-X"), false);
});

// ---------------------------------------------------------------------------
// validatePOReceiptLines — beskytter mot phantom-mottak
// ---------------------------------------------------------------------------

const baseDbLines: POLineState[] = [
  { id: "line-a", sku: "SKU-A", quantity: 10, receivedQuantity: 0 },
  { id: "line-b", sku: "SKU-B", quantity: 5, receivedQuantity: 2 },
];

test("validatePOReceiptLines: godkjenner gyldig delvis mottak", () => {
  const r = validatePOReceiptLines(baseDbLines, [
    { lineId: "line-a", sku: "SKU-A", quantity: 4 },
    { lineId: "line-b", sku: "SKU-B", quantity: 3 },
  ]);
  assert.equal(r.ok, true);
  if (r.ok) assert.equal(r.lines.length, 2);
});

test("validatePOReceiptLines: avviser lineId som ikke tilhører PO-en", () => {
  const r = validatePOReceiptLines(baseDbLines, [
    { lineId: "line-fra-annen-po", sku: "SKU-A", quantity: 1 },
  ]);
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.reason, /^line_not_in_po:/);
});

test("validatePOReceiptLines: avviser SKU-mismatch (klient lyver om hva linjen er)", () => {
  const r = validatePOReceiptLines(baseDbLines, [
    { lineId: "line-a", sku: "SKU-X", quantity: 1 },
  ]);
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.reason, /^sku_mismatch:/);
});

test("validatePOReceiptLines: avviser over-mottak utover gjenstående mengde", () => {
  // line-b har quantity=5, receivedQuantity=2 → remaining=3.
  const r = validatePOReceiptLines(baseDbLines, [
    { lineId: "line-b", sku: "SKU-B", quantity: 4 },
  ]);
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.reason, /^over_receive:line-b:4>3/);
});

test("validatePOReceiptLines: avviser negativ mengde", () => {
  const r = validatePOReceiptLines(baseDbLines, [
    { lineId: "line-a", sku: "SKU-A", quantity: -1 },
  ]);
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.reason, /^negative_quantity:/);
});

// ---------------------------------------------------------------------------
// canTransitionPO — lifecycle-guards
// ---------------------------------------------------------------------------

test("canTransitionPO: send er kun lovlig fra draft", () => {
  assert.equal(canTransitionPO("draft", "send"), true);
  assert.equal(canTransitionPO("sent", "send"), false);
  assert.equal(canTransitionPO("partially_received", "send"), false);
  assert.equal(canTransitionPO("received", "send"), false);
  assert.equal(canTransitionPO("cancelled", "send"), false);
});

test("canTransitionPO: cancel kun fra draft eller sent — ikke etter mottak", () => {
  assert.equal(canTransitionPO("draft", "cancel"), true);
  assert.equal(canTransitionPO("sent", "cancel"), true);
  assert.equal(canTransitionPO("partially_received", "cancel"), false);
  assert.equal(canTransitionPO("received", "cancel"), false);
  assert.equal(canTransitionPO("cancelled", "cancel"), false);
});

test("canTransitionPO: receive kun fra sent eller partially_received", () => {
  assert.equal(canTransitionPO("draft", "receive"), false);
  assert.equal(canTransitionPO("sent", "receive"), true);
  assert.equal(canTransitionPO("partially_received", "receive"), true);
  assert.equal(canTransitionPO("received", "receive"), false);
  assert.equal(canTransitionPO("cancelled", "receive"), false);
});

// ---------------------------------------------------------------------------
// canTransitionTransfer — lifecycle-guards
// ---------------------------------------------------------------------------

test("canTransitionTransfer: ship kun fra draft, receive kun fra in_transit", () => {
  assert.equal(canTransitionTransfer("draft", "ship"), true);
  assert.equal(canTransitionTransfer("in_transit", "ship"), false);
  assert.equal(canTransitionTransfer("in_transit", "receive"), true);
  assert.equal(canTransitionTransfer("draft", "receive"), false);
  assert.equal(canTransitionTransfer("received", "receive"), false);
});

test("canTransitionTransfer: cancel kun fra draft eller in_transit", () => {
  assert.equal(canTransitionTransfer("draft", "cancel"), true);
  assert.equal(canTransitionTransfer("in_transit", "cancel"), true);
  assert.equal(canTransitionTransfer("received", "cancel"), false);
  assert.equal(canTransitionTransfer("cancelled", "cancel"), false);
});

// ---------------------------------------------------------------------------
// findInsufficientStock — stock-conservation før shipping
// ---------------------------------------------------------------------------

test("findInsufficientStock: tom liste når alle linjer har dekning", () => {
  const lines = [
    { sku: "SKU-A", quantity: 3 },
    { sku: "SKU-B", quantity: 2 },
  ];
  const have = new Map([["SKU-A", 5], ["SKU-B", 2]]);
  assert.deepEqual(findInsufficientStock(lines, have), []);
});

test("findInsufficientStock: rapporterer ALLE manglende linjer (ikke bare første)", () => {
  const lines = [
    { sku: "SKU-A", quantity: 10 },
    { sku: "SKU-B", quantity: 7 },
    { sku: "SKU-C", quantity: 1 },
  ];
  const have = new Map([["SKU-A", 4], ["SKU-B", 7], ["SKU-C", 0]]);
  const out = findInsufficientStock(lines, have);
  assert.equal(out.length, 2);
  assert.deepEqual(out[0], { sku: "SKU-A", needed: 10, available: 4 });
  assert.deepEqual(out[1], { sku: "SKU-C", needed: 1, available: 0 });
});

test("findInsufficientStock: SKU uten oppslag behandles som 0 tilgjengelig", () => {
  const lines = [{ sku: "SKU-NEW", quantity: 1 }];
  const have = new Map<string, number>();
  const out = findInsufficientStock(lines, have);
  assert.equal(out.length, 1);
  assert.equal(out[0].available, 0);
});

// ---------------------------------------------------------------------------
// Aggregations-bugs som code-review #2 fant — duplicate lineId / SKU
// ---------------------------------------------------------------------------

test("validatePOReceiptLines: dupliserte lineId-oppføringer summeres før sjekk", () => {
  // line-a: quantity=10, receivedQuantity=0 → remaining=10. Klient sender
  // 6 + 5 = 11 i to oppføringer; må avvises som over_receive, ikke sluppet
  // gjennom som to "lovlige" enkeltoppføringer.
  const r = validatePOReceiptLines(baseDbLines, [
    { lineId: "line-a", sku: "SKU-A", quantity: 6 },
    { lineId: "line-a", sku: "SKU-A", quantity: 5 },
  ]);
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.reason, /^over_receive:line-a:11>10/);
});

test("validatePOReceiptLines: dupliserte lineId med ulik SKU avvises som payload-konflikt", () => {
  const r = validatePOReceiptLines(baseDbLines, [
    { lineId: "line-a", sku: "SKU-A", quantity: 1 },
    { lineId: "line-a", sku: "SKU-X", quantity: 1 },
  ]);
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.reason, /^duplicate_line_sku_conflict:line-a/);
});

test("validatePOReceiptLines: dupliserte lineId som summer til lovlig mengde aksepteres som én bokføring", () => {
  // 4 + 3 = 7 ≤ remaining=10. Skal slippes gjennom, men deduplisert til
  // én linje med quantity=7 — ellers ville stock blitt bokført to ganger.
  const r = validatePOReceiptLines(baseDbLines, [
    { lineId: "line-a", sku: "SKU-A", quantity: 4 },
    { lineId: "line-a", sku: "SKU-A", quantity: 3 },
  ]);
  assert.equal(r.ok, true);
  if (r.ok) {
    assert.equal(r.lines.length, 1);
    assert.equal(r.lines[0].quantity, 7);
  }
});

test("findInsufficientStock: dupliserte SKU-linjer summeres før sjekk mot tilgjengelig", () => {
  // To linjer à 3 stk av samme SKU mot available=4 → sum=6 > 4, må feile.
  // Tidligere bug: hver linje sjekket isolert (3 ≤ 4), slapp gjennom og
  // shippet 6 stk fra fra-lager (klampet til 0) men 6 stk dukket opp på
  // mottak — phantom inventory.
  const lines = [
    { sku: "SKU-A", quantity: 3 },
    { sku: "SKU-A", quantity: 3 },
  ];
  const have = new Map([["SKU-A", 4]]);
  const out = findInsufficientStock(lines, have);
  assert.equal(out.length, 1);
  assert.deepEqual(out[0], { sku: "SKU-A", needed: 6, available: 4 });
});
