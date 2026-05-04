// Task #822 — Unit-tester for BNPL-stien.
//   1) Vipps Senere-adapteren returnerer 501 fra alle PSP-metoder.
//   2) Klarna sender korrekt `allowed_payment_methods` derivert fra
//      `enabledProducts` (per-front) ved createCheckoutSession.

import { test } from "node:test";
import { strict as assert } from "node:assert";
import { VippsSenereAdapter } from "./vipps-senere-adapter";
import { PaymentProviderError } from "./payment-provider";

test("vipps_senere — createPaymentIntent kaster 501", async () => {
  const a = new VippsSenereAdapter({ frontId: "f1", providerAccountId: "acc1", mode: "test" });
  await assert.rejects(
    () => a.createPaymentIntent({
      orderId: "o1", amount: 1000, currency: "NOK",
      successUrl: "https://x", cancelUrl: "https://y", metadata: {},
    } as never),
    (err: unknown) => {
      assert.ok(err instanceof PaymentProviderError, "skal være PaymentProviderError");
      assert.equal((err as PaymentProviderError).httpStatus, 501);
      return true;
    },
  );
});

test("vipps_senere — createCheckoutSession kaster 501", async () => {
  const a = new VippsSenereAdapter({ frontId: null, providerAccountId: "acc", mode: "live" });
  await assert.rejects(
    () => a.createCheckoutSession({} as never),
    (err: unknown) => err instanceof PaymentProviderError && (err as PaymentProviderError).httpStatus === 501,
  );
});

test("vipps_senere — refund kaster 501", async () => {
  const a = new VippsSenereAdapter({ frontId: null, providerAccountId: "acc", mode: "test" });
  await assert.rejects(
    () => a.refund({} as never),
    (err: unknown) => err instanceof PaymentProviderError && (err as PaymentProviderError).httpStatus === 501,
  );
});

test("klarna — allowed_payment_methods reflekterer enabledProducts", async () => {
  // Stub global fetch for å fange Klarna-bodyen.
  const original = globalThis.fetch;
  let captured: Record<string, unknown> | null = null;
  // Vi vil ikke bruke DB, så vi avbryter med en kjent feil etter at fetch
  // er observert. Dette er nok til å verifisere request-bygging.
  globalThis.fetch = (async (_url: string, init?: { body?: string }) => {
    captured = init?.body ? JSON.parse(init.body) as Record<string, unknown> : null;
    return new Response(JSON.stringify({ order_id: undefined }), { status: 502 });
  }) as unknown as typeof fetch;
  try {
    const { KlarnaAdapter } = await import("./klarna-adapter");
    const adapter = new KlarnaAdapter({
      frontId: "f1",
      providerAccountId: "acc1",
      mode: "test",
      username: "u",
      password: "p",
      webhookSecret: "w",
      region: "eu",
      enabledProducts: ["pay_later", "pay_over_time"],
    });
    await assert.rejects(() => adapter.createCheckoutSession({
      orderId: "o-123",
      amount: 199900,
      currency: "NOK",
      successUrl: "https://shop.example/success",
      cancelUrl: "https://shop.example/cancel",
      customer: { email: "kunde@example.com" },
      metadata: {},
    } as never));
    assert.ok(captured, "fetch-body skal være fanget");
    const opts = (captured as { options?: { allowed_payment_methods?: string[] } }).options;
    assert.deepEqual(opts?.allowed_payment_methods, ["pay_later", "pay_over_time"]);
  } finally {
    globalThis.fetch = original;
  }
});

// Task #836 — `bnplMetadataField` er hjelperen Klarna/Vipps-adapterne
// bruker for å spre `bnplMethod` eksplisitt inn i `payments.metadata`.
// Den må: (a) returnere `{ bnplMethod }` for kjente verdier, (b)
// returnere `{}` for ukjente strenger så vi ikke forurenser KPI-en,
// (c) være null-/undefined-safe.
test("bnplMetadataField — godtar kjente metoder", async () => {
  const { bnplMetadataField } = await import("../bnpl-config");
  for (const m of ["klarna_pay_now", "klarna_pay_later", "klarna_pay_over_time", "vipps_senere"] as const) {
    assert.deepEqual(bnplMetadataField({ metadata: { bnplMethod: m } }), { bnplMethod: m });
  }
});

test("bnplMetadataField — avviser ukjente verdier", async () => {
  const { bnplMetadataField } = await import("../bnpl-config");
  assert.deepEqual(bnplMetadataField({ metadata: { bnplMethod: "stripe_klarna" } }), {});
  assert.deepEqual(bnplMetadataField({ metadata: { bnplMethod: "" } }), {});
  assert.deepEqual(bnplMetadataField({ metadata: { bnplMethod: 42 as unknown as string } }), {});
});

test("bnplMetadataField — håndterer manglende metadata trygt", async () => {
  const { bnplMetadataField } = await import("../bnpl-config");
  assert.deepEqual(bnplMetadataField({}), {});
  assert.deepEqual(bnplMetadataField({ metadata: undefined }), {});
  assert.deepEqual(bnplMetadataField({ metadata: null }), {});
  assert.deepEqual(bnplMetadataField({ metadata: { other: "x" } }), {});
});

test("klarna — default enabledProducts dekker alle 3 metoder", async () => {
  const original = globalThis.fetch;
  let captured: Record<string, unknown> | null = null;
  globalThis.fetch = (async (_url: string, init?: { body?: string }) => {
    captured = init?.body ? JSON.parse(init.body) as Record<string, unknown> : null;
    return new Response(JSON.stringify({}), { status: 502 });
  }) as unknown as typeof fetch;
  try {
    const { KlarnaAdapter } = await import("./klarna-adapter");
    const adapter = new KlarnaAdapter({
      frontId: null,
      providerAccountId: "acc",
      mode: "test",
      username: "u",
      password: "p",
      webhookSecret: "w",
      region: "eu",
      enabledProducts: [],
    });
    await assert.rejects(() => adapter.createCheckoutSession({
      orderId: "o", amount: 1000, currency: "NOK",
      successUrl: "https://x", cancelUrl: "https://y", metadata: {},
    } as never));
    const opts = (captured as { options?: { allowed_payment_methods?: string[] } } | null)?.options;
    assert.deepEqual(opts?.allowed_payment_methods?.sort(), ["pay_later", "pay_now", "pay_over_time"]);
  } finally {
    globalThis.fetch = original;
  }
});
