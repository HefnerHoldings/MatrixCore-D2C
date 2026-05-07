// Task #1147 — Integrasjonstester for retry/backoff-flushen.
//
// Dekker tre klasser av oppførsel som Task #1142 introduserte:
//
//   1) Forbigående Resend-feil → raden retryes med backoff og blir
//      faktisk re-sendt på neste flush.
//   2) Etter MAX_ATTEMPTS forsøk markeres raden permanent feilet,
//      og daily-alert-jobben (`processFlushFailureAlerts`) lager
//      én admin-notifikasjon — som er idempotent ved gjenkjøring.
//   3) Permanente skip-grunner (no_recipient_email,
//      missing_customer_id) retryes ALDRI — de feiler med en gang.
//
// Vi treffer ekte Postgres for å verifisere at SQL-oppdateringene
// (status, retryCount, nextRetryAt, snapshot/metadata) faktisk
// landes — det er der regresjoner sniker seg inn. E-postsenderen
// stubbes via DI-seamen (opts.emailSender / opts.customerEmailSender)
// så vi aldri treffer Resend.

import { test as nodeTest, before as nodeBefore, after as nodeAfter, afterEach as nodeAfterEach } from "node:test";
import { strict as assert } from "node:assert";
import { sql, eq, and, gte } from "drizzle-orm";

import { db, pool } from "../db";
import {
  communicationLogs,
  adminNotifications,
} from "@shared/schema";
import { customers, subscriptions } from "@shared/schema/orders";
import { invoiceReminders } from "@shared/schema/billing";
import { invoices } from "@shared/schema/fronts";

import {
  processCommunicationOutboxFlush,
  type WinbackEmailSender,
} from "./outbox-flush";
import {
  processInvoiceRemindersFlush,
  type InkassoCustomerEmailSender,
  type InkassoOrderEmailSender,
} from "./invoice-reminders";
import { processFlushFailureAlerts } from "../scheduler/flush-failure-alerts";
import { MAX_ATTEMPTS, BACKOFF_MS } from "./retry-policy";
import type { EmailDispatchResult } from "../services/email/dispatcher";

// ---------------------------------------------------------------------------
// DB-availability guard — samme mønster som
// `automation-runners.integration.test.ts`. Uten DATABASE_URL skipper vi
// hele suiten med tydelig melding.
// ---------------------------------------------------------------------------
const SKIP_REASON: string | null = process.env.DATABASE_URL
  ? null
  : "DATABASE_URL er ikke satt — hopper over retry-policy-integrasjonstester (krever Postgres).";

type TestBody = (t: unknown) => unknown | Promise<unknown>;
type HookBody = () => unknown | Promise<unknown>;

// Tverr-prosess-serialisering: node:test kjører testfiler parallelt, og
// både win-back- og inkasso-flushen opererer globalt på sine respektive
// tabeller. Uten lås ville parallelle testfiler (f.eks.
// `outbox-flush.test.ts` og `invoice-reminders.test.ts`) plukke opp våre
// seedede rader og kalle SIN stub på dem. Vi bruker derfor en delt PG
// advisory-lock med samme nøkkel i alle flush-relaterte testfiler.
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

function test(name: string, fn: TestBody): void {
  if (SKIP_REASON) {
    nodeTest(name, { skip: SKIP_REASON }, fn as never);
    return;
  }
  nodeTest(name, (async (t: unknown) => {
    await withFlushLock(async () => { await fn(t); });
  }) as never);
}
function before(fn: HookBody): void { if (!SKIP_REASON) nodeBefore(fn); }
function after(fn: HookBody): void { if (!SKIP_REASON) nodeAfter(fn); }
function afterEach(fn: HookBody): void { if (!SKIP_REASON) nodeAfterEach(fn); }

// Test-run-marker — alle ressurser opprettet i denne kjøringen får
// markeren bakt inn så cleanup ikke berører andre tester sine rader.
const RUN_ID = `t1147_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
let counter = 0;
const nextMarker = () => `${RUN_ID}_${(++counter).toString(36)}`;

before(async () => { await cleanupAll({ widePrefixSweep: true }); });
after(async () => {
  await cleanupAll({ widePrefixSweep: true });
  await pool.end().catch(() => {});
});
// Hver test MÅ rydde opp etter seg — uten dette lekker invoice_reminders-
// rader til parallelle test-filer (f.eks. invoice-reminders.test.ts) som
// kjører `processInvoiceRemindersFlush` og fanger opp våre seedede rader.
afterEach(async () => { await cleanupAll(); });

async function cleanupAll(opts: { widePrefixSweep?: boolean } = {}): Promise<void> {
  // Default: bare denne kjøringens rader (RUN_ID-filter).
  // widePrefixSweep: rydd også leftovers fra tidligere krasjede kjøringer
  // av denne testfilen (alle rader med t1147_-prefiks). Brukes i suite-
  // start/stop slik at en tidligere krasj ikke forurenser neste run.
  const pat = opts.widePrefixSweep ? `%t1147_%` : `%${RUN_ID}%`;
  await db.execute(sql`DELETE FROM communication_logs WHERE metadata::text LIKE ${pat} OR recipient_address LIKE ${pat}`);
  await db.execute(sql`DELETE FROM admin_notifications WHERE message LIKE ${pat} OR title LIKE ${pat}`);
  await db.execute(sql`DELETE FROM invoice_reminders WHERE snapshot::text LIKE ${pat}`);
  await db.execute(sql`DELETE FROM invoices WHERE notes LIKE ${pat}`);
  await db.execute(sql`DELETE FROM subscriptions WHERE woo_subscription_id LIKE ${pat}`);
  await db.execute(sql`DELETE FROM customers WHERE fraud_flags LIKE ${pat} OR email LIKE ${pat}`);
}

// ---------------------------------------------------------------------------
// Stub-byggere — returnerer en queue av planlagte resultater. Hvert kall
// poppes fra fronten; testen kan dermed asserte at akkurat så mange kall
// ble gjort som forventet.
// ---------------------------------------------------------------------------
function buildEmailSender(results: EmailDispatchResult[]): {
  sender: WinbackEmailSender & InkassoCustomerEmailSender;
  calls: Array<{ kind: string; customerId?: string }>;
} {
  const calls: Array<{ kind: string; customerId?: string }> = [];
  const queue = [...results];
  const sender = (async (args: { kind: string; customerId?: string }) => {
    calls.push({ kind: args.kind, customerId: args.customerId });
    const next = queue.shift();
    if (!next) {
      throw new Error(`buildEmailSender: ingen flere planlagte resultater (kall #${calls.length})`);
    }
    return next;
  }) as WinbackEmailSender & InkassoCustomerEmailSender;
  return { sender, calls };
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

// ---------------------------------------------------------------------------
// Helpers for å seede testdata.
// ---------------------------------------------------------------------------
async function seedCustomer(opts: { withEmail?: boolean } = {}): Promise<{ id: string; email: string | null }> {
  const marker = nextMarker();
  // Phone unique-constraint på customers krever at hver seedet kunde
  // får et unikt nummer. Vi bruker counter + tilfeldige siffer slik at
  // parallelle test-runs ikke kolliderer heller.
  const uniq = `${counter}${Math.floor(Math.random() * 1_000_000)}`.padStart(9, "0").slice(0, 9);
  const phone = `+47${uniq}`;
  const email = opts.withEmail === false ? null : `winback-${marker}@test.local`;
  // Bake RUN_ID inn i fraudFlags så cleanup-en finner BÅDE kunder med
  // og uten e-post (null-email-radene matchet ikke email-LIKE-filteret).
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
  retryCount?: number;
  nextRetryAt?: Date | null;
  recipient?: string;
}): Promise<string> {
  const meta: Record<string, unknown> = { runMarker: RUN_ID };
  if (opts.subscriptionId) meta.subscriptionId = opts.subscriptionId;
  if (opts.customerId) meta.customerId = opts.customerId;
  meta.discountPct = 15;
  const [row] = await db.insert(communicationLogs).values({
    channel: "email",
    type: "subscription_winback",
    recipientAddress: opts.recipient ?? `subscription:${opts.subscriptionId ?? "x"}-${RUN_ID}`,
    status: "queued",
    retryCount: opts.retryCount ?? 0,
    nextRetryAt: opts.nextRetryAt ?? null,
    metadata: meta,
  }).returning();
  return row.id;
}

// ---------------------------------------------------------------------------
// 1. Win-back: forbigående feil → retry → faktisk re-sendt
// ---------------------------------------------------------------------------
test("outbox-flush: forbigående Resend-feil schedulerer retry, neste flush re-sender og markerer sent", async () => {
  const customer = await seedCustomer();
  const subId = await seedSubscription(customer.id);
  const rowId = await seedWinbackRow({ subscriptionId: subId, customerId: customer.id });

  // Plan: første kall feiler (resend_503), andre kall lykkes.
  const { sender, calls } = buildEmailSender([sendFail("resend_503"), sendOk("msg_winback_ok")]);

  // ---- Flush #1 — forventer retry, IKKE sent ----
  const t0 = new Date("2026-05-05T10:00:00Z");
  const r1 = await processCommunicationOutboxFlush({ now: t0, emailSender: sender });
  assert.equal(r1.processed, 1, "skal plukke opp én rad");
  assert.equal(r1.retried, 1, "raden skal være schedulert for retry");
  assert.equal(r1.sent, 0, "ingen rader skal være sendt enda");
  assert.equal(r1.failed, 0, "raden skal IKKE være permanent feilet etter ett mislykket forsøk");
  assert.equal(calls.length, 1, "stubben skal være kalt nøyaktig én gang");

  const [afterFirst] = await db.select().from(communicationLogs).where(eq(communicationLogs.id, rowId));
  assert.equal(afterFirst.status, "queued", "status skal forbli queued så neste flush plukker den opp");
  assert.equal(afterFirst.retryCount, 1, "retryCount skal være bumpet til 1");
  assert.ok(afterFirst.nextRetryAt, "nextRetryAt skal være satt");
  // Backoff #1 = BACKOFF_MS[0] = 15min. Sjekk at vi har minst 14 min framover.
  assert.ok(
    afterFirst.nextRetryAt!.getTime() - t0.getTime() >= BACKOFF_MS[0] - 1000,
    "nextRetryAt skal ligge ~15 min fram i tid (første backoff-trinn)",
  );

  // ---- Flush #1.5 — kjør på samme tidspunkt: backoff-vinduet er ikke
  // utløpt, så raden skal IKKE plukkes opp på nytt. ----
  const r1b = await processCommunicationOutboxFlush({ now: t0, emailSender: sender });
  assert.equal(r1b.processed, 0, "raden skal være låst ute til nextRetryAt har passert");
  assert.equal(calls.length, 1, "stubben skal ikke være kalt på nytt");

  // ---- Flush #2 — etter at backoff-vinduet er passert ----
  const t1 = new Date(afterFirst.nextRetryAt!.getTime() + 1000);
  const r2 = await processCommunicationOutboxFlush({ now: t1, emailSender: sender });
  assert.equal(r2.processed, 1, "skal plukke opp den retry-klare raden");
  assert.equal(r2.sent, 1, "andre forsøk skal lykkes");
  assert.equal(r2.retried, 0);
  assert.equal(r2.failed, 0);
  assert.equal(calls.length, 2, "stubben skal nå være kalt totalt to ganger");

  const [afterSecond] = await db.select().from(communicationLogs).where(eq(communicationLogs.id, rowId));
  assert.equal(afterSecond.status, "sent", "raden skal være markert sent");
  assert.equal(afterSecond.recipientAddress, customer.email, "recipient skal være oppdatert til ekte e-post");
  assert.equal(afterSecond.nextRetryAt, null, "nextRetryAt skal være ryddet etter suksess");
  const meta = afterSecond.metadata as Record<string, unknown>;
  assert.equal(meta.messageId, "msg_winback_ok", "messageId fra dispatcheren skal være persistert");
});

// ---------------------------------------------------------------------------
// 2. Win-back: permanent failed etter MAX_ATTEMPTS + idempotent alert
// ---------------------------------------------------------------------------
test("outbox-flush: etter MAX_ATTEMPTS feilede forsøk markeres raden permanent failed, og processFlushFailureAlerts varsler én gang (idempotent)", async () => {
  const customer = await seedCustomer();
  const subId = await seedSubscription(customer.id);
  // Seed med retryCount = MAX_ATTEMPTS - 1 så ETT forsøk til vil være
  // det siste — som skal markere raden permanent failed.
  const rowId = await seedWinbackRow({
    subscriptionId: subId,
    customerId: customer.id,
    retryCount: MAX_ATTEMPTS - 1,
  });
  const { sender, calls } = buildEmailSender([sendFail("resend_down_final")]);

  const t0 = new Date("2026-05-05T10:00:00Z");
  const r = await processCommunicationOutboxFlush({ now: t0, emailSender: sender });
  assert.equal(r.processed, 1);
  assert.equal(r.failed, 1, "siste forsøk uten suksess skal bli permanent failed");
  assert.equal(r.retried, 0);
  assert.equal(calls.length, 1);

  const [row] = await db.select().from(communicationLogs).where(eq(communicationLogs.id, rowId));
  assert.equal(row.status, "failed", "status skal være permanent failed");
  assert.equal(row.retryCount, MAX_ATTEMPTS, "retryCount skal nå MAX_ATTEMPTS");
  assert.equal(row.nextRetryAt, null, "nextRetryAt skal være ryddet — ingen flere forsøk planlagt");

  // ---- Daily alert-jobb — første kjøring skal lage én admin-notifikasjon ----
  const since = new Date(Date.now() - 1000);
  const a1 = await processFlushFailureAlerts();
  assert.ok(a1.winbackFinalFailed >= 1, "skal telle minst vår rad som final-failed");
  assert.ok(a1.notificationsCreated >= 1, "skal lage minst én notifikasjon");

  // Verifiser at det faktisk havnet en admin_notification i DB. Vi
  // matcher på vår RUN_ID-marker som ligger i recipientAddress (og
  // dermed i meldingen via sample-id).
  const notifs = await db
    .select()
    .from(adminNotifications)
    .where(and(
      eq(adminNotifications.type, "automation_failed"),
      gte(adminNotifications.createdAt, since),
    ));
  // Notifikasjonen refererer til samples (id), ikke RUN_ID — så vi
  // sjekker bare at minst én ble laget i tidsvinduet.
  assert.ok(notifs.length >= 1, "minst én automation_failed-notifikasjon skal være opprettet");

  // ---- Daily alert-jobb — andre kjøring skal være idempotent ----
  // (raden er allerede markert med alertedAt i metadata, så den skal
  // ikke generere en ny notifikasjon).
  const sinceB = new Date();
  await new Promise((r) => setTimeout(r, 5));
  const a2 = await processFlushFailureAlerts();
  assert.equal(a2.winbackFinalFailed, 0, "vår rad skal være filtrert ut som allerede varslet");
  // Vi sjekker også at INGEN ny notifikasjon ble laget for vår rad
  // (andre tester kan kjøre parallelt, så vi filtrerer på createdAt).
  const notifs2 = await db
    .select()
    .from(adminNotifications)
    .where(and(
      eq(adminNotifications.type, "automation_failed"),
      gte(adminNotifications.createdAt, sinceB),
    ));
  // Det kan finnes inkasso-notifikasjoner fra a2 hvis andre tester
  // har seedet inkasso-rader, men vi vet at vår winback-rad ikke skal
  // bidra. Sjekk derfor på meta.alertedAt på selve raden.
  const [refreshed] = await db.select().from(communicationLogs).where(eq(communicationLogs.id, rowId));
  const refreshedMeta = refreshed.metadata as Record<string, unknown>;
  assert.ok(refreshedMeta.alertedAt, "raden skal være markert alertedAt etter første alert-runde");
  // Alle nye notifikasjoner i sinceB-vinduet må refererer til ANDRE
  // rader (eller inkasso) — vår rad skal ikke generere flere.
  for (const n of notifs2) {
    assert.ok(
      !n.message.includes(rowId),
      `andre alert-kjøring skal ikke nevne vår rad-id ${rowId} på nytt`,
    );
  }
});

// ---------------------------------------------------------------------------
// 3. Win-back: permanente skip-grunner skal IKKE retryes
// ---------------------------------------------------------------------------
test("outbox-flush: missing_customer_id markeres permanent failed med en gang (ingen retry-scheduling)", async () => {
  // Rad med subscriptionId som peker på en ikke-eksisterende sub →
  // outbox-flushen finner ingen customerId og må gi opp.
  const rowId = await seedWinbackRow({
    subscriptionId: `sub_does_not_exist_${RUN_ID}`,
    // ingen customerId i meta
  });

  // Bygg en sender som ALDRI skal kalles. Hvis testen ender opp med
  // å kalle den, kaster vi → testen feiler.
  const sender: WinbackEmailSender = async () => {
    throw new Error("emailSender skulle ikke vært kalt for permanent skip");
  };

  const r = await processCommunicationOutboxFlush({ emailSender: sender });
  assert.equal(r.processed, 1);
  assert.equal(r.failed, 1, "raden skal markeres permanent failed (ikke retry)");
  assert.equal(r.retried, 0, "ingen retry-scheduling for permanent skip");

  const [row] = await db.select().from(communicationLogs).where(eq(communicationLogs.id, rowId));
  assert.equal(row.status, "failed");
  assert.equal(row.errorMessage, "missing_customer_id");
  assert.equal(row.nextRetryAt, null, "nextRetryAt skal være null — ingen forsøk planlagt");
  // retryCount skal være urørt (vi BUMPET den ikke siden dette ikke er
  // et send-forsøk men en permanent skip).
  assert.equal(row.retryCount, 0);
});

test("outbox-flush: no_recipient_email markeres permanent failed uten retry", async () => {
  const customer = await seedCustomer({ withEmail: false });
  const subId = await seedSubscription(customer.id);
  const rowId = await seedWinbackRow({ subscriptionId: subId, customerId: customer.id });

  const sender: WinbackEmailSender = async () => {
    throw new Error("emailSender skulle ikke vært kalt — kunden har ingen e-post");
  };

  const r = await processCommunicationOutboxFlush({ emailSender: sender });
  assert.equal(r.failed, 1, "raden skal markeres permanent failed");
  assert.equal(r.retried, 0);

  const [row] = await db.select().from(communicationLogs).where(eq(communicationLogs.id, rowId));
  assert.equal(row.status, "failed");
  assert.equal(row.errorMessage, "no_recipient_email");
  assert.equal(row.nextRetryAt, null);
});

// ---------------------------------------------------------------------------
// 4. Inkasso: forbigående feil → retry → re-sendt
// ---------------------------------------------------------------------------
async function seedInkassoReminder(opts: {
  customerId: string;
  retryCount?: number;
  orderId?: string;
}): Promise<{ reminderId: string; invoiceId: string }> {
  const marker = nextMarker();
  // Lag en faktura UTEN orderId så flushen velger customerEmailSender-stien
  // (vi stubber bare den; orderEmailSender-stien dekkes av sin egen sti
  // via samme retry-logikk). Hvis `orderId` settes, velger flushen
  // orderEmailSender-stien i stedet (Task #1148-dekning).
  const [inv] = await db.insert(invoices).values({
    customerId: opts.customerId,
    orderId: opts.orderId ?? null,
    invoiceNumber: `INV_${marker}`,
    notes: `runMarker=${RUN_ID}`,
    amount: 64400,
    status: "overdue",
  }).returning();
  const [rem] = await db.insert(invoiceReminders).values({
    invoiceId: inv.id,
    kind: "inkasso_notice",
    channel: "email",
    retryCount: opts.retryCount ?? 0,
    snapshot: { runMarker: RUN_ID, kid: "1234567890" },
    dueByLawAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
  }).returning();
  return { reminderId: rem.id, invoiceId: inv.id };
}

test("invoice-reminders: forbigående feil schedulerer retry, neste flush sender og persister emailMessageId", async () => {
  const customer = await seedCustomer();
  const { reminderId } = await seedInkassoReminder({ customerId: customer.id });
  const { sender, calls } = buildEmailSender([sendFail("resend_503"), sendOk("msg_inkasso_ok")]);

  const t0 = new Date("2026-05-05T10:00:00Z");
  const r1 = await processInvoiceRemindersFlush({ now: t0, customerEmailSender: sender });
  assert.equal(r1.processed, 1);
  assert.equal(r1.retried, 1);
  assert.equal(r1.sent, 0);
  assert.equal(calls.length, 1);

  const [after1] = await db.select().from(invoiceReminders).where(eq(invoiceReminders.id, reminderId));
  assert.equal(after1.retryCount, 1);
  assert.ok(after1.nextRetryAt, "nextRetryAt skal være satt");
  assert.equal(after1.emailMessageId, null, "emailMessageId skal IKKE settes ved feil");
  const snap1 = after1.snapshot as Record<string, unknown>;
  assert.ok(snap1.flushError, "snapshot skal logge feilen");
  assert.ok(!snap1.flushFinalFailedAt, "skal ikke være final-failed enda");

  // Flush #2 etter backoff-vinduet
  const t1 = new Date(after1.nextRetryAt!.getTime() + 1000);
  const r2 = await processInvoiceRemindersFlush({ now: t1, customerEmailSender: sender });
  assert.equal(r2.sent, 1, "andre forsøk skal lykkes");
  assert.equal(calls.length, 2);

  const [after2] = await db.select().from(invoiceReminders).where(eq(invoiceReminders.id, reminderId));
  assert.equal(after2.emailMessageId, "msg_inkasso_ok", "emailMessageId skal være persistert");
  assert.equal(after2.nextRetryAt, null, "nextRetryAt skal være ryddet etter suksess");
});

// ---------------------------------------------------------------------------
// 5. Inkasso: permanent failed etter MAX → daily-alert lager én notifikasjon
// ---------------------------------------------------------------------------
test("invoice-reminders: etter MAX_ATTEMPTS permanent failed, og processFlushFailureAlerts varsler én gang (idempotent)", async () => {
  const customer = await seedCustomer();
  const { reminderId } = await seedInkassoReminder({
    customerId: customer.id,
    retryCount: MAX_ATTEMPTS - 1,
  });
  const { sender } = buildEmailSender([sendFail("resend_down")]);

  const r = await processInvoiceRemindersFlush({ customerEmailSender: sender });
  assert.equal(r.failed, 1);
  assert.equal(r.retried, 0);

  const [row] = await db.select().from(invoiceReminders).where(eq(invoiceReminders.id, reminderId));
  assert.equal(row.retryCount, MAX_ATTEMPTS);
  assert.equal(row.emailMessageId, null, "utsending lyktes aldri");
  const snap = row.snapshot as Record<string, unknown>;
  assert.ok(snap.flushFinalFailedAt, "snapshot.flushFinalFailedAt skal være satt");

  // Daily-alert: første kjøring varsler.
  const a1 = await processFlushFailureAlerts();
  assert.ok(a1.inkassoFinalFailed >= 1);
  assert.ok(a1.notificationsCreated >= 1);

  // Idempotent: andre kjøring skal IKKE telle vår rad på nytt.
  const a2 = await processFlushFailureAlerts();
  assert.equal(a2.inkassoFinalFailed, 0, "vår rad skal være filtrert som allerede varslet");

  const [refreshed] = await db.select().from(invoiceReminders).where(eq(invoiceReminders.id, reminderId));
  const refreshedSnap = refreshed.snapshot as Record<string, unknown>;
  assert.ok(refreshedSnap.alertedAt, "snapshot.alertedAt skal være satt etter første alert");
});

// ---------------------------------------------------------------------------
// 6. Inkasso via ORDRE-stien — Task #1148.
//
// De fleste fakturaer i produksjon har `orderId` satt, og da velger
// `processInvoiceRemindersFlush` `orderEmailSender` i stedet for
// `customerEmailSender` (se invoice-reminders.ts ~linje 263). Test #4/#5
// over dekker bare customer-stien (orderId=null). Denne testen seedeer en
// faktura MED orderId og verifiserer at samme retry/backoff-state-
// overganger gjelder via orderEmailSender-DI-seamen — én forbigående feil
// schedulerer retry med BACKOFF_MS[0], neste flush re-sender og
// persisterer emailMessageId akkurat som customer-stien.
// ---------------------------------------------------------------------------
test("invoice-reminders ordre-stien: forbigående feil → retry → re-sendt via orderEmailSender (samme state-overganger som kunde-stien)", async () => {
  const customer = await seedCustomer();
  // orderId er bare en varchar — flushen slår ikke opp orders-tabellen,
  // den sender bare orderId videre til orderEmailSender. Vi trenger
  // derfor ingen ekte order-rad for å trene retry-stien.
  const orderId = `order_${nextMarker()}`;
  const { reminderId } = await seedInkassoReminder({
    customerId: customer.id,
    orderId,
  });

  // Egen sender-stub for ordre-stien — speiler buildEmailSender, men
  // typet som InkassoOrderEmailSender. Verifiserer samtidig at
  // customerEmailSender ALDRI kalles for fakturaer som har orderId.
  const orderCalls: Array<{ orderId: string }> = [];
  const orderQueue: EmailDispatchResult[] = [sendFail("resend_503"), sendOk("msg_inkasso_order_ok")];
  const orderSender: InkassoOrderEmailSender = async (args) => {
    orderCalls.push({ orderId: args.orderId });
    const next = orderQueue.shift();
    if (!next) throw new Error(`orderSender: ingen flere planlagte resultater (kall #${orderCalls.length})`);
    return next;
  };
  const customerSender: InkassoCustomerEmailSender = async () => {
    throw new Error("customerEmailSender skulle ikke vært kalt — fakturaen har orderId");
  };

  // ---- Flush #1 — forventer retry, ikke sent ----
  const t0 = new Date("2026-05-05T11:00:00Z");
  const r1 = await processInvoiceRemindersFlush({
    now: t0,
    orderEmailSender: orderSender,
    customerEmailSender: customerSender,
  });
  assert.equal(r1.processed, 1);
  assert.equal(r1.retried, 1, "forbigående feil skal schedulere retry");
  assert.equal(r1.sent, 0);
  assert.equal(r1.failed, 0);
  assert.equal(orderCalls.length, 1, "orderEmailSender skal være kalt nøyaktig én gang");
  assert.equal(orderCalls[0].orderId, orderId, "orderId skal videreformidles til senderen");

  const [after1] = await db.select().from(invoiceReminders).where(eq(invoiceReminders.id, reminderId));
  assert.equal(after1.retryCount, 1, "retryCount skal være bumpet til 1 (samme som kunde-stien)");
  assert.ok(after1.nextRetryAt, "nextRetryAt skal være satt");
  assert.equal(after1.emailMessageId, null, "emailMessageId skal IKKE settes ved feil");
  assert.ok(
    after1.nextRetryAt!.getTime() - t0.getTime() >= BACKOFF_MS[0] - 1000,
    "nextRetryAt skal ligge ~15 min fram (samme første backoff-trinn som kunde-stien)",
  );
  const snap1 = after1.snapshot as Record<string, unknown>;
  assert.ok(snap1.flushError, "snapshot.flushError skal logge feilen");
  assert.ok(!snap1.flushFinalFailedAt, "skal ikke være final-failed etter ett mislykket forsøk");

  // ---- Flush #1.5 — backoff-vinduet ikke utløpt → ingen ny prosessering ----
  const r1b = await processInvoiceRemindersFlush({
    now: t0,
    orderEmailSender: orderSender,
    customerEmailSender: customerSender,
  });
  assert.equal(r1b.processed, 0, "raden skal være låst ute til nextRetryAt har passert");
  assert.equal(orderCalls.length, 1, "orderSender skal ikke være kalt på nytt");

  // ---- Flush #2 — etter backoff-vinduet ----
  const t1 = new Date(after1.nextRetryAt!.getTime() + 1000);
  const r2 = await processInvoiceRemindersFlush({
    now: t1,
    orderEmailSender: orderSender,
    customerEmailSender: customerSender,
  });
  assert.equal(r2.processed, 1);
  assert.equal(r2.sent, 1, "andre forsøk skal lykkes via ordre-stien");
  assert.equal(r2.retried, 0);
  assert.equal(r2.failed, 0);
  assert.equal(orderCalls.length, 2, "orderSender skal nå være kalt totalt to ganger");

  const [after2] = await db.select().from(invoiceReminders).where(eq(invoiceReminders.id, reminderId));
  assert.equal(
    after2.emailMessageId,
    "msg_inkasso_order_ok",
    "emailMessageId fra orderEmailSender skal være persistert (samme felt som kunde-stien)",
  );
  assert.equal(after2.nextRetryAt, null, "nextRetryAt skal være ryddet etter suksess");
  const snap2 = after2.snapshot as Record<string, unknown>;
  assert.ok(snap2.flushedAt, "snapshot.flushedAt skal være satt ved suksess");
  assert.equal(snap2.dispatchStatus, "sent");
});
