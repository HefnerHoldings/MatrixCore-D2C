// Task #1919 — Auto-test at kundens e-postsvar threader tilbake mot
// agentens utgående svar.
//
// Loop som verifiseres:
//   1. Opprett tråd + inbound-melding.
//   2. POST /api/admin/support/threads/:id/reply (med BLOCK_OUTBOUND_COMMS=true
//      så ingen ekte e-post sendes).
//   3. Les outbound `support_messages`-raden og hent `metadata.providerMessageId`
//      (= rfc Message-ID-headeren agenten satte).
//   4. Kall `resolveOrCreateThread` med samme id som `inReplyTo` og bekreft at
//      vi lander på samme threadId med matchKind="in_reply_to" — ingen ny tråd.
//
// Krever DATABASE_URL (test-DB). Hopper over hvis ikke tilgjengelig.

import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import type { NextFunction, Request, Response } from "express";

import { db } from "../db";
import { sql, eq, and } from "drizzle-orm";
import { registerAdminSupportThreadsRoutes } from "./admin-support-threads";
import { resolveOrCreateThread } from "../services/inbound-thread-resolver";
import {
  supportThreads,
  supportMessages,
  communicationLogs,
  auditLogs,
} from "@shared/schema";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

const TAG = "task-1919-test";
const TEST_FROM = `${TAG}-kunde@example.test`;

async function startServer(): Promise<{ url: string; close: () => Promise<void> }> {
  const app = express();
  app.use(express.json());
  app.use((req: Request, _res: Response, next: NextFunction) => {
    (req as any).session = { userId: "test-user-1919", role: "superadmin" };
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

async function cleanup(threadIds: string[]): Promise<void> {
  for (const tid of threadIds) {
    try {
      const msgs = await db
        .select({ logId: supportMessages.communicationLogId })
        .from(supportMessages)
        .where(eq(supportMessages.threadId, tid));
      await db.delete(supportMessages).where(eq(supportMessages.threadId, tid));
      await db.delete(supportThreads).where(eq(supportThreads.id, tid));
      for (const m of msgs) {
        if (m.logId) {
          await db.delete(communicationLogs).where(eq(communicationLogs.id, m.logId));
        }
      }
      await db.delete(auditLogs).where(
        and(eq(auditLogs.entityType, "support_thread"), eq(auditLogs.entityId, tid)),
      );
    } catch {
      /* best-effort */
    }
  }
  try {
    // Rydd evt. inbound-logger som resolveren laget (relatedEntityId pekte
    // på threadId, men vi rydder også på senderAddress for sikkerhets skyld).
    await db.delete(communicationLogs).where(
      sql`${communicationLogs.senderAddress} = ${TEST_FROM}`,
    );
  } catch { /* best-effort */ }
}

describe("Task #1919 — kundesvar threader til agentens svar", { skip: SKIP }, () => {
  let serverUrl = "";
  let closeServer: () => Promise<void> = async () => {};
  const originalBlock = process.env.BLOCK_OUTBOUND_COMMS;
  const createdThreadIds: string[] = [];

  before(async () => {
    process.env.BLOCK_OUTBOUND_COMMS = "true";
    const s = await startServer();
    serverUrl = s.url;
    closeServer = s.close;
  });

  after(async () => {
    if (originalBlock === undefined) delete process.env.BLOCK_OUTBOUND_COMMS;
    else process.env.BLOCK_OUTBOUND_COMMS = originalBlock;
    await cleanup(createdThreadIds);
    await closeServer();
  });

  it("agent-svar setter Message-ID som matches av kundens In-Reply-To", async () => {
    // 1) Opprett tråd + en inbound-melding (kundens første henvendelse).
    const threadId = `${TAG}-thread-${Date.now()}`;
    createdThreadIds.push(threadId);
    await db.insert(supportThreads).values({
      id: threadId,
      channel: "email",
      subject: "Spørsmål om ordre RT-1919",
      status: "open",
      priority: "normal",
      slaCategory: "default",
      lastCustomerMessageAt: new Date(),
      metadata: { test: TAG, recipientAddress: TEST_FROM, source: "inbound" },
    });

    const inboundProviderId = `inbound-${TAG}-${Date.now()}@example.test`;
    const inboundLogId = `${TAG}-inbound-log-${Date.now()}`;
    await db.insert(communicationLogs).values({
      id: inboundLogId,
      channel: "email",
      type: "inbound_email",
      recipientAddress: "support@betakaroten.plus",
      senderAddress: TEST_FROM,
      subject: "Spørsmål om ordre RT-1919",
      status: "received",
      relatedEntityType: "support_thread",
      relatedEntityId: threadId,
      metadata: { direction: "inbound", providerMessageId: inboundProviderId },
    });
    await db.insert(supportMessages).values({
      threadId,
      direction: "in",
      channel: "email",
      body: "Hei, hvor er ordren min?",
      sender: TEST_FROM,
      communicationLogId: inboundLogId,
      metadata: { providerMessageId: inboundProviderId },
    });

    // 2) Agenten svarer via reply-routen.
    const replyResp = await fetch(`${serverUrl}/api/admin/support/threads/${threadId}/reply`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ body: "Hei! Vi sjekker det opp og kommer tilbake." }),
    });
    const replyBody = await replyResp.json();
    assert.equal(replyResp.status, 200, `reply route feilet: ${JSON.stringify(replyBody)}`);
    assert.equal(replyBody.ok, true);
    assert.equal(replyBody.sendStatus, "blocked_dev", "BLOCK_OUTBOUND_COMMS skal blokkere reell sending");

    // 3) Hent den utgående support_messages-raden + dens providerMessageId.
    const outRows = await db
      .select()
      .from(supportMessages)
      .where(and(eq(supportMessages.threadId, threadId), eq(supportMessages.direction, "out")));
    assert.equal(outRows.length, 1, "skal være nøyaktig én utgående melding etter reply");
    const outMeta = (outRows[0].metadata ?? {}) as Record<string, any>;
    const outboundProviderId = outMeta.providerMessageId as string | undefined;
    assert.ok(outboundProviderId, "outbound providerMessageId må være satt (= rfc Message-ID)");
    assert.match(
      outboundProviderId!,
      /^<reply-[^@>]+@[^>]+>$/,
      "outbound providerMessageId skal være rfc Message-ID med angle-brackets",
    );

    // 4) Simulér kundens svar: webhooks.resend-inbound stripper angle-brackets
    //    før kall til resolver, så vi gjør det samme her.
    const inReplyToFromCustomer = outboundProviderId!.replace(/^<|>$/g, "");
    const result = await resolveOrCreateThread({
      channel: "email",
      fromAddress: TEST_FROM,
      toAddress: "support@betakaroten.plus",
      subject: "Re: Spørsmål om ordre RT-1919",
      inReplyTo: inReplyToFromCustomer,
      providerMessageId: `customer-reply-${Date.now()}@example.test`,
      body: "Takk for raskt svar — venter spent!",
    });

    assert.equal(result.threadId, threadId, "svaret skal lande på samme tråd");
    assert.equal(result.isNew, false, "ingen ny tråd skal opprettes");
    assert.equal(result.matchKind, "in_reply_to", "match skal være via In-Reply-To, ikke subject-fallback");
  });
});
