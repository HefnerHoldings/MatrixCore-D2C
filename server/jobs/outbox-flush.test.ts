// Task #1143 — Integrasjonstester for `processCommunicationOutboxFlush`.
//
// Tre nivåer (samme oppsett som storefront-health-check.test.ts):
//   1) Wiring (alltid på, uten DB) — verifiserer at scheduler/index.ts
//      faktisk importerer og kaller flushen. En regresjon der jobben
//      blir fjernet fra hourly-tasks ville ellers fortsatt latt
//      utboksen ligge urørt i prod.
//   2) Happy-path (DB) — seedet rad → dispatcher kalles med riktig
//      kind+variabler → raden markeres `sent` med messageId.
//   3) Manglende kunde / dispatcher-feil (DB) — feilstien til flushen
//      fanges. Manglende kunde = permanent skip (status='failed',
//      ingen retry). Dispatcher-feil = retry schedulert (status forblir
//      'queued', retryCount bumpet, nextRetryAt satt fram i tid).
//
// E-postsenderen stubbes via DI-seamen `opts.emailSender` så vi
// aldri treffer Resend.

import {
  test as nodeTest,
  before as nodeBefore,
  after as nodeAfter,
  afterEach as nodeAfterEach,
} from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sql, eq } from "drizzle-orm";

import { db, pool } from "../db";
import { communicationLogs } from "@shared/schema/system";
import { customers, subscriptions } from "@shared/schema/orders";
import {
  processCommunicationOutboxFlush,
  type WinbackEmailSender,
} from "./outbox-flush";
import type {
  EmailDispatchResult,
  SendCustomerEmailArgs,
} from "../services/email/dispatcher";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..");

// --- Wiring (alltid på, ingen DB) ---------------------------------------

nodeTest("scheduler/index.ts importerer og kaller processCommunicationOutboxFlush", () => {
  const src = readFileSync(path.join(ROOT, "server/scheduler/index.ts"), "utf8");
  assert.match(
    src,
    /processCommunicationOutboxFlush.*await import\("\.\.\/jobs\/outbox-flush"\)/s,
    "scheduler/index.ts må importere outbox-flushen",
  );
  assert.match(src, /processCommunicationOutboxFlush\(\)/);
  // Listen brukes til å mappe Promise.allSettled-resultater til logg-navn.
  assert.match(src, /"CommunicationOutboxFlush"/);
});

// --- Atferds-tester (krever DB) -----------------------------------------

const SKIP_REASON: string | null = process.env.DATABASE_URL
  ? null
  : "DATABASE_URL er ikke satt — hopper over outbox-flush-tester (krever Postgres).";

type TestBody = (t: unknown) => unknown | Promise<unknown>;
type HookBody = () => unknown | Promise<unknown>;

// Tverr-prosess-serialisering: node:test kjører testfiler parallelt, og
// `processCommunicationOutboxFlush` opererer globalt på `communication_logs`.
// Uten lås ville en parallell test (f.eks. retry-policy.integration.test.ts)
// kunne plukke opp våre seedede rader og kalle SIN stub på dem — eller
// motsatt — slik at row-state blir uforutsigbar. Vi bruker derfor en delt
// PG advisory-lock (samme nøkkel i alle flush-relaterte testfiler) så
// kun én test holder på flush-overflaten av gangen.
const FLUSH_TEST_LOCK_KEY = 11430;
async function withFlushLock<T>(fn: () => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("SELECT pg_advisory_lock($1)", [FLUSH_TEST_LOCK_KEY]);
    return await fn();
  } finally {
    try { await client.query("SELECT pg_advisory_unlock($1)", [FLUSH_TEST_LOCK_KEY]); } catch { /* best-effort */ }
    client.release();
  }
}

function dbTest(name: string, fn: TestBody): void {
  if (SKIP_REASON) {
    nodeTest(name, { skip: SKIP_REASON }, fn as never);
    return;
  }
  nodeTest(name, (async (t: unknown) => {
    await withFlushLock(async () => { await fn(t); });
  }) as never);
}
function dbBefore(fn: HookBody): void { if (!SKIP_REASON) nodeBefore(fn); }
function dbAfter(fn: HookBody): void { if (!SKIP_REASON) nodeAfter(fn); }
function dbAfterEach(fn: HookBody): void { if (!SKIP_REASON) nodeAfterEach(fn); }

const RUN_ID = `t1143_outbox_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
let counter = 0;
const nextMarker = () => `${RUN_ID}_${(++counter).toString(36)}`;

async function cleanupAll(): Promise<void> {
  await db.execute(sql`DELETE FROM communication_logs WHERE metadata::text LIKE ${`%${RUN_ID}%`} OR recipient_address LIKE ${`%${RUN_ID}%`}`);
  await db.execute(sql`DELETE FROM subscriptions WHERE woo_subscription_id LIKE ${`%${RUN_ID}%`}`);
  await db.execute(sql`DELETE FROM customers WHERE fraud_flags LIKE ${`%${RUN_ID}%`} OR email LIKE ${`%${RUN_ID}%`}`);
}

dbBefore(async () => { await cleanupAll(); });
dbAfterEach(async () => { await cleanupAll(); });
dbAfter(async () => {
  await cleanupAll();
  await pool.end().catch(() => {});
});

async function seedCustomer(opts: { withEmail?: boolean } = {}): Promise<{ id: string; email: string | null }> {
  const marker = nextMarker();
  const uniq = `${counter}${Math.floor(Math.random() * 1_000_000)}`.padStart(9, "0").slice(0, 9);
  const phone = `+47${uniq}`;
  const email = opts.withEmail === false ? null : `winback-${marker}@test.local`;
  const [row] = await db.insert(customers).values({
    phone,
    email,
    firstName: "Anna",
    lastName: "Test",
    fraudFlags: `runMarker=${RUN_ID}`,
  }).returning();
  return { id: row.id, email };
}

async function seedSubscription(customerId: string): Promise<string> {
  const marker = nextMarker();
  const [row] = await db.insert(subscriptions).values({
    customerId,
    wooSubscriptionId: `sub_${marker}`,
    status: "cancelled",
    engine: "internal",
  }).returning();
  return row.id;
}

async function seedWinbackRow(opts: {
  subscriptionId?: string;
  customerId?: string;
}): Promise<string> {
  const meta: Record<string, unknown> = { runMarker: RUN_ID, discountPct: 15 };
  if (opts.subscriptionId) meta.subscriptionId = opts.subscriptionId;
  if (opts.customerId) meta.customerId = opts.customerId;
  const [row] = await db.insert(communicationLogs).values({
    channel: "email",
    type: "subscription_winback",
    recipientAddress: `subscription:${opts.subscriptionId ?? "x"}-${RUN_ID}`,
    status: "queued",
    retryCount: 0,
    metadata: meta,
  }).returning();
  return row.id;
}

const sendOk = (id = "msg_ok"): EmailDispatchResult => ({
  outboxId: `outbox_${id}`,
  messageId: id,
  status: "sent",
  attachmentDocumentIds: [],
});
const sendFail = (reason = "resend_503"): EmailDispatchResult => ({
  outboxId: null,
  messageId: null,
  status: "failed",
  reason,
  attachmentDocumentIds: [],
});

// --- 1. Happy path -------------------------------------------------------

dbTest("happy-path: dispatcher kalles med subscription_winback + variables, raden markeres sent", async () => {
  const customer = await seedCustomer();
  const subId = await seedSubscription(customer.id);
  const rowId = await seedWinbackRow({ subscriptionId: subId, customerId: customer.id });

  const calls: SendCustomerEmailArgs[] = [];
  const sender: WinbackEmailSender = async (args) => {
    calls.push(args);
    return sendOk("msg_winback_happy");
  };

  const r = await processCommunicationOutboxFlush({ emailSender: sender });
  assert.equal(r.processed, 1);
  assert.equal(r.sent, 1);
  assert.equal(r.failed, 0);
  assert.equal(r.retried, 0);

  // Dispatcher fikk riktig kind + payload
  assert.equal(calls.length, 1, "dispatcher skal være kalt nøyaktig én gang");
  assert.equal(calls[0].kind, "subscription_winback");
  assert.equal(calls[0].customerId, customer.id);
  assert.equal(calls[0].variables?.discountPct, "15", "discountPct skal speiles fra metadata");
  assert.match(String(calls[0].variables?.reactivateUrl ?? ""), /\/min-side\/abonnement\?reaktiver=1$/);
  assert.match(String(calls[0].variables?.minSideUrl ?? ""), /\/min-side$/);

  // Source-raden er oppdatert: status=sent, messageId i metadata,
  // recipient bytta fra placeholder til ekte e-post.
  const [row] = await db.select().from(communicationLogs).where(eq(communicationLogs.id, rowId));
  assert.equal(row.status, "sent");
  assert.equal(row.recipientAddress, customer.email);
  assert.equal(row.errorMessage, null);
  assert.equal(row.nextRetryAt, null);
  const meta = row.metadata as Record<string, unknown>;
  assert.equal(meta.messageId, "msg_winback_happy");
  assert.equal(meta.outboxId, "outbox_msg_winback_happy");
  assert.equal(meta.dispatchStatus, "sent");
});

// --- 2. Missing customer (permanent skip) -------------------------------

dbTest("missing customer: rad uten oppslagbar kunde feiler permanent uten å kalle dispatcher", async () => {
  const rowId = await seedWinbackRow({
    subscriptionId: `sub_does_not_exist_${RUN_ID}`,
    // ingen customerId i metadata → flushen skal slå opp og feile
  });

  const sender: WinbackEmailSender = async () => {
    throw new Error("dispatcher skulle ikke vært kalt for permanent skip");
  };

  const r = await processCommunicationOutboxFlush({ emailSender: sender });
  assert.equal(r.processed, 1);
  assert.equal(r.failed, 1, "raden skal markeres permanent failed");
  assert.equal(r.retried, 0, "ingen retry-scheduling for permanent skip");
  assert.equal(r.sent, 0);

  const [row] = await db.select().from(communicationLogs).where(eq(communicationLogs.id, rowId));
  assert.equal(row.status, "failed");
  assert.equal(row.errorMessage, "missing_customer_id");
  assert.equal(row.nextRetryAt, null);
  assert.equal(row.retryCount, 0, "retryCount skal være urørt — dette er ikke et send-forsøk");
});

// --- 3. Dispatcher failure (forbigående) → retry schedulert -------------

dbTest("dispatcher-failure: raden markeres for retry (queued, retryCount bumpet, nextRetryAt satt) — ikke permanent failed", async () => {
  const customer = await seedCustomer();
  const subId = await seedSubscription(customer.id);
  const rowId = await seedWinbackRow({ subscriptionId: subId, customerId: customer.id });

  let calls = 0;
  const sender: WinbackEmailSender = async () => {
    calls++;
    return sendFail("resend_503");
  };

  const t0 = new Date("2026-05-05T10:00:00Z");
  const r = await processCommunicationOutboxFlush({ emailSender: sender, now: t0 });
  assert.equal(r.processed, 1);
  assert.equal(r.retried, 1);
  assert.equal(r.failed, 0, "ett enkelt mislykket forsøk skal IKKE bli permanent failed");
  assert.equal(r.sent, 0);
  assert.equal(calls, 1);

  const [row] = await db.select().from(communicationLogs).where(eq(communicationLogs.id, rowId));
  assert.equal(row.status, "queued", "status skal forbli queued så neste flush plukker den opp");
  assert.equal(row.retryCount, 1, "retryCount skal være bumpet");
  assert.ok(row.nextRetryAt, "nextRetryAt skal være satt fram i tid");
  assert.ok(row.nextRetryAt!.getTime() > t0.getTime(), "nextRetryAt skal ligge etter `now`");
  assert.match(String(row.errorMessage ?? ""), /resend_503/);
  const meta = row.metadata as Record<string, unknown>;
  assert.match(String(meta.lastError ?? ""), /resend_503/, "siste feil skal logges i metadata");
});
