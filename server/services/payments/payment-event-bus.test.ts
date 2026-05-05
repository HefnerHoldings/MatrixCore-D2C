// Task #1083 — Unit-tester for payment-event-bus.

import { test } from "node:test";
import assert from "node:assert/strict";
import { paymentEventBus } from "./payment-event-bus";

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
