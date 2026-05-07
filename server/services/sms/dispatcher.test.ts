// Task #635 — Unit-tester for sendOrderSms (SMS-dispatcheren).
//
// Dekker fire kjernekontrakter som dispatcher-en lover kallere og som
// shipping-/retur-flytene avhenger av:
//
//   1) Idempotent re-send: når en `sent`-rad allerede finnes for
//      (related_order_id, kind), returnerer dispatcher `duplicate`
//      uten å kalle Twilio og uten å lage en ny rad. Backstop er
//      UNIQUE-indeksen `sms_outbox_order_kind_uq`.
//   2) Consent-skip: når kundens siste `consent_log`-rad har
//      `purposes.transactional === false` (eller `marketing === false`),
//      hopper dispatcher over og persisterer en `skipped`-rad med
//      reason så framtidige kall fortsatt returnerer `skipped` uten å
//      slå opp consent på nytt.
//   3) Manglende telefon: ordre uten `phone` (og uten override) gir
//      `skipped`/`no_phone`. Ingen rad opprettes (vi har ikke en gyldig
//      mottaker å logge mot).
//   4) Twilio-feil: når Twilio-kallet feiler markeres raden `failed`
//      (ikke `sent`). Et nytt kall finner failed-raden og SLETTER den
//      før retry — slik at kjøresporet kan prøve på nytt uten at
//      UNIQUE-indeksen låser oss inne. Etter to feilende forsøk er det
//      fortsatt nøyaktig én rad i sms_outbox.
//
// Twilio-kallet tvinges til å feile ved å nullstille
// REPLIT_CONNECTORS_HOSTNAME/REPL_IDENTITY før dispatcher-modulen
// importeres — da kaster `getTwilioCredentials()` umiddelbart, og vi
// trenger ikke mocke twilio-klienten.

// VIKTIG: må stå før import av dispatcher slik at modulen ikke får
// tak i ekte connector-credentials i test-prosessen.
delete process.env.REPLIT_CONNECTORS_HOSTNAME;
delete process.env.REPL_IDENTITY;
delete process.env.WEB_REPL_RENEWAL;
// Også nullstill BLOCK_OUTBOUND_COMMS — ellers short-circuiter dispatcher-en
// til `blocked_dev` før Twilio-kallet rekker å feile, og tester som
// forventer `failed`-status (twilio-feil-pathen) regresjonerer.
delete process.env.BLOCK_OUTBOUND_COMMS;

import { test as nodeTest, before as nodeBefore, after as nodeAfter, afterEach as nodeAfterEach } from "node:test";
import { strict as assert } from "node:assert";
import { createHash, randomBytes } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";

import { db, pool } from "../../db";
import {
  customers,
  orders,
  consentLog,
  smsOutbox,
} from "@shared/schema";
import { sendOrderSms } from "./dispatcher";

const SKIP_REASON: string | null = process.env.DATABASE_URL
  ? null
  : "DATABASE_URL ikke satt — hopper over sms-dispatcher-tester (krever Postgres).";

type TestBody = (t: unknown) => unknown | Promise<unknown>;
type HookBody = () => unknown | Promise<unknown>;

function dbTest(name: string, fn: TestBody): void {
  if (SKIP_REASON) {
    nodeTest(name, { skip: SKIP_REASON }, fn as never);
    return;
  }
  nodeTest(name, fn as never);
}
function dbBefore(fn: HookBody): void { if (!SKIP_REASON) nodeBefore(fn); }
function dbAfter(fn: HookBody): void { if (!SKIP_REASON) nodeAfter(fn); }
function dbAfterEach(fn: HookBody): void { if (!SKIP_REASON) nodeAfterEach(fn); }

const RUN_ID = `t635_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
let seq = 0;
const SUITE_SEED = randomBytes(4).readUInt32BE(0);

function nextPhone(): string {
  seq += 1;
  const h = createHash("sha256").update(`${SUITE_SEED}:t635:${seq}`).digest();
  const r = h.readUInt32BE(0) % 60_000_000;
  return `+47${String(40_000_000 + r).padStart(8, "0")}`;
}
function nextEmail(prefix: string): string {
  seq += 1;
  return `${prefix}-${RUN_ID}-${seq}@example.test`;
}

const createdOrderIds: string[] = [];
const createdCustomerIds: string[] = [];

async function cleanup(): Promise<void> {
  if (createdOrderIds.length > 0) {
    try { await db.delete(smsOutbox).where(inArray(smsOutbox.relatedOrderId, createdOrderIds)); } catch { /* ignore */ }
    try { await db.delete(orders).where(inArray(orders.id, createdOrderIds)); } catch { /* ignore */ }
    createdOrderIds.length = 0;
  }
  if (createdCustomerIds.length > 0) {
    try { await db.delete(consentLog).where(inArray(consentLog.customerId, createdCustomerIds)); } catch { /* ignore */ }
    try { await db.delete(customers).where(inArray(customers.id, createdCustomerIds)); } catch { /* ignore */ }
    createdCustomerIds.length = 0;
  }
}

dbBefore(async () => { await cleanup(); });
dbAfterEach(async () => { await cleanup(); });
dbAfter(async () => {
  await cleanup();
  await pool.end().catch(() => {});
});

interface SeedOpts {
  consentPurposes?: Record<string, boolean> | null;
}

async function seedOrder(opts: SeedOpts = {}): Promise<{ orderId: string; customerId: string; phone: string }> {
  const phone = nextPhone();
  const email = nextEmail("sms-disp");
  const [cust] = await db.insert(customers).values({
    phone,
    email,
    firstName: "Kari",
    lastName: "SMS-Test",
  }).returning();
  createdCustomerIds.push(cust.id);

  if (opts.consentPurposes) {
    await db.insert(consentLog).values({
      customerId: cust.id,
      purposes: opts.consentPurposes,
      source: "api",
      isCurrent: true,
    });
  }

  const [order] = await db.insert(orders).values({
    customerId: cust.id,
    firstName: "Kari",
    lastName: "SMS-Test",
    email,
    phone,
    address: "Testveien 1",
    zipCode: "0150",
    city: "Oslo",
    orderValue: 12900,
    status: "processing",
  }).returning();
  createdOrderIds.push(order.id);
  return { orderId: order.id, customerId: cust.id, phone };
}

// ---------------------------------------------------------------------------
// 1) Idempotens — eksisterende `sent`-rad gir `duplicate` og lager ikke ny.
// ---------------------------------------------------------------------------

dbTest("idempotens: eksisterende sent-rad for (orderId, kind) gir duplicate uten å kalle Twilio", async () => {
  const seed = await seedOrder();

  // Pre-eksisterende rad som om en tidligere kjøring sendte SMS-en.
  const [seeded] = await db.insert(smsOutbox).values({
    toNumber: seed.phone!,
    body: "tidligere sendt",
    status: "sent",
    kind: "shipping_label_ready_sms",
    relatedOrderId: seed.orderId,
    relatedCustomerId: seed.customerId,
    providerSid: "SM_seeded_sid",
  }).returning();

  const result = await sendOrderSms({
    kind: "shipping_label_ready_sms",
    orderId: seed.orderId,
  });

  assert.equal(result.status, "duplicate");
  assert.equal(result.providerSid, "SM_seeded_sid");
  assert.equal(result.outboxId, seeded.id);

  // Bekreft at vi fortsatt har nøyaktig én rad — UNIQUE-backstop holder.
  const rows = await db.select().from(smsOutbox).where(and(
    eq(smsOutbox.relatedOrderId, seed.orderId),
    eq(smsOutbox.kind, "shipping_label_ready_sms"),
  ));
  assert.equal(rows.length, 1);
  assert.equal(rows[0]!.id, seeded.id);
  assert.equal(rows[0]!.status, "sent");
});

// ---------------------------------------------------------------------------
// 2) Consent-skip — `transactional: false` blokkerer + persisterer skipped-rad.
// ---------------------------------------------------------------------------

dbTest("consent-skip: purposes.transactional=false → status=skipped, reason=consent_transactional_off", async () => {
  const seed = await seedOrder({
    consentPurposes: { transactional: false, marketing: true },
  });

  const r = await sendOrderSms({
    kind: "shipping_label_ready_sms",
    orderId: seed.orderId,
  });
  assert.equal(r.status, "skipped");
  assert.equal(r.reason, "consent_transactional_off");

  const rows = await db.select().from(smsOutbox).where(eq(smsOutbox.relatedOrderId, seed.orderId));
  assert.equal(rows.length, 1, "skipped-rad skal persisteres så neste kall returnerer skipped uten consent-oppslag");
  assert.equal(rows[0]!.status, "skipped");
  assert.equal(rows[0]!.lastError, "consent_transactional_off");

  // Andre kall — idempotent på skipped-state.
  const r2 = await sendOrderSms({
    kind: "shipping_label_ready_sms",
    orderId: seed.orderId,
  });
  assert.equal(r2.status, "skipped");
  assert.equal(r2.reason, "consent_transactional_off");
  const rows2 = await db.select().from(smsOutbox).where(eq(smsOutbox.relatedOrderId, seed.orderId));
  assert.equal(rows2.length, 1, "andre kall skal ikke lage en ny skipped-rad");
});

dbTest("consent-skip: purposes.marketing=false → status=skipped, reason=consent_marketing_off", async () => {
  const seed = await seedOrder({
    consentPurposes: { marketing: false },
  });

  const r = await sendOrderSms({
    kind: "return_label_ready_sms",
    orderId: seed.orderId,
  });
  assert.equal(r.status, "skipped");
  assert.equal(r.reason, "consent_marketing_off");
});

// ---------------------------------------------------------------------------
// 3) Manglende telefon → skipped/no_phone, ingen rad opprettes.
// ---------------------------------------------------------------------------

dbTest("missing phone: tom recipient (override='') gir skipped/no_phone og lager ingen sms_outbox-rad", async () => {
  // `orders.phone` er NOT NULL i schemaet, så vi kan ikke seede en ordre
  // helt uten telefon. Vi bruker derfor `recipientOverride: ""` som er
  // det samme inputtet til `!recipientRaw`-grenen i dispatcher-en —
  // begge stiene (`order.phone === null` og override som tom streng)
  // kollapser til samme `no_phone`-skip uten side-effekter.
  const seed = await seedOrder();

  const r = await sendOrderSms({
    kind: "shipping_label_ready_sms",
    orderId: seed.orderId,
    recipientOverride: "",
  });
  assert.equal(r.status, "skipped");
  assert.equal(r.reason, "no_phone");
  assert.equal(r.outboxId, null, "ingen rad skal opprettes uten gyldig mottaker");

  const rows = await db.select().from(smsOutbox).where(eq(smsOutbox.relatedOrderId, seed.orderId));
  assert.equal(rows.length, 0);
});

// ---------------------------------------------------------------------------
// 4) Twilio-feil — raden markeres failed; et neste kall sletter raden og
//    prøver på nytt slik at vi ikke står fast på UNIQUE-låsen. Etter to
//    feilende forsøk er det fortsatt nøyaktig én rad.
// ---------------------------------------------------------------------------

dbTest("twilio-feil: failed-rad slettes på neste forsøk så retry kan kjøre (én rad totalt)", async () => {
  const seed = await seedOrder();

  // Første kall — Twilio feiler (ingen connector-creds i test-prosessen).
  const r1 = await sendOrderSms({
    kind: "shipping_label_ready_sms",
    orderId: seed.orderId,
  });
  assert.equal(r1.status, "failed", `forventet failed, fikk ${r1.status} (${r1.reason})`);
  assert.ok(r1.outboxId, "raden skal være opprettet før Twilio-kallet feiler");

  const rowsAfter1 = await db.select().from(smsOutbox).where(eq(smsOutbox.relatedOrderId, seed.orderId));
  assert.equal(rowsAfter1.length, 1);
  assert.equal(rowsAfter1[0]!.status, "failed");
  const firstId = rowsAfter1[0]!.id;

  // Andre kall — dispatcher SLETTER failed-raden og prøver på nytt.
  const r2 = await sendOrderSms({
    kind: "shipping_label_ready_sms",
    orderId: seed.orderId,
  });
  assert.equal(r2.status, "failed");
  assert.ok(r2.outboxId, "et nytt forsøk skal ha sin egen rad");
  assert.notEqual(r2.outboxId, firstId, "den gamle failed-raden skal ha blitt slettet og en ny opprettet");

  const rowsAfter2 = await db.select().from(smsOutbox).where(eq(smsOutbox.relatedOrderId, seed.orderId));
  assert.equal(rowsAfter2.length, 1, "UNIQUE-backstop + slett-på-retry → fortsatt nøyaktig én rad");
  assert.equal(rowsAfter2[0]!.status, "failed");
});

// ---------------------------------------------------------------------------
// 5) Ukjent ordre — defensiv sjekk; ingen rader, ingen Twilio-kall.
// ---------------------------------------------------------------------------

dbTest("missing order: ukjent orderId gir skipped/order_not_found uten å skrive rad", async () => {
  const r = await sendOrderSms({
    kind: "shipping_label_ready_sms",
    orderId: "00000000-0000-0000-0000-000000000000",
  });
  assert.equal(r.status, "skipped");
  assert.equal(r.reason, "order_not_found");
  assert.equal(r.outboxId, null);
});
