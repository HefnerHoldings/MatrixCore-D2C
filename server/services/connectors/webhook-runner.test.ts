// Task #481 — Webhook-runner: signaturverifisering, dispatch, retry,
// dead-letter etter MAX_ATTEMPTS.
//
// Krever DATABASE_URL — hopper over hvis ikke satt.

import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "crypto";
import { eq } from "drizzle-orm";

import { db } from "../../db";
import { connectorsInstalled, webhookInbox, connectorSecrets } from "@shared/schema/connectors";
import { registerConnector, clearRegistryForTests } from "./registry";
import {
  ingestWebhook,
  runDispatchAttempt,
  setDispatchHandler,
  processRetryQueue,
  cleanupWebhookInbox,
  _resetWebhookInboxCleanupRateLimitForTests,
} from "./webhook-runner";
import { setSecret, _resetCachedKeyForTests } from "./secret-store";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

describe("webhook-runner: HMAC-stub-connector", { skip: SKIP }, () => {
  let connectorId = "";
  const SECRET = "test-shared-secret-9999";

  before(async () => {
    delete process.env.CONNECTOR_MASTER_KEY;
    if (process.env.NODE_ENV === "production") process.env.NODE_ENV = "test";
    _resetCachedKeyForTests();

    clearRegistryForTests();
    registerConnector({
      kind: "data",
      provider: "test-stub",
      displayName: "Test stub",
      description: "Stub for tester",
      requiredConfigFields: [
        { key: "webhook_secret", label: "Webhook secret", type: "secret", required: true, isSecret: true },
      ],
      supportsWebhooks: true,
      supportsTest: false,
      async testConnection() { return { ok: true, message: "ok" }; },
      verifyWebhookSignature({ rawBody, headers, secrets }) {
        const sig = String(headers["x-signature"] ?? "");
        if (!sig || !secrets.webhook_secret) return false;
        const expected = createHmac("sha256", secrets.webhook_secret).update(rawBody).digest("hex");
        return sig === expected;
      },
      parseWebhookEvent(rawBody) {
        const json = JSON.parse(rawBody.toString("utf8"));
        return {
          eventId: String(json.id ?? "no-id"),
          eventType: String(json.type ?? "unknown"),
          occurredAt: new Date(),
          data: json,
        };
      },
    });

    const [row] = await db.insert(connectorsInstalled).values({
      kind: "data",
      provider: "test-stub",
      displayName: "Test stub-installasjon",
      status: "active",
      config: {},
    }).returning();
    connectorId = row.id;
    await setSecret(connectorId, "webhook_secret", SECRET);
  });

  after(async () => {
    if (!connectorId) return;
    await db.delete(connectorSecrets).where(eq(connectorSecrets.connectorId, connectorId));
    await db.delete(webhookInbox).where(eq(webhookInbox.connectorId, connectorId));
    await db.delete(connectorsInstalled).where(eq(connectorsInstalled.id, connectorId));
    setDispatchHandler(null);
  });

  it("forfalsket signatur → status='rejected', ingen inbox-rad", async () => {
    const body = Buffer.from(JSON.stringify({ id: "evt_bad", type: "x" }));
    const beforeRows = await db.select({ id: webhookInbox.id }).from(webhookInbox).where(eq(webhookInbox.connectorId, connectorId));
    const res = await ingestWebhook({
      kind: "data",
      connectorId,
      rawBody: body,
      headers: { "x-signature": "totally-bogus" },
    });
    assert.equal(res.status, "rejected");
    const afterRows = await db.select({ id: webhookInbox.id }).from(webhookInbox).where(eq(webhookInbox.connectorId, connectorId));
    assert.equal(afterRows.length, beforeRows.length, "ingen ny inbox-rad ved feil signatur");
  });

  it("gyldig signatur → status='accepted' og inbox-rad lagres", async () => {
    setDispatchHandler(async () => { /* no-op = succeeds */ });
    const payload = JSON.stringify({ id: "evt_good_001", type: "test.created", payload: { x: 1 } });
    const body = Buffer.from(payload);
    const sig = createHmac("sha256", SECRET).update(body).digest("hex");
    const res = await ingestWebhook({
      kind: "data",
      connectorId,
      rawBody: body,
      headers: { "x-signature": sig },
    });
    assert.equal(res.status, "accepted");
    assert.ok(res.inboxId);
    await new Promise((r) => setTimeout(r, 100));
    const rows = await db.select().from(webhookInbox).where(eq(webhookInbox.id, res.inboxId!));
    assert.equal(rows.length, 1);
  });

  it("samme event-id sendt to ganger → andre returnerer 'duplicate'", async () => {
    setDispatchHandler(async () => {});
    const payload = JSON.stringify({ id: "evt_dedupe_x", type: "test.created" });
    const body = Buffer.from(payload);
    const sig = createHmac("sha256", SECRET).update(body).digest("hex");
    const r1 = await ingestWebhook({ kind: "data", connectorId, rawBody: body, headers: { "x-signature": sig } });
    const r2 = await ingestWebhook({ kind: "data", connectorId, rawBody: body, headers: { "x-signature": sig } });
    assert.equal(r1.status, "accepted");
    assert.equal(r2.status, "duplicate");
  });

  it("dispatch som kaster oppdaterer status='failed' med retries=1", async () => {
    setDispatchHandler(async () => { throw new Error("simulert feil"); });
    const payload = JSON.stringify({ id: "evt_fail_1", type: "test.fail" });
    const body = Buffer.from(payload);
    const sig = createHmac("sha256", SECRET).update(body).digest("hex");
    const res = await ingestWebhook({ kind: "data", connectorId, rawBody: body, headers: { "x-signature": sig } });
    assert.equal(res.status, "accepted");
    await new Promise((r) => setTimeout(r, 150));
    const rows = await db.select().from(webhookInbox).where(eq(webhookInbox.id, res.inboxId!));
    assert.equal(rows[0].status, "failed");
    assert.equal(rows[0].retries, 1);
    assert.ok(rows[0].lastError && rows[0].lastError.includes("simulert"));
  });

  it("etter MAX_ATTEMPTS retries havner raden i status='dead'", async () => {
    setDispatchHandler(async () => { throw new Error("perma-fail"); });
    const payload = JSON.stringify({ id: "evt_dead_1", type: "test.dead" });
    const body = Buffer.from(payload);
    const sig = createHmac("sha256", SECRET).update(body).digest("hex");
    const res = await ingestWebhook({ kind: "data", connectorId, rawBody: body, headers: { "x-signature": sig } });
    assert.equal(res.status, "accepted");
    // Vent på at initial dispatch fra ingest fullfører
    await new Promise((r) => setTimeout(r, 100));
    // Kjør resten av forsøkene
    for (let i = 0; i < 5; i++) {
      await runDispatchAttempt(res.inboxId!);
    }
    const rows = await db.select().from(webhookInbox).where(eq(webhookInbox.id, res.inboxId!));
    assert.equal(rows[0].status, "dead");
    assert.ok(rows[0].retries >= 5);
  });

  it("ingen dispatcher registrert: raden progresserer via retries til 'dead'", async () => {
    // Regresjonstest for at fraværet av en dispatcher ikke etterlater
    // raden i 'pending' for alltid — den må bruke samme retry/dead-
    // letter-løype som vanlige dispatch-feil.
    setDispatchHandler(null);
    const payload = JSON.stringify({ id: "evt_no_dispatch_1", type: "test.no_dispatch" });
    const body = Buffer.from(payload);
    const sig = createHmac("sha256", SECRET).update(body).digest("hex");
    const res = await ingestWebhook({ kind: "data", connectorId, rawBody: body, headers: { "x-signature": sig } });
    assert.equal(res.status, "accepted");
    await new Promise((r) => setTimeout(r, 100));
    // Etter første forsøk (kjørt fra ingest) skal raden være 'failed'
    // med retries=1 og en informativ feilmelding — IKKE 'pending'.
    const after1 = await db.select().from(webhookInbox).where(eq(webhookInbox.id, res.inboxId!));
    assert.equal(after1[0].status, "failed");
    assert.equal(after1[0].retries, 1);
    assert.ok(after1[0].lastError && after1[0].lastError.includes("dispatcher"));
    // Resterende forsøk eskalerer til 'dead'.
    for (let i = 0; i < 5; i++) {
      await runDispatchAttempt(res.inboxId!);
    }
    const final = await db.select().from(webhookInbox).where(eq(webhookInbox.id, res.inboxId!));
    assert.equal(final[0].status, "dead");
    assert.ok(final[0].retries >= 5);
  });

  it("retry-køen henter rader hvor nextAttemptAt er NULL (crash-recovery)", async () => {
    // Regresjonstest for at en pending-rad uten nextAttemptAt likevel
    // blir plukket opp av processRetryQueue() — sikrer at ingen rad
    // kan bli hengende dersom prosessen krasjer mellom ingest-insert
    // og første dispatch-forsøk.
    // Deterministisk sync: vi installerer en dispatch-handler som
    // signaliserer hver gang den har kjørt ferdig, slik at vi kan vente
    // PRESIST på at bakgrunns-forsøket fra ingestWebhook har landet før
    // vi resetter raden. Tidligere `setTimeout(200)` var en gjetning
    // som kunne tape race-en under treg DB/CI.
    let resolveFirst!: () => void;
    const firstDone = new Promise<void>((r) => { resolveFirst = r; });
    let calls = 0;
    setDispatchHandler(async () => {
      calls += 1;
      if (calls === 1) resolveFirst();
    });

    const payload = JSON.stringify({ id: "evt_null_next_1", type: "test.recover" });
    const body = Buffer.from(payload);
    const sig = createHmac("sha256", SECRET).update(body).digest("hex");
    const res = await ingestWebhook({ kind: "data", connectorId, rawBody: body, headers: { "x-signature": sig } });
    assert.equal(res.status, "accepted");

    // Vent på at handleren har returnert (= dispatch-handleren har kjørt).
    // Poll deretter til runDispatchAttempt har skrevet status='processed'
    // til DB-en — først DA er bakgrunns-forsøket helt ferdig og kan ikke
    // lenger overskrive resetten under.
    await firstDone;
    const deadline = Date.now() + 5_000;
    let reached = false;
    while (Date.now() < deadline) {
      const r = await db.select({ status: webhookInbox.status })
        .from(webhookInbox).where(eq(webhookInbox.id, res.inboxId!));
      if (r[0]?.status === "processed") { reached = true; break; }
      await new Promise((rs) => setTimeout(rs, 25));
    }
    assert.equal(reached, true,
      "bakgrunnsdispatchen fra ingestWebhook skulle ha skrevet status='processed' før vi simulerer crash-state");

    // Tving raden tilbake til 'pending' med nextAttemptAt=NULL for å
    // simulere en krasj rett etter insert.
    await db.update(webhookInbox).set({
      status: "pending",
      nextAttemptAt: null,
      retries: 0,
      processedAt: null,
      lastError: null,
    }).where(eq(webhookInbox.id, res.inboxId!));
    const summary = await processRetryQueue(50);
    assert.ok(summary.attempted >= 1, "retry-køen skal plukke opp NULL-raden");
    const after = await db.select().from(webhookInbox).where(eq(webhookInbox.id, res.inboxId!));
    assert.equal(after[0].status, "processed");
  });
});

// Task #1005 — retention-rydding av webhook_inbox.
describe("webhook-runner: cleanupWebhookInbox", { skip: SKIP }, () => {
  let connectorId = "";

  before(async () => {
    const [row] = await db.insert(connectorsInstalled).values({
      kind: "data",
      provider: "inbox-cleanup-stub",
      displayName: "Inbox cleanup test",
      status: "active",
      config: {},
    }).returning();
    connectorId = row.id;
  });

  after(async () => {
    if (!connectorId) return;
    await db.delete(webhookInbox).where(eq(webhookInbox.connectorId, connectorId));
    await db.delete(connectorsInstalled).where(eq(connectorsInstalled.id, connectorId));
    delete process.env.WEBHOOK_INBOX_RETENTION_DAYS;
    _resetWebhookInboxCleanupRateLimitForTests();
  });

  it("sletter gamle 'processed'-rader, men beholder 'failed'/'dead'/'pending' og rader innenfor retention", async () => {
    process.env.WEBHOOK_INBOX_RETENTION_DAYS = "30";
    _resetWebhookInboxCleanupRateLimitForTests();

    // Rydd evt. eksisterende rader for connectoren før vi setter inn fixtures.
    await db.delete(webhookInbox).where(eq(webhookInbox.connectorId, connectorId));

    const oldDate = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000); // 60 dager
    const freshDate = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000); // 5 dager

    await db.insert(webhookInbox).values([
      // Skal slettes: gammel og processed
      { connectorId, kind: "data", provider: "inbox-cleanup-stub",
        externalEventId: "evt-old-processed", status: "processed",
        rawPayload: { x: 1 }, createdAt: oldDate, updatedAt: oldDate },
      // Skal beholdes: gammel men failed (drift kan etterforske)
      { connectorId, kind: "data", provider: "inbox-cleanup-stub",
        externalEventId: "evt-old-failed", status: "failed",
        rawPayload: { x: 2 }, createdAt: oldDate, updatedAt: oldDate },
      // Skal beholdes: gammel men dead
      { connectorId, kind: "data", provider: "inbox-cleanup-stub",
        externalEventId: "evt-old-dead", status: "dead",
        rawPayload: { x: 3 }, createdAt: oldDate, updatedAt: oldDate },
      // Skal beholdes: gammel men pending (ikke ferdig prosessert)
      { connectorId, kind: "data", provider: "inbox-cleanup-stub",
        externalEventId: "evt-old-pending", status: "pending",
        rawPayload: { x: 4 }, createdAt: oldDate, updatedAt: oldDate },
      // Skal beholdes: fersk og processed (innenfor retention)
      { connectorId, kind: "data", provider: "inbox-cleanup-stub",
        externalEventId: "evt-fresh-processed", status: "processed",
        rawPayload: { x: 5 }, createdAt: freshDate, updatedAt: freshDate },
    ]);

    const deleted = await cleanupWebhookInbox({ force: true });
    assert.equal(deleted, 1, "kun den gamle processed-raden skal slettes");

    const remaining = await db.select().from(webhookInbox)
      .where(eq(webhookInbox.connectorId, connectorId));
    const remainingIds = remaining.map((r) => r.externalEventId).sort();
    assert.deepEqual(remainingIds, [
      "evt-fresh-processed",
      "evt-old-dead",
      "evt-old-failed",
      "evt-old-pending",
    ]);
  });

  it("rate-limiter cleanup-jobben slik at den ikke kjører på hvert retry-kall", async () => {
    process.env.WEBHOOK_INBOX_RETENTION_DAYS = "30";
    _resetWebhookInboxCleanupRateLimitForTests();

    await db.delete(webhookInbox).where(eq(webhookInbox.connectorId, connectorId));
    const oldDate = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000);
    await db.insert(webhookInbox).values({
      connectorId, kind: "data", provider: "inbox-cleanup-stub",
      externalEventId: "evt-rate-1", status: "processed",
      rawPayload: { x: 1 }, createdAt: oldDate, updatedAt: oldDate,
    });

    const first = await cleanupWebhookInbox();
    assert.equal(first, 1, "første kjøring skal slette gammel rad");

    await db.insert(webhookInbox).values({
      connectorId, kind: "data", provider: "inbox-cleanup-stub",
      externalEventId: "evt-rate-2", status: "processed",
      rawPayload: { x: 2 }, createdAt: oldDate, updatedAt: oldDate,
    });

    const second = await cleanupWebhookInbox();
    assert.equal(second, 0, "andre kjøring skal hoppe over pga. rate-limit");

    const stillThere = await db.select().from(webhookInbox)
      .where(eq(webhookInbox.connectorId, connectorId));
    assert.equal(stillThere.length, 1, "raden skal fortsatt være der etter rate-limited kjøring");

    const forced = await cleanupWebhookInbox({ force: true });
    assert.equal(forced, 1, "force-kjøring skal slette uansett rate-limit");
  });

  it("processRetryQueue rapporterer inboxRowsDeleted i summary", async () => {
    process.env.WEBHOOK_INBOX_RETENTION_DAYS = "30";
    _resetWebhookInboxCleanupRateLimitForTests();

    await db.delete(webhookInbox).where(eq(webhookInbox.connectorId, connectorId));
    const oldDate = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000);
    await db.insert(webhookInbox).values({
      connectorId, kind: "data", provider: "inbox-cleanup-stub",
      externalEventId: "evt-via-retry", status: "processed",
      rawPayload: { x: 1 }, createdAt: oldDate, updatedAt: oldDate,
    });

    const summary = await processRetryQueue(0);
    assert.equal(summary.inboxRowsDeleted, 1,
      "retry-jobben skal kjøre cleanup og rapportere antall slettede rader");
  });

  it("mapping-helse-monitorens sample-vindu (siste 100 createdAt DESC) påvirkes ikke når nyere rader eksisterer", async () => {
    process.env.WEBHOOK_INBOX_RETENTION_DAYS = "30";
    _resetWebhookInboxCleanupRateLimitForTests();
    await db.delete(webhookInbox).where(eq(webhookInbox.connectorId, connectorId));

    // 5 nylige + 5 gamle processed
    const fresh = new Date(Date.now() - 1 * 24 * 60 * 60 * 1000);
    const old = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000);
    const rows: Array<typeof webhookInbox.$inferInsert> = [];
    for (let i = 0; i < 5; i++) {
      rows.push({ connectorId, kind: "data", provider: "inbox-cleanup-stub",
        externalEventId: `fresh-${i}`, status: "processed",
        rawPayload: { i }, createdAt: fresh, updatedAt: fresh });
    }
    for (let i = 0; i < 5; i++) {
      rows.push({ connectorId, kind: "data", provider: "inbox-cleanup-stub",
        externalEventId: `old-${i}`, status: "processed",
        rawPayload: { i }, createdAt: old, updatedAt: old });
    }
    await db.insert(webhookInbox).values(rows);

    await cleanupWebhookInbox({ force: true });

    // Simuler sample-vinduet til mapping-helse-monitoren: siste 100 rader sortert
    // på createdAt DESC. Etter cleanup skal de 5 ferske rader fortsatt være der.
    const sample = await db.select({ id: webhookInbox.id, createdAt: webhookInbox.createdAt })
      .from(webhookInbox)
      .where(eq(webhookInbox.connectorId, connectorId));
    assert.equal(sample.length, 5, "kun de 5 ferske rader skal være igjen");
  });
});
