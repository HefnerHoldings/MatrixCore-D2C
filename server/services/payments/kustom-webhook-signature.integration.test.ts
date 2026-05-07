// Task #1076 — Ende-til-ende-tester for Kustom webhook-signaturverifisering.
//
// Task #755 (`kustom-adapter.test.ts`) dekker `KustomAdapter.verifyWebhook`
// som ren CPU-funksjon, men ikke selve rute-handleren i
// `server/routes/payments.ts`. Vi har en tilsvarende E2E-test for Stripe
// (`stripe-webhook-signature.integration.test.ts`) som starter en ekte
// Express-server, seeder en `payment_providers`-rad og fyrer 3 scenarioer
// (gyldig signatur, forfalsket, manglende). Denne fila gjør det samme for
// Kustom-rute-handleren slik at en regresjon i rute-laget — for eksempel
// at noen bytter rekkefølgen mellom `verifyWebhook` og DB-insert i
// `payment_events` — fanges opp.
//
// Disse testene starter en ekte Express-server (samme JSON-middleware
// med rawBody-capture som `server/index.ts`), seeder en
// `payment_providers`-rad med en kjent webhook-secret og fyrer 3
// scenarioer mot `/api/webhooks/kustom/:frontId`:
//   - gyldig HMAC → 200, payment_events får én ny rad
//   - forfalsket HMAC → 401, payment_events får INGEN ny rad
//   - manglende header → 401, payment_events får INGEN ny rad

import { test as nodeTest, before as nodeBefore, after as nodeAfter } from "node:test";
import { strict as assert } from "node:assert";
import http from "node:http";
import crypto from "node:crypto";
import express from "express";
import { sql } from "drizzle-orm";

import { db } from "../../db";
import { paymentProviders } from "@shared/schema/payments";
import { registerPaymentRoutes } from "../../routes/payments";
import { clearProviderCache } from "./registry";

// ---------------------------------------------------------------------------
// DB-availability guard (samme mønster som stripe-webhook-signature.integration.test.ts)
// ---------------------------------------------------------------------------
const SKIP_REASON: string | null = process.env.DATABASE_URL
  ? null
  : "DATABASE_URL er ikke satt — hopper over Kustom webhook-signatur-tester (krever Postgres).";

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

const RUN_ID = `t1076_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
const FRONT_ID = `front_${RUN_ID}`;
const WEBHOOK_SECRET = `kustom_whsec_${RUN_ID}`;
const WRONG_SECRET = `kustom_whsec_wrong_${RUN_ID}`;
const KUSTOM_API_KEY = `kustom_api_${RUN_ID}`;
const KUSTOM_MERCHANT_ID = `merchant_${RUN_ID}`;

let server: http.Server;
let baseUrl: string;

async function seedProvider(): Promise<void> {
  await db.insert(paymentProviders).values({
    frontId: FRONT_ID,
    provider: "kustom",
    mode: "test",
    accountLabel: `t1076 test (${RUN_ID})`,
    secretKey: KUSTOM_API_KEY,
    webhookSecret: WEBHOOK_SECRET,
    publishableKey: null,
    config: { merchantId: KUSTOM_MERCHANT_ID },
    isActive: true,
  });
  // Sørg for at registry henter den nye raden — clear cache for sikkerhets skyld.
  clearProviderCache(FRONT_ID, "kustom");
}

async function cleanup(): Promise<void> {
  // Fjern alle payment_events vi har insertet for vår test-frontId / RUN_ID.
  await db.execute(sql`
    DELETE FROM payment_events WHERE front_id = ${FRONT_ID}
       OR provider_event_id LIKE ${`%${RUN_ID}%`}
  `);
  await db.execute(sql`DELETE FROM payment_providers WHERE front_id = ${FRONT_ID}`);
  clearProviderCache(FRONT_ID, "kustom");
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
  // hele kjeden: middleware → route → verifyWebhook → payment_events-insert.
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
// Helpers — bygg Kustom-event payload + signatur
// ---------------------------------------------------------------------------

interface FakeEvent {
  id: string;
  type: string;
  payloadJson: string;
}

function buildEvent(suffix: string, type = "session.completed"): FakeEvent {
  // Vi velger med vilje en event som refererer til en ukjent session_id /
  // reference. `handleKustomEvent` finner ingen matching `payments`-rad
  // og returnerer `{ handled: false }` uten å mutere noen ordre — men
  // audit-raden i `payment_events` er fortsatt skrevet, som er det
  // testene asserter på.
  const id = `evt_${RUN_ID}_${suffix}`;
  const payload = {
    id,
    type,
    created: new Date().toISOString(),
    data: {
      session_id: `ks_sess_${RUN_ID}_${suffix}`,
      reference: `ref_${RUN_ID}_${suffix}`,
      amount: 19900,
    },
  };
  return { id, type, payloadJson: JSON.stringify(payload) };
}

function hmacHex(secret: string, body: string): string {
  return crypto.createHmac("sha256", secret).update(Buffer.from(body, "utf8")).digest("hex");
}

interface PostResult {
  status: number;
  body: unknown;
}

async function postWebhook(
  payload: string,
  headers: Record<string, string>,
): Promise<PostResult> {
  const url = new URL(`${baseUrl}/api/webhooks/kustom/${encodeURIComponent(FRONT_ID)}`);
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

test("kustom webhook: gyldig HMAC-signatur → 200 og payment_events får ny rad", async () => {
  const before = await countEventsForFront();
  const evt = buildEvent("valid");
  const sig = hmacHex(WEBHOOK_SECRET, evt.payloadJson);

  const res = await postWebhook(evt.payloadJson, { "Kustom-Signature": sig });

  assert.equal(res.status, 200, `forventet 200, fikk ${res.status} (body=${JSON.stringify(res.body)})`);
  assert.deepEqual(
    {
      ok: (res.body as { ok: boolean }).ok,
      eventType: (res.body as { eventType: string }).eventType,
      eventId: (res.body as { eventId: string }).eventId,
    },
    { ok: true, eventType: evt.type, eventId: evt.id },
  );
  assert.equal(await countEvents(evt.id), 1, "audit-rad skal være insertet for gyldig signatur");
  assert.equal(
    await countEventsForFront(),
    before + 1,
    "kun 1 ny rad for fronten — ingen andre side-effekter på payment_events",
  );
});

test("kustom webhook: forfalsket HMAC (signert med feil secret) → 401 og INGEN payment_events-rad", async () => {
  const before = await countEventsForFront();
  const evt = buildEvent("forged");
  // Signer payloaden med en HELT annen secret enn den som er konfigurert.
  // HMAC-en er strukturelt korrekt hex, men `verifyWebhook` vil forkaste
  // den fordi digesten ikke matcher konfigurert webhookSecret.
  const forgedSig = hmacHex(WRONG_SECRET, evt.payloadJson);

  const res = await postWebhook(evt.payloadJson, { "Kustom-Signature": forgedSig });

  assert.equal(res.status, 401, `forventet 401, fikk ${res.status} (body=${JSON.stringify(res.body)})`);
  assert.equal(
    (res.body as { error?: string }).error,
    "signature_invalid",
    "route skal returnere strukturert signature_invalid-feil",
  );
  assert.equal(
    await countEvents(evt.id),
    0,
    "audit-rad for selve event-id må IKKE være insertet for forfalsket signatur (signatur-failed-rad har ingen providerEventId)",
  );
  // Task #1077 — route-en logger en `webhook_signature_failed`-rad i
  // payment_events for at admin-tellerne skal fange 401-er. Det er
  // forventet at antallet for fronten øker med 1 (audit-raden), men IKKE
  // med en rad knyttet til `evt.id` (sjekken over).
  assert.equal(
    await countEventsForFront(),
    before + 1,
    "kun 1 ny rad for fronten — webhook_signature_failed audit-rad fra Task #1077",
  );
});

test("kustom webhook: manglende Kustom-Signature-header → 401 og INGEN payment_events-rad", async () => {
  const before = await countEventsForFront();
  const evt = buildEvent("missing");

  // Ingen Kustom-Signature-header i det hele tatt.
  const res = await postWebhook(evt.payloadJson, {});

  assert.equal(res.status, 401, `forventet 401, fikk ${res.status} (body=${JSON.stringify(res.body)})`);
  assert.match(
    String((res.body as { error?: string }).error ?? ""),
    /missing.*kustom-signature/i,
    "route skal returnere klar 'missing kustom-signature'-melding",
  );
  assert.equal(
    await countEvents(evt.id),
    0,
    "audit-rad for selve event-id må IKKE være insertet når signatur-header mangler (audit-raden har ingen providerEventId)",
  );
  // Task #1077 — også missing-signature-401 logges som
  // webhook_signature_failed i payment_events.
  assert.equal(
    await countEventsForFront(),
    before + 1,
    "kun 1 ny rad for fronten — webhook_signature_failed audit-rad fra Task #1077",
  );
});
