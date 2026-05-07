// Task #1143 — Integrasjonstester for `processInvoiceRemindersFlush`.
//
// Samme tre-trinn-mønster som `outbox-flush.test.ts`:
//   1) Wiring (uten DB) — scheduler/index.ts importerer og kaller
//      flushen, og labelen står i `executed`-listen.
//   2) Happy-path (DB) — seedet inkasso-rad → dispatcher kalles med
//      kind=`inkasso_notice` + variables → raden får `emailMessageId`.
//   3) Manglende kunde / dispatcher-feil (DB) — faktura uten mottaker
//      hopper over (skipped, retryCount urørt). Dispatcher-feil
//      schedulerer retry (snapshot.flushError satt, nextRetryAt fram
//      i tid, IKKE flushFinalFailedAt enda).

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
import { invoiceReminders } from "@shared/schema/billing";
import { invoices } from "@shared/schema/fronts";
import { customers } from "@shared/schema/orders";
import {
  processInvoiceRemindersFlush,
  type InkassoCustomerEmailSender,
} from "./invoice-reminders";
import type {
  EmailDispatchResult,
  SendCustomerEmailArgs,
} from "../services/email/dispatcher";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..");

// --- Wiring (alltid på, ingen DB) ---------------------------------------

nodeTest("scheduler/index.ts importerer og kaller processInvoiceRemindersFlush", () => {
  const src = readFileSync(path.join(ROOT, "server/scheduler/index.ts"), "utf8");
  assert.match(
    src,
    /processInvoiceRemindersFlush.*await import\("\.\.\/jobs\/invoice-reminders"\)/s,
    "scheduler/index.ts må importere inkasso-flushen",
  );
  assert.match(src, /processInvoiceRemindersFlush\(\)/);
  assert.match(src, /"InvoiceRemindersFlush"/);
});

// --- Atferds-tester (krever DB) -----------------------------------------

const SKIP_REASON: string | null = process.env.DATABASE_URL
  ? null
  : "DATABASE_URL er ikke satt — hopper over invoice-reminders-tester (krever Postgres).";

type TestBody = (t: unknown) => unknown | Promise<unknown>;
type HookBody = () => unknown | Promise<unknown>;

// Tverr-prosess-serialisering — se kommentar i outbox-flush.test.ts.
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

const RUN_ID = `t1143_inkasso_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
let counter = 0;
const nextMarker = () => `${RUN_ID}_${(++counter).toString(36)}`;

async function cleanupAll(opts: { widePrefixSweep?: boolean } = {}): Promise<void> {
  // widePrefixSweep: rydd alle leftovers fra denne testfilen OG fra
  // søsken-test-filer som ofte krasjer/lekker (`retry-policy.integration.
  // test.ts` med t1147_-prefiks). Uten dette plukker
  // `processInvoiceRemindersFlush` opp seedede rader fra parallelle test-
  // filer og happy-path-en feiler med `processed != 1`.
  if (opts.widePrefixSweep) {
    for (const prefix of ["t1143_inkasso_", "t1147_"]) {
      const pat = `%${prefix}%`;
      await db.execute(sql`DELETE FROM invoice_reminders WHERE snapshot::text LIKE ${pat}`);
      await db.execute(sql`DELETE FROM invoices WHERE notes LIKE ${pat}`);
      await db.execute(sql`DELETE FROM customers WHERE fraud_flags LIKE ${pat} OR email LIKE ${pat}`);
    }
    return;
  }
  await db.execute(sql`DELETE FROM invoice_reminders WHERE snapshot::text LIKE ${`%${RUN_ID}%`}`);
  await db.execute(sql`DELETE FROM invoices WHERE notes LIKE ${`%${RUN_ID}%`}`);
  await db.execute(sql`DELETE FROM customers WHERE fraud_flags LIKE ${`%${RUN_ID}%`} OR email LIKE ${`%${RUN_ID}%`}`);
}

dbBefore(async () => { await cleanupAll({ widePrefixSweep: true }); });
dbAfterEach(async () => { await cleanupAll(); });
dbAfter(async () => {
  await cleanupAll();
  await pool.end().catch(() => {});
});

async function seedCustomer(): Promise<{ id: string; email: string | null }> {
  const marker = nextMarker();
  const uniq = `${counter}${Math.floor(Math.random() * 1_000_000)}`.padStart(9, "0").slice(0, 9);
  const phone = `+47${uniq}`;
  const email = `inkasso-${marker}@test.local`;
  const [row] = await db.insert(customers).values({
    phone,
    email,
    firstName: "Per",
    lastName: "Test",
    fraudFlags: `runMarker=${RUN_ID}`,
  }).returning();
  return { id: row.id, email };
}

async function seedReminder(opts: {
  customerId?: string | null;
}): Promise<{ reminderId: string; invoiceId: string }> {
  const marker = nextMarker();
  // Faktura uten orderId → flushen velger customer-email-stien.
  const [inv] = await db.insert(invoices).values({
    customerId: opts.customerId ?? null,
    invoiceNumber: `INV_${marker}`,
    notes: `runMarker=${RUN_ID}`,
    amount: 64400,
    status: "overdue",
  }).returning();
  const [rem] = await db.insert(invoiceReminders).values({
    invoiceId: inv.id,
    kind: "inkasso_notice",
    channel: "email",
    retryCount: 0,
    snapshot: { runMarker: RUN_ID, kid: "1234567890" },
    dueByLawAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
  }).returning();
  return { reminderId: rem.id, invoiceId: inv.id };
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

dbTest("happy-path: dispatcher kalles med inkasso_notice + variables, raden får emailMessageId", async () => {
  const customer = await seedCustomer();
  const { reminderId, invoiceId } = await seedReminder({ customerId: customer.id });

  const calls: SendCustomerEmailArgs[] = [];
  const sender: InkassoCustomerEmailSender = async (args) => {
    calls.push(args);
    return sendOk("msg_inkasso_happy");
  };

  const r = await processInvoiceRemindersFlush({ customerEmailSender: sender });
  assert.equal(r.processed, 1);
  assert.equal(r.sent, 1);
  assert.equal(r.failed, 0);
  assert.equal(r.retried, 0);
  assert.equal(r.skipped, 0);

  assert.equal(calls.length, 1);
  assert.equal(calls[0].kind, "inkasso_notice");
  assert.equal(calls[0].customerId, customer.id);
  assert.equal(calls[0].variables?.firstName, "Per", "firstName skal slås opp fra customers");
  assert.match(String(calls[0].variables?.invoiceTotalFormatted ?? ""), /644/, "beløp skal være formattert NOK");
  assert.equal(calls[0].variables?.kid, "1234567890", "kid skal speiles fra snapshot");

  const [row] = await db.select().from(invoiceReminders).where(eq(invoiceReminders.id, reminderId));
  assert.equal(row.emailMessageId, "msg_inkasso_happy", "emailMessageId skal være persistert (idempotens-nøkkel)");
  assert.equal(row.nextRetryAt, null);
  const snap = row.snapshot as Record<string, unknown>;
  assert.ok(snap.flushedAt, "snapshot.flushedAt skal være satt");
  assert.equal(snap.dispatchStatus, "sent");
  assert.equal(snap.outboxId, "outbox_msg_inkasso_happy");
  assert.equal(invoiceId, row.invoiceId);
});

// --- 2. Missing customer (skipped, ingen dispatcher-kall) ---------------

dbTest("missing customer: faktura uten orderId og uten customerId blir skipped — dispatcher kalles ikke", async () => {
  const { reminderId } = await seedReminder({ customerId: null });

  const sender: InkassoCustomerEmailSender = async () => {
    throw new Error("dispatcher skulle ikke vært kalt — ingen mottaker");
  };

  const r = await processInvoiceRemindersFlush({ customerEmailSender: sender });
  assert.equal(r.processed, 1);
  assert.equal(r.skipped, 1, "raden skal telles som skippet (no_recipient)");
  assert.equal(r.sent, 0);
  assert.equal(r.retried, 0);
  assert.equal(r.failed, 0);

  const [row] = await db.select().from(invoiceReminders).where(eq(invoiceReminders.id, reminderId));
  assert.equal(row.emailMessageId, null);
  assert.equal(row.nextRetryAt, null);
  assert.equal(row.retryCount, 0, "retryCount skal være urørt — ikke et send-forsøk");
  const snap = row.snapshot as Record<string, unknown>;
  assert.equal(snap.flushSkipped, "no_recipient", "snapshot skal markere skip-grunnen");
});

// --- 3. Dispatcher failure → retry schedulert ---------------------------

dbTest("dispatcher-failure: raden schedulerer retry (retryCount bumpet, nextRetryAt satt) — IKKE flushFinalFailedAt", async () => {
  const customer = await seedCustomer();
  const { reminderId } = await seedReminder({ customerId: customer.id });

  let calls = 0;
  const sender: InkassoCustomerEmailSender = async () => {
    calls++;
    return sendFail("resend_503");
  };

  const t0 = new Date("2026-05-05T10:00:00Z");
  const r = await processInvoiceRemindersFlush({ customerEmailSender: sender, now: t0 });
  assert.equal(r.processed, 1);
  assert.equal(r.retried, 1);
  assert.equal(r.failed, 0, "ett enkelt mislykket forsøk skal IKKE bli permanent failed");
  assert.equal(r.sent, 0);
  assert.equal(calls, 1);

  const [row] = await db.select().from(invoiceReminders).where(eq(invoiceReminders.id, reminderId));
  assert.equal(row.emailMessageId, null, "ingen messageId siden utsending feilet");
  assert.equal(row.retryCount, 1, "retryCount skal være bumpet");
  assert.ok(row.nextRetryAt, "nextRetryAt skal være satt");
  assert.ok(row.nextRetryAt!.getTime() > t0.getTime(), "nextRetryAt skal ligge etter `now`");
  const snap = row.snapshot as Record<string, unknown>;
  assert.match(String(snap.flushError ?? ""), /resend_503/, "snapshot.flushError skal logge feilen");
  assert.ok(!snap.flushFinalFailedAt, "skal IKKE være final-failed enda");
});
