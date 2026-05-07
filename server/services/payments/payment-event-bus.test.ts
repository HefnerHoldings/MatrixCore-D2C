// Task #1083 — Unit-tester for payment-event-bus.
// Task #1206 — Cross-instans-leveranse via delt transport.

import { test } from "node:test";
import assert from "node:assert/strict";
import { paymentEventBus, PaymentEventBus } from "./payment-event-bus";
import { _createInMemoryTransportForTests } from "../../cache/shared-cache";

test("waitFor returnerer publish-event på samme orderId", async () => {
  paymentEventBus.__resetForTests();
  const orderId = `o_${Date.now()}_a`;
  const waiter = paymentEventBus.waitFor(orderId, 1000);
  setTimeout(() => paymentEventBus.publish({ orderId, status: "succeeded", provider: "vipps" }), 10);
  const ev = await waiter;
  assert.ok(ev);
  assert.equal(ev?.orderId, orderId);
  assert.equal(ev?.status, "succeeded");
  assert.equal(ev?.isTerminal, true);
});

test("waitFor returnerer null ved timeout", async () => {
  paymentEventBus.__resetForTests();
  const ev = await paymentEventBus.waitFor("never_published", 30);
  assert.equal(ev, null);
});

test("waitFor leverer umiddelbart hvis terminal-event allerede har skjedd", async () => {
  paymentEventBus.__resetForTests();
  const orderId = `o_${Date.now()}_b`;
  paymentEventBus.publish({ orderId, status: "succeeded", provider: "stripe" });
  const start = Date.now();
  const ev = await paymentEventBus.waitFor(orderId, 5000);
  const elapsed = Date.now() - start;
  assert.ok(ev);
  assert.equal(ev?.status, "succeeded");
  assert.ok(elapsed < 50, `forventet umiddelbart svar, brukte ${elapsed}ms`);
});

test("waitFor isolerer per orderId — annen ordre vekker ikke", async () => {
  paymentEventBus.__resetForTests();
  const orderId = `o_${Date.now()}_c`;
  const otherId = `o_${Date.now()}_d`;
  const waiter = paymentEventBus.waitFor(orderId, 80);
  paymentEventBus.publish({ orderId: otherId, status: "succeeded", provider: "vipps" });
  const ev = await waiter;
  assert.equal(ev, null);
});

test("ikke-terminal status (f.eks. requires_action) buffres ikke som recent", async () => {
  paymentEventBus.__resetForTests();
  const orderId = `o_${Date.now()}_e`;
  paymentEventBus.publish({ orderId, status: "requires_action", provider: "vipps" });
  const ev = await paymentEventBus.waitFor(orderId, 30);
  assert.equal(ev, null);
});

test("cross-instans: webhook på node A vekker waitFor på node B via delt transport", async () => {
  // Simuler to app-instanser ved å lage to PaymentEventBus-er som
  // deler samme in-memory transport (samme rolle som Postgres
  // LISTEN/NOTIFY har i prod).
  const sharedTransport = _createInMemoryTransportForTests();
  const nodeA = new PaymentEventBus();
  const nodeB = new PaymentEventBus();
  nodeA.__setTransportForTests(sharedTransport);
  nodeB.__setTransportForTests(sharedTransport);

  const orderId = `o_${Date.now()}_xnode`;
  const start = Date.now();
  const waiter = nodeB.waitFor(orderId, 1000);
  // Webhook lander på node A (publish), men agenten venter på node B.
  setTimeout(() => nodeA.publish({ orderId, status: "succeeded", provider: "stripe" }), 10);
  const ev = await waiter;
  const elapsed = Date.now() - start;
  assert.ok(ev, "node B skal vekkes av node A sin publish");
  assert.equal(ev?.status, "succeeded");
  assert.ok(elapsed < 200, `forventet rask leveranse, brukte ${elapsed}ms`);
});

test("cross-instans: publisherens egen waitFor får fortsatt lokal fast-path-leveranse", async () => {
  const sharedTransport = _createInMemoryTransportForTests();
  const nodeA = new PaymentEventBus();
  const nodeB = new PaymentEventBus();
  nodeA.__setTransportForTests(sharedTransport);
  nodeB.__setTransportForTests(sharedTransport);

  const orderId = `o_${Date.now()}_local`;
  const waiter = nodeA.waitFor(orderId, 1000);
  setTimeout(() => nodeA.publish({ orderId, status: "succeeded", provider: "vipps" }), 5);
  const ev = await waiter;
  assert.ok(ev);
  assert.equal(ev?.status, "succeeded");
});
