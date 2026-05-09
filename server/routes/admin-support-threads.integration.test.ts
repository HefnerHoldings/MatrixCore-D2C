// Task #1891 — Innboks P1: Integrasjonstester for support_threads.
//
//   - Bootstrap-grupperingen er per (recipient + kalender-dag + relatedEntityId)
//     — verifiseres med kontrollerte dummy-logger.
//   - GET liste støtter status/channel/slaCategory/assignedTo/search-filtre.
//   - GET detalj returnerer tråd + meldinger; 404 ved ukjent id.
//   - POST close er idempotent: andre kall = samme token, ingen ny audit.
//   - Backward-compat shim (closeThreadByLogId) lukker tilhørende tråd.
//
// Krever DATABASE_URL (test-DB). Hopper over hvis ikke tilgjengelig.

import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import type { NextFunction, Request, Response } from "express";

import { db } from "../db";
import { sql, eq, and, like } from "drizzle-orm";
import { registerAdminSupportThreadsRoutes, closeThreadByLogId } from "./admin-support-threads";
import { ensureSupportThreadsBootstrap } from "../services/support-threads-bootstrap";
import {
  supportThreads,
  supportMessages,
  communicationLogs,
  automationRuns,
  auditLogs,
} from "@shared/schema";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

const TAG = "task-1891-test";

async function startServer(): Promise<{ url: string; close: () => Promise<void> }> {
  const app = express();
  app.use(express.json());
  app.use((req: Request, _res: Response, next: NextFunction) => {
    (req as any).session = { userId: "test-user-1891", role: "superadmin" };
    next();
  });
  registerAdminSupportThreadsRoutes(app);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const port = (server.address() as any).port;
  return {
    url: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((res) => server.close(() => res())),
  };
}

async function jsonGet(url: string) {
  const r = await fetch(url);
  const body = await r.json().catch(() => ({}));
  return { status: r.status, body: body as any };
}

async function jsonPost(url: string, body?: any) {
  const r = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: body ? JSON.stringify(body) : "{}",
  });
  const out = await r.json().catch(() => ({}));
  return { status: r.status, body: out as any };
}

describe("Task #1891 — support_threads", { skip: SKIP }, () => {
  let serverUrl = "";
  let closeServer: () => Promise<void> = async () => {};
  let testThreadId = "";
  const testLogIds: string[] = [];

  before(async () => {
    const s = await startServer();
    serverUrl = s.url;
    closeServer = s.close;

    testThreadId = `${TAG}-thread-${Date.now()}`;
    const baseLogId = `${TAG}-log-${Date.now()}`;
    const logId = `${baseLogId}-1`;
    testLogIds.push(logId);
    await db.insert(communicationLogs).values({
      id: logId,
      channel: "email",
      type: "shipping",
      recipientAddress: `${TAG}@example.test`,
      recipientName: "Test Kunde 1891",
      subject: "Test-emne 1891",
      status: "sent",
    });

    await db.insert(supportThreads).values({
      id: testThreadId,
      channel: "email",
      subject: "Tråd-1891 emne",
      status: "open",
      priority: "normal",
      slaCategory: "frakt",
      assignedTo: "agent-1891",
      lastCustomerMessageAt: new Date(),
      metadata: { test: TAG },
    });
    await db.insert(supportMessages).values({
      threadId: testThreadId,
      direction: "out",
      channel: "email",
      body: "Første utgående melding",
      sender: "system",
      communicationLogId: logId,
    });
  });

  after(async () => {
    try {
      await db.delete(supportMessages).where(eq(supportMessages.threadId, testThreadId));
      await db.delete(supportThreads).where(eq(supportThreads.id, testThreadId));
      // Rydd dummy-bootstrap-data:
      await db.delete(supportMessages).where(sql`${supportMessages.communicationLogId} IN (
        SELECT id FROM communication_logs WHERE recipient_address LIKE ${`${TAG}-boot-%`}
      )`);
      await db.delete(supportThreads).where(like(sql`(${supportThreads.metadata}->>'recipientAddress')`, `${TAG}-boot-%`));
      await db.delete(communicationLogs).where(like(communicationLogs.recipientAddress, `${TAG}-boot-%`));
      for (const lid of testLogIds) {
        await db.delete(communicationLogs).where(eq(communicationLogs.id, lid));
      }
      await db.delete(auditLogs).where(and(
        eq(auditLogs.entityType, "support_thread"),
        eq(auditLogs.entityId, testThreadId),
      ));
    } catch {
      // ok
    }
    await closeServer();
  });

  it("GET liste filtrerer på status/slaCategory/assignedTo/search", async () => {
    const r1 = await jsonGet(`${serverUrl}/api/admin/support/threads?slaCategory=frakt&assignedTo=agent-1891&search=1891&limit=200`);
    assert.equal(r1.status, 200);
    const found = r1.body.threads.find((t: any) => t.id === testThreadId);
    assert.ok(found, "test-tråden skal være med (frakt + agent-1891 + søk='1891')");
    assert.equal(found.status, "open");

    const r2 = await jsonGet(`${serverUrl}/api/admin/support/threads?status=closed&limit=200`);
    assert.equal(r2.status, 200);
    assert.ok(!r2.body.threads.find((t: any) => t.id === testThreadId), "skal IKKE være med på status=closed");

    // Søk som ikke matcher subject skal ekskludere tråden.
    const r3 = await jsonGet(`${serverUrl}/api/admin/support/threads?search=ZZZ-finnes-ikke-9999&limit=200`);
    assert.equal(r3.status, 200);
    assert.ok(!r3.body.threads.find((t: any) => t.id === testThreadId), "søk uten treff skal ekskludere tråden");
  });

  it("GET detalj returnerer tråd + meldinger", async () => {
    const { status, body } = await jsonGet(`${serverUrl}/api/admin/support/threads/${testThreadId}`);
    assert.equal(status, 200);
    assert.equal(body.thread.id, testThreadId);
    assert.ok(body.messages.length >= 1);
    assert.equal(body.messages[0].communicationLogId, testLogIds[0]);
  });

  it("GET detalj på ukjent id gir 404", async () => {
    const { status } = await jsonGet(`${serverUrl}/api/admin/support/threads/finnes-ikke-1891`);
    assert.equal(status, 404);
  });

  it("POST close er idempotent: samme ticketRef + én audit-rad", async () => {
    const r1 = await jsonPost(`${serverUrl}/api/admin/support/threads/${testThreadId}/close`);
    assert.equal(r1.status, 200);
    assert.equal(r1.body.alreadyClosed, false);
    const ticket1 = r1.body.ticketRef as string;
    const expires1 = r1.body.expiresAt as number;

    const r2 = await jsonPost(`${serverUrl}/api/admin/support/threads/${testThreadId}/close`);
    assert.equal(r2.status, 200);
    assert.equal(r2.body.alreadyClosed, true);
    assert.equal(r2.body.ticketRef, ticket1, "ticketRef må være uendret");
    assert.equal(r2.body.expiresAt, expires1, "expiresAt må ikke flyttes");

    const audits = await db
      .select({ id: auditLogs.id })
      .from(auditLogs)
      .where(and(eq(auditLogs.entityType, "support_thread"), eq(auditLogs.entityId, testThreadId)));
    assert.equal(audits.length, 1, "kun én audit-rad skal være opprettet");
  });

  it("closeThreadByLogId-shim lukker tilhørende tråd", async () => {
    // Lag separat tråd + log for å teste shim.
    const shimLogId = `${TAG}-shim-log-${Date.now()}`;
    const shimThreadId = `${TAG}-shim-thread-${Date.now()}`;
    testLogIds.push(shimLogId);
    await db.insert(communicationLogs).values({
      id: shimLogId,
      channel: "email",
      type: "shipping",
      recipientAddress: `${TAG}-shim@example.test`,
      status: "sent",
    });
    await db.insert(supportThreads).values({
      id: shimThreadId,
      channel: "email",
      status: "open",
      priority: "normal",
      slaCategory: "default",
      metadata: { test: TAG },
    });
    await db.insert(supportMessages).values({
      threadId: shimThreadId,
      direction: "out",
      channel: "email",
      body: "Shim-melding",
      sender: "system",
      communicationLogId: shimLogId,
    });

    const result = await closeThreadByLogId(shimLogId);
    assert.equal(result.ok, true);
    assert.equal(result.threadId, shimThreadId);

    const [updated] = await db.select().from(supportThreads).where(eq(supportThreads.id, shimThreadId)).limit(1);
    assert.equal(updated.status, "resolved");

    // Idempotens: andre kall returnerer ok uten å feile.
    const result2 = await closeThreadByLogId(shimLogId);
    assert.equal(result2.ok, true);

    // Cleanup.
    await db.delete(supportMessages).where(eq(supportMessages.threadId, shimThreadId));
    await db.delete(supportThreads).where(eq(supportThreads.id, shimThreadId));
  });

  it("Bootstrap grupperer per (recipient + kalender-dag + relatedEntityId)", async () => {
    // Plant 5 logger:
    //   A: recipient=R1, day=D1, relEntity=O1 → tråd 1
    //   B: recipient=R1, day=D1, relEntity=O1 → samme tråd 1 (samme dag+entity)
    //   C: recipient=R1, day=D2, relEntity=O1 → tråd 2 (annen dag)
    //   D: recipient=R1, day=D1, relEntity=O2 → tråd 3 (annen entity)
    //   E: recipient=R2, day=D1, relEntity=O1 → tråd 4 (annen recipient)
    // Bruk nylige datoer (innen bootstrap-vinduet på 90 dager).
    const day1 = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000);
    const day2 = new Date(Date.now() - 4 * 24 * 60 * 60 * 1000);
    const stamp = Date.now();
    const ids = ["A", "B", "C", "D", "E"].map((s) => `${TAG}-boot-${stamp}-${s}`);
    testLogIds.push(...ids);
    const fixtures = [
      { id: ids[0], rcpt: `${TAG}-boot-${stamp}-r1@example.test`, ts: day1, rel: `o1-${stamp}` },
      { id: ids[1], rcpt: `${TAG}-boot-${stamp}-r1@example.test`, ts: new Date(day1.getTime() + 3600_000), rel: `o1-${stamp}` },
      { id: ids[2], rcpt: `${TAG}-boot-${stamp}-r1@example.test`, ts: day2, rel: `o1-${stamp}` },
      { id: ids[3], rcpt: `${TAG}-boot-${stamp}-r1@example.test`, ts: day1, rel: `o2-${stamp}` },
      { id: ids[4], rcpt: `${TAG}-boot-${stamp}-r2@example.test`, ts: day1, rel: `o1-${stamp}` },
    ];
    for (const f of fixtures) {
      await db.insert(communicationLogs).values({
        id: f.id,
        channel: "email",
        type: "shipping",
        recipientAddress: f.rcpt,
        recipientName: "BootTest",
        subject: "boot",
        status: "sent",
        relatedEntityId: f.rel,
        createdAt: f.ts,
      });
    }

    // Tving re-bootstrap ved å slette automation_runs-rad.
    await db.delete(automationRuns).where(eq(automationRuns.kind, "support_threads_bootstrap"));
    // Slett evt. eldre bootstrap-tråder så telling blir entydig.
    await db.execute(sql`DELETE FROM support_messages WHERE thread_id IN (
      SELECT id FROM support_threads WHERE (metadata->>'recipientAddress') LIKE ${`${TAG}-boot-${stamp}-%`}
    )`);
    await db.execute(sql`DELETE FROM support_threads WHERE (metadata->>'recipientAddress') LIKE ${`${TAG}-boot-${stamp}-%`}`);

    const result = await ensureSupportThreadsBootstrap();
    assert.equal(result.status, "completed");

    const rows = await db.execute<{ recipient: string; day: string; rel: string; cnt: number }>(sql`
      SELECT (metadata->>'recipientAddress') AS recipient,
             (metadata->>'day') AS day,
             (metadata->>'relatedEntityId') AS rel,
             COUNT(*)::int AS cnt
      FROM support_threads
      WHERE (metadata->>'recipientAddress') LIKE ${`${TAG}-boot-${stamp}-%`}
      GROUP BY recipient, day, rel
      ORDER BY recipient, day, rel
    `);
    const records = (rows as any).rows ?? rows;
    // Forventer 4 unike grupper, hver med count=1 (én tråd per gruppe).
    assert.equal(records.length, 4, `forventet 4 unike (recipient,day,relEntity)-grupper, fikk ${records.length}`);
    for (const r of records) assert.equal(Number(r.cnt), 1, "ingen gruppe skal ha mer enn én tråd");

    // Verifiser at A+B endte i samme tråd (2 meldinger).
    const [thread] = await db.execute<{ id: string }>(sql`
      SELECT id FROM support_threads
      WHERE (metadata->>'recipientAddress') = ${fixtures[0].rcpt}
        AND (metadata->>'day') = ${day1.toISOString().slice(0, 10)}
        AND (metadata->>'relatedEntityId') = ${fixtures[0].rel}
      LIMIT 1
    `).then((r: any) => r.rows ?? r);
    assert.ok(thread, "tråd for (R1, D1, O1) skal finnes");
    const msgs = await db.select().from(supportMessages).where(eq(supportMessages.threadId, (thread as any).id));
    assert.equal(msgs.length, 2, "tråden for (R1, D1, O1) skal ha 2 meldinger (A+B)");
  });

  it("ensureSupportThreadsBootstrap er idempotent (andre kjøring = skipped)", async () => {
    const result = await ensureSupportThreadsBootstrap();
    assert.equal(result.status, "skipped");
  });
});
