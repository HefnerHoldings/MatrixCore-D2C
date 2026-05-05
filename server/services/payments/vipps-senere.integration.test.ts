// Task #835 — Integrasjonstest for Vipps Senere happy-path.
//
// Dekker:
//   1) createCheckoutSession mot ekte API (mocket fetch) — verifiserer
//      at Vipps ePayment v1-bodyen bygges riktig, at `payments`-raden
//      lagres med `provider="vipps_senere"` og `bnplMethod="vipps_senere"`,
//      og at returverdiene speiler Vipps' redirectUrl.
//   2) Webhook for CAPTURED event setter `payments.status="succeeded"`
//      via gjenbruk av `handleVippsEvent`-dispatcheren.
//   3) Stub-modus (manglende creds) bevarer 501-atferden fra Task #822.

import { test as nodeTest, afterEach as nodeAfterEach } from "node:test";
import { strict as assert } from "node:assert";
import { eq } from "drizzle-orm";
import { db } from "../../db";
import { payments } from "@shared/schema/payments";
import { paymentEvents } from "@shared/schema/fronts";
import { VippsSenereAdapter } from "./vipps-senere-adapter";
import { handleVippsSenereEvent } from "./vipps-senere-webhook-handler";
import { PaymentProviderError } from "./payment-provider";

const SKIP_REASON: string | null = process.env.DATABASE_URL
  ? null
  : "DATABASE_URL er ikke satt — hopper over Vipps Senere-integrasjonstester (krever Postgres).";

type TestBody = (t: unknown) => unknown | Promise<unknown>;
type HookBody = () => unknown | Promise<unknown>;

function test(name: string, fn: TestBody): void {
  if (SKIP_REASON) {
    nodeTest(name, { skip: SKIP_REASON }, fn as never);
    return;
  }
  nodeTest(name, fn as never);
}

function afterEach(fn: HookBody): void {
  if (SKIP_REASON) return;
  nodeAfterEach(fn);
}

const RUN_TAG = `t835-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

const realCreds = {
  frontId: null,
  providerAccountId: `pa_${RUN_TAG}`,
  mode: "test" as const,
  clientId: "client-id",
  clientSecret: "client-secret",
  subscriptionKey: "sub-key",
  merchantSerialNumber: "123456",
  webhookSecret: "whs_" + RUN_TAG,
};

interface MockCall { url: string; init: { method?: string; body?: string; headers?: Record<string, string> } }

function installFetchMock(handler: (call: MockCall) => Response): { restore: () => void; calls: MockCall[] } {
  const calls: MockCall[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (url: string, init?: { method?: string; body?: string; headers?: Record<string, string> }) => {
    const call = { url, init: init ?? {} };
    calls.push(call);
    return handler(call);
  }) as unknown as typeof fetch;
  return { restore: () => { globalThis.fetch = original; }, calls };
}

const cleanupRefs: string[] = [];

afterEach(async () => {
  while (cleanupRefs.length > 0) {
    const ref = cleanupRefs.pop();
    if (!ref) continue;
    try {
      await db.delete(paymentEvents).where(eq(paymentEvents.reference, ref));
      await db.delete(payments).where(eq(payments.providerPaymentIntentId, ref));
    } catch { /* best-effort */ }
  }
});

// ---------------------------------------------------------------------------

test("vipps_senere happy-path: createCheckoutSession + CAPTURED webhook setter status='succeeded'", async () => {
  const adapter = new VippsSenereAdapter(realCreds);

  let capturedReference: string | null = null;
  const fetchMock = installFetchMock((call) => {
    if (call.url.endsWith("/accesstoken/get")) {
      return new Response(JSON.stringify({ access_token: "tok-" + RUN_TAG, expires_in: 3600 }), { status: 200 });
    }
    if (call.url.endsWith("/epayment/v1/payments")) {
      const body = call.init.body ? JSON.parse(call.init.body) as { reference?: string } : {};
      capturedReference = body.reference ?? null;
      return new Response(JSON.stringify({ redirectUrl: "https://vipps/redirect/" + capturedReference, reference: capturedReference }), { status: 201 });
    }
    return new Response("unexpected", { status: 500 });
  });

  try {
    const orderId = `order-${RUN_TAG}`;
    const result = await adapter.createCheckoutSession({
      orderId,
      amount: 199900,
      currency: "NOK",
      successUrl: "https://shop.example/success",
      cancelUrl: "https://shop.example/cancel",
      customer: { phone: "+4798765432" },
      metadata: { bnplMethod: "vipps_senere" },
    });

    assert.ok(capturedReference, "Vipps ePayment-call skulle vært gjort");
    assert.equal(result.providerCheckoutSessionId, capturedReference);
    assert.match(result.redirectUrl, /^https:\/\/vipps\/redirect\//);
    cleanupRefs.push(capturedReference!);

    // Verifiser at fetch-bodyen til /epayment/v1/payments er korrekt
    const epaymentCall = fetchMock.calls.find((c) => c.url.endsWith("/epayment/v1/payments"));
    assert.ok(epaymentCall, "ePayment-call skal være gjort");
    const body = JSON.parse(epaymentCall!.init.body!) as {
      amount: { value: number; currency: string };
      paymentMethod: { type: string };
      userFlow: string;
      returnUrl: string;
      metadata: { bnplMethod: string };
    };
    assert.equal(body.amount.value, 199900);
    assert.equal(body.amount.currency, "NOK");
    assert.equal(body.paymentMethod.type, "WALLET");
    assert.equal(body.userFlow, "WEB_REDIRECT");
    assert.equal(body.returnUrl, "https://shop.example/success");
    assert.equal(body.metadata.bnplMethod, "vipps_senere");

    // Verifiser at payments-raden er lagret med riktig provider + metadata
    const [row] = await db.select().from(payments).where(eq(payments.id, result.paymentId)).limit(1);
    assert.ok(row, "payments-rad skal eksistere");
    assert.equal(row!.provider, "vipps_senere");
    assert.equal(row!.status, "pending");
    assert.equal(Number(row!.amount), 199900);
    assert.equal((row!.metadata as { bnplMethod?: string }).bnplMethod, "vipps_senere");

    // 2) CAPTURED-webhook skal sette status til "succeeded"
    const webhookResult = await handleVippsSenereEvent({
      name: "CAPTURED",
      reference: capturedReference!,
      pspReference: "psp-" + RUN_TAG,
      idempotencyKey: `idem-cap-${RUN_TAG}`,
      amount: { value: 199900, currency: "NOK" },
      timestamp: "2026-05-05T08:00:00Z",
      success: true,
    }, null);

    assert.equal(webhookResult.ok, true, "webhook skal lykkes");
    if (webhookResult.ok) {
      assert.equal(webhookResult.deduped, false);
      assert.equal(webhookResult.eventType, "captured");
    }

    const [updated] = await db.select().from(payments).where(eq(payments.id, result.paymentId)).limit(1);
    assert.equal(updated!.status, "succeeded", "CAPTURED-event må sette payments.status='succeeded'");

    // payment_events skal ha en rad med paymentMethodCode='vipps_senere'
    const events = await db.select().from(paymentEvents).where(eq(paymentEvents.reference, capturedReference!));
    assert.ok(events.length > 0, "payment_events skal ha en rad");
    assert.equal(events[0].paymentMethodCode, "vipps_senere");
  } finally {
    fetchMock.restore();
  }
});

// ---------------------------------------------------------------------------
// Stub-modus: manglende creds → 501 (Task #822-atferd bevart)
// ---------------------------------------------------------------------------

nodeTest("vipps_senere stub-modus (uten creds) returnerer 501 fra createCheckoutSession", async () => {
  const adapter = new VippsSenereAdapter({
    frontId: "f1",
    providerAccountId: "acc1",
    mode: "test",
    // Ingen creds → stub
  });
  await assert.rejects(
    () => adapter.createCheckoutSession({
      orderId: "o1",
      amount: 1000,
      currency: "NOK",
      successUrl: "https://x",
      cancelUrl: "https://y",
      metadata: {},
    } as never),
    (err: unknown) => {
      assert.ok(err instanceof PaymentProviderError);
      assert.equal((err as PaymentProviderError).httpStatus, 501);
      assert.equal((err as PaymentProviderError).code, "vipps_senere_not_implemented");
      return true;
    },
  );
});

nodeTest("vipps_senere stub-modus: createSubscription er fortsatt 400 (ikke støttet)", async () => {
  const adapter = new VippsSenereAdapter({
    frontId: null,
    providerAccountId: "acc",
    mode: "test",
  });
  await assert.rejects(
    () => adapter.createSubscription({} as never),
    (err: unknown) => err instanceof PaymentProviderError
      && (err as PaymentProviderError).code === "vipps_senere_subscription_unsupported",
  );
});
