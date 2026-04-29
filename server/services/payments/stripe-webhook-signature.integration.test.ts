// Task #294 — Ende-til-ende-tester for Stripe webhook-signaturverifisering.
//
// Task #274 dekket `verifyWebhook` for Vipps og Klarna. Stripe-adapteren
// bruker den offisielle SDK-en (`stripe.webhooks.constructEvent`), men vi
// hadde ingen test som beviste at `server/routes/payments.ts` faktisk
// avviser forfalskede / manglende `Stripe-Signature`-headere og at
// handleren ikke får insertet en rad i `payment_events` for slike
// requester. Det betyr at en regresjon i Stripe-grenen (f.eks. byttet
// rekkefølge mellom `verifyWebhook` og `handleStripeEvent`) ville
// passert hele test-suiten.
//
// Disse testene starter en ekte Express-server (samme JSON-middleware
// med rawBody-capture som `server/index.ts`), seeder en
// `payment_providers`-rad med en kjent webhook-secret og fyrer 3
// scenarioer mot `/api/webhooks/stripe/:frontId`:
//   - gyldig `Stripe-Signature` → 200, payment_events får én ny rad
//   - forfalsket `Stripe-Signature` → 400, payment_events får INGEN ny rad
//   - manglende `Stripe-Signature` → 400, payment_events får INGEN ny rad
//
// Vi bruker Stripe SDK sin `generateTestHeaderString` for å konstruere
// gyldig signatur, og en HMAC mot feil secret for å konstruere en
// "structurally valid but cryptographically wrong" forfalskning.

import { test as nodeTest, before as nodeBefore, after as nodeAfter } from "node:test";
import { strict as assert } from "node:assert";
import http from "node:http";
import express from "express";
import Stripe from "stripe";
import { sql } from "drizzle-orm";

import { db } from "../../db";
import { paymentProviders } from "@shared/schema/payments";
import { paymentEvents } from "@shared/schema/fronts";
import { registerPaymentRoutes } from "../../routes/payments";
import { clearProviderCache } from "./registry";

// ---------------------------------------------------------------------------
// DB-availability guard (samme mønster som webhook-handlers.integration.test.ts)
// ---------------------------------------------------------------------------
const SKIP_REASON: string | null = process.env.DATABASE_URL
  ? null
  : "DATABASE_URL er ikke satt — hopper over Stripe webhook-signatur-tester (krever Postgres).";

type TestBody = (t: unknown) => unknown | Promise<unknown>;
type HookBody = () => unknown | Promise<unknown>;

function test(name: string, fn: TestBody): void {
  if (SKIP_REASON) {
    nodeTest(name, { skip: SKIP_REASON }, fn as never);
    return;
  }
  nodeTest(name, fn as never);
}
function before(fn: HookBody): void {
  if (SKIP_REASON) return;
  nodeBefore(fn);
}
function after(fn: HookBody): void {
  if (SKIP_REASON) return;
  nodeAfter(fn);
}

// ---------------------------------------------------------------------------
// Test-harness
// ---------------------------------------------------------------------------

const RUN_ID = `t294_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
const FRONT_ID = `front_${RUN_ID}`;
const WEBHOOK_SECRET = `whsec_test_${RUN_ID}`;
const WRONG_SECRET = `whsec_wrong_${RUN_ID}`;
// Dummy Stripe secret-key — vi rører aldri Stripe API i disse testene
// (kun `webhooks.constructEvent` som er ren CPU-side kryptografi), men
// `StripeAdapter`-konstruktøren krever `secretKey.length >= 8`.
const STRIPE_SECRET_KEY = `sk_test_dummy_${RUN_ID}`;

let server: http.Server;
let baseUrl: string;

async function seedProvider(): Promise<void> {
  await db.insert(paymentProviders).values({
    frontId: FRONT_ID,
    provider: "stripe",
    mode: "test",
    accountLabel: `t294 test (${RUN_ID})`,
    secretKey: STRIPE_SECRET_KEY,
    webhookSecret: WEBHOOK_SECRET,
    publishableKey: `pk_test_dummy_${RUN_ID}`,
    isActive: true,
  });
  // Sørg for at registry henter den nye raden — clear cache for sikkerhets skyld.
  clearProviderCache(FRONT_ID, "stripe");
}

async function cleanup(): Promise<void> {
  // Fjern alle payment_events vi har insertet for vår test-frontId / RUN_ID.
  await db.execute(sql`
    DELETE FROM payment_events WHERE front_id = ${FRONT_ID}
       OR provider_event_id LIKE ${`%${RUN_ID}%`}
  `);
  await db.execute(sql`DELETE FROM payment_providers WHERE front_id = ${FRONT_ID}`);
  clearProviderCache(FRONT_ID, "stripe");
}

async function countEvents(providerEventId: string): Promise<number> {
  const rows = await db.execute(sql`
    SELECT COUNT(*)::int AS c FROM payment_events
    WHERE provider_event_id = ${providerEventId}
  `);
  return Number((rows.rows[0] as { c: number }).c);
}

async function countEventsForFront(): Promise<number> {
  const rows = await db.execute(sql`
    SELECT COUNT(*)::int AS c FROM payment_events WHERE front_id = ${FRONT_ID}
  `);
  return Number((rows.rows[0] as { c: number }).c);
}

before(async () => {
  // Defensiv pre-cleanup hvis forrige run krasjet.
  await cleanup();
  await seedProvider();

  // Bygg en ren Express-app som speiler `server/index.ts` sin rawBody-
  // capture. Vi MÅ kjøre routene i en ekte HTTP-server slik at vi tester
  // hele kjeden: middleware → route → verifyWebhook → handleStripeEvent.
  const app = express();
  app.use(
    express.json({
      verify: (req, _res, buf) => {
        (req as unknown as { rawBody: Buffer }).rawBody = buf;
      },
    }),
  );
  registerPaymentRoutes(app);

  await new Promise<void>((resolve) => {
    server = app.listen(0, "127.0.0.1", () => resolve());
  });
  const addr = server.address();
  if (!addr || typeof addr === "string") throw new Error("server failed to bind");
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

after(async () => {
  await cleanup();
  if (server) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  // MERK: vi kaller bevisst IKKE `pool.end()` — andre integrasjons-test-
  // filer i samme `npx tsx --test`-run deler poolen.
});

// ---------------------------------------------------------------------------
// Helpers — bygg Stripe-event payload + signatur
// ---------------------------------------------------------------------------

interface FakeEvent {
  id: string;
  type: string;
  payloadJson: string;
}

function buildEvent(suffix: string, type = "customer.created"): FakeEvent {
  // Vi velger med vilje en event-type uten handler i `handleStripeEvent`
  // (`customer.created`). Dispatcheren logger bare og returnerer ok=true,
  // og audit-raden i `payment_events` er fortsatt skrevet — som er det
  // vi asserter på. Slik unngår vi sideeffekter (orders/invoices/tracking)
  // i positiv-testen.
  const id = `evt_${RUN_ID}_${suffix}`;
  const payload = {
    id,
    object: "event",
    api_version: "2024-06-20",
    created: Math.floor(Date.now() / 1000),
    type,
    data: {
      object: {
        id: `cus_${RUN_ID}_${suffix}`,
        object: "customer",
        email: `${RUN_ID}@test.local`,
      },
    },
    livemode: false,
    pending_webhooks: 1,
    request: { id: null, idempotency_key: null },
  };
  return { id, type, payloadJson: JSON.stringify(payload) };
}

function signWith(secret: string, payloadJson: string): string {
  return Stripe.webhooks.generateTestHeaderString({
    payload: payloadJson,
    secret,
    timestamp: Math.floor(Date.now() / 1000),
  });
}

interface PostResult {
  status: number;
  body: unknown;
}

async function postWebhook(
  payload: string,
  headers: Record<string, string>,
): Promise<PostResult> {
  const url = new URL(`${baseUrl}/api/webhooks/stripe/${encodeURIComponent(FRONT_ID)}`);
  return await new Promise<PostResult>((resolve, reject) => {
    const req = http.request(
      {
        hostname: url.hostname,
        port: url.port,
        path: url.pathname,
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(payload).toString(),
          ...headers,
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          let body: unknown = text;
          try { body = JSON.parse(text); } catch { /* keep as text */ }
          resolve({ status: res.statusCode ?? 0, body });
        });
      },
    );
    req.on("error", reject);
    req.write(payload);
    req.end();
  });
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

test("stripe webhook: gyldig Stripe-Signature → 200 og payment_events får ny rad", async () => {
  const before = await countEventsForFront();
  const evt = buildEvent("valid");
  const sig = signWith(WEBHOOK_SECRET, evt.payloadJson);

  const res = await postWebhook(evt.payloadJson, { "Stripe-Signature": sig });

  assert.equal(res.status, 200, `forventet 200, fikk ${res.status} (body=${JSON.stringify(res.body)})`);
  assert.deepEqual(
    { ok: (res.body as { ok: boolean }).ok, eventType: (res.body as { eventType: string }).eventType },
    { ok: true, eventType: evt.type },
  );
  assert.equal(await countEvents(evt.id), 1, "audit-rad skal være insertet for gyldig signatur");
  assert.equal(
    await countEventsForFront(),
    before + 1,
    "kun 1 ny rad for fronten — ingen andre side-effekter på payment_events",
  );
});

test("stripe webhook: forfalsket Stripe-Signature (signert med feil secret) → 400 og INGEN payment_events-rad", async () => {
  const before = await countEventsForFront();
  const evt = buildEvent("forged");
  // Signer payloaden med en HELT annen secret enn den som er konfigurert.
  // SDK-en vil regne ut HMAC-en korrekt, men `constructEvent` vil
  // forkaste den fordi `v1`-hashen ikke matcher konfigurert secret.
  const forgedSig = signWith(WRONG_SECRET, evt.payloadJson);

  const res = await postWebhook(evt.payloadJson, { "Stripe-Signature": forgedSig });

  assert.equal(res.status, 400, `forventet 400, fikk ${res.status} (body=${JSON.stringify(res.body)})`);
  assert.equal(
    (res.body as { error?: string }).error,
    "signature_invalid",
    "route skal returnere strukturert signature_invalid-feil",
  );
  assert.equal(
    await countEvents(evt.id),
    0,
    "audit-rad må IKKE være insertet for forfalsket signatur (ellers er rekkefølgen mellom verifyWebhook og handleStripeEvent regressed)",
  );
  assert.equal(
    await countEventsForFront(),
    before,
    "ingen nye payment_events-rader skal finnes for fronten etter forfalsket request",
  );
});

test("stripe webhook: manglende Stripe-Signature → 400 og INGEN payment_events-rad", async () => {
  const before = await countEventsForFront();
  const evt = buildEvent("missing");

  // Ingen Stripe-Signature-header i det hele tatt.
  const res = await postWebhook(evt.payloadJson, {});

  assert.equal(res.status, 400, `forventet 400, fikk ${res.status} (body=${JSON.stringify(res.body)})`);
  assert.match(
    String((res.body as { error?: string }).error ?? ""),
    /missing.*stripe-signature/i,
    "route skal returnere klar 'missing stripe-signature'-melding",
  );
  assert.equal(
    await countEvents(evt.id),
    0,
    "audit-rad må IKKE være insertet når signatur-header mangler",
  );
  assert.equal(
    await countEventsForFront(),
    before,
    "ingen nye payment_events-rader skal finnes for fronten etter request uten signatur",
  );
});

test("stripe webhook: tom Stripe-Signature-streng → 400 og INGEN payment_events-rad", async () => {
  // Ekstra defensiv: en klient som setter header til tom streng skal
  // også avvises, ikke behandles som "header til stede".
  const before = await countEventsForFront();
  const evt = buildEvent("empty");

  const res = await postWebhook(evt.payloadJson, { "Stripe-Signature": "" });

  assert.equal(res.status, 400, `forventet 400, fikk ${res.status} (body=${JSON.stringify(res.body)})`);
  assert.equal(
    await countEvents(evt.id),
    0,
    "audit-rad må IKKE være insertet for tom signatur-header",
  );
  assert.equal(await countEventsForFront(), before);
});
