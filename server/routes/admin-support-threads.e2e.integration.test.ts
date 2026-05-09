// Task #1922 — E2E-test for hele Innboks-flyten.
//
// Verifiserer at den koblede P4-flyten holder sammen ende-til-ende mot
// en kjørende Express-instans:
//
//   1. GET    /api/admin/support/threads/:id              — åpne sak
//   2. POST   /api/admin/support/threads/:id/ai-draft     — AI-utkast
//      (vi pre-cacher draft i thread.metadata.aiDraft slik at routen
//      returnerer cached uten å treffe OpenAI — funksjonelt likt en
//      mocket SSE-stream sett fra UI-perspektivet).
//   3. POST   /api/admin/support/threads/:id/events       — kb.inserted
//      (telemetri som UI fyrer når agenten limer inn et KB-svar).
//   4. POST   /api/admin/support/threads/:id/reply        — send svar
//      (BLOCK_OUTBOUND_COMMS=true → blocked_dev, ingen ekte e-post).
//   5. POST   /api/admin/support/threads/:id/events       — send-telemetri
//      (mirrors det /messages-routen ville logget).
//   6. POST   /api/admin/support/threads/:id/close        — lukk + CSAT
//      auto-send (skriver csat_sent-event uavhengig av Resend-status).
//
// Til slutt verifiserer vi at support_thread_events har rader for
// ai_draft.used, kb.inserted, send og csat_sent — den fulle telemetri-
// signaturen P4-flyten skal etterlate.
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
import {
  supportThreads,
  supportMessages,
  communicationLogs,
  auditLogs,
  systemSettings,
} from "@shared/schema";

interface TestSession {
  userId: string;
  role: string;
}

interface TestRequest extends Request {
  session?: TestSession;
}

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

const TAG = "task-1922-test";
const TEST_EMAIL = `${TAG}-kunde@example.test`;

async function startServer(): Promise<{ url: string; close: () => Promise<void> }> {
  const app = express();
  app.use(express.json());
  app.use((req: Request, _res: Response, next: NextFunction) => {
    (req as TestRequest).session = { userId: "test-user-1922", role: "superadmin" };
    next();
  });
  registerAdminSupportThreadsRoutes(app);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const addr = server.address();
  if (!addr || typeof addr === "string") throw new Error("server.address() returnerte ingen port");
  const port = addr.port;
  return {
    url: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((res) => server.close(() => res())),
  };
}

async function jsonGet<T = Record<string, unknown>>(url: string): Promise<{ status: number; body: T }> {
  const r = await fetch(url);
  const body = (await r.json().catch(() => ({}))) as T;
  return { status: r.status, body };
}

async function jsonPost<T = Record<string, unknown>>(url: string, body?: unknown): Promise<{ status: number; body: T }> {
  const r = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: body ? JSON.stringify(body) : "{}",
  });
  const out = (await r.json().catch(() => ({}))) as T;
  return { status: r.status, body: out };
}

interface SupportThreadDetailResponse {
  thread: { id: string; status: string };
  messages: Array<{ id: string; direction: "in" | "out"; body: string }>;
}

interface AiDraftResponse {
  draft: string;
  basedOnMessageId: string;
  generatedAt: string;
  model: string;
  cached: boolean;
}

interface ReplyResponse {
  ok: boolean;
  sendStatus: "sent" | "failed" | "blocked_dev";
  message?: { id: string };
}

interface CloseResponse {
  ok: boolean;
  ticketRef: string;
  csatPath: string;
  expiresAt: number;
  alreadyClosed: boolean;
}

interface OkResponse {
  ok: boolean;
}

describe("Task #1922 — Innboks E2E (åpne → AI → KB → send → lukk + CSAT)", { skip: SKIP }, () => {
  let serverUrl = "";
  let closeServer: () => Promise<void> = async () => {};
  let threadId = "";
  let inboundMsgId = "";
  const createdLogIds: string[] = [];
  const originalBlock = process.env.BLOCK_OUTBOUND_COMMS;
  let originalCsatSetting: { value: unknown } | null = null;

  before(async () => {
    process.env.BLOCK_OUTBOUND_COMMS = "true";

    // Tving CSAT autosend ON — slik at testen er deterministisk uavhengig
    // av om en tidligere kjøring/admin har skrudd av flagget i test-DB-en.
    const [existing] = await db
      .select()
      .from(systemSettings)
      .where(eq(systemSettings.key, "csat_autosend_enabled"))
      .limit(1);
    if (existing) {
      originalCsatSetting = { value: existing.value };
      await db
        .update(systemSettings)
        .set({ value: { enabled: true }, updatedAt: new Date() })
        .where(eq(systemSettings.key, "csat_autosend_enabled"));
    } else {
      await db.insert(systemSettings).values({
        key: "csat_autosend_enabled",
        value: { enabled: true },
      });
    }
    const s = await startServer();
    serverUrl = s.url;
    closeServer = s.close;

    threadId = `${TAG}-thread-${Date.now()}`;

    // Inbound communication-log + støttemeldingen kunden sendte oss.
    // Vi bruker INGEN customerId — da hopper CSAT-routen consent-sjekken
    // og bruker metadata.contactEmail som mottaker.
    const inboundLogId = `${TAG}-inbound-log-${Date.now()}`;
    createdLogIds.push(inboundLogId);
    await db.insert(communicationLogs).values({
      id: inboundLogId,
      channel: "email",
      type: "inbound_email",
      recipientAddress: "support@betakaroten.plus",
      senderAddress: TEST_EMAIL,
      subject: "Hvor er ordren min?",
      status: "received",
      relatedEntityType: "support_thread",
      relatedEntityId: threadId,
    });

    await db.insert(supportThreads).values({
      id: threadId,
      channel: "email",
      subject: "Hvor er ordren min?",
      status: "open",
      priority: "normal",
      slaCategory: "frakt",
      lastCustomerMessageAt: new Date(),
      // contactEmail brukes av CSAT-pathen, recipientAddress av /reply-pathen.
      metadata: {
        test: TAG,
        contactEmail: TEST_EMAIL,
        recipientAddress: TEST_EMAIL,
        recipientName: "E2E Kunde",
        source: "inbound",
      },
    });

    const [inboundMsg] = await db.insert(supportMessages).values({
      threadId,
      direction: "in",
      channel: "email",
      body: "Hei, hvor er pakken min? Sendt for 5 dager siden.",
      sender: TEST_EMAIL,
      communicationLogId: inboundLogId,
      metadata: {},
    }).returning();
    inboundMsgId = inboundMsg.id;

    // Pre-cache et AI-utkast i metadata — gjør at /ai-draft returnerer
    // cached uten å kalle OpenAI (vi tester flyten, ikke modellen).
    const meta = {
      test: TAG,
      contactEmail: TEST_EMAIL,
      recipientAddress: TEST_EMAIL,
      recipientName: "E2E Kunde",
      source: "inbound",
      aiDraft: {
        body: "Hei! Vi sjekker statusen på pakken din nå og kommer tilbake.",
        basedOnMessageId: inboundMsgId,
        generatedAt: new Date().toISOString(),
        model: "gpt-4o-mini",
        dismissedForMessageId: null,
      },
    };
    await db.update(supportThreads).set({ metadata: meta }).where(eq(supportThreads.id, threadId));
  });

  after(async () => {
    if (originalBlock === undefined) delete process.env.BLOCK_OUTBOUND_COMMS;
    else process.env.BLOCK_OUTBOUND_COMMS = originalBlock;
    try {
      // Hent alle support_messages.communicationLogId for cleanup.
      const msgRows = await db
        .select({ logId: supportMessages.communicationLogId })
        .from(supportMessages)
        .where(eq(supportMessages.threadId, threadId));
      await db.delete(supportMessages).where(eq(supportMessages.threadId, threadId));
      await db.execute(sql`DELETE FROM support_thread_events WHERE thread_id = ${threadId}`);
      await db.delete(supportThreads).where(eq(supportThreads.id, threadId));
      for (const m of msgRows) {
        if (m.logId && !createdLogIds.includes(m.logId)) createdLogIds.push(m.logId);
      }
      for (const lid of createdLogIds) {
        await db.delete(communicationLogs).where(eq(communicationLogs.id, lid));
      }
      // Ryddig av evt. communication_logs som /reply + CSAT skrev (uten
      // forutsigbar id) — ryddes via relatedEntityId.
      await db.delete(communicationLogs).where(
        and(
          eq(communicationLogs.relatedEntityType, "support_thread"),
          eq(communicationLogs.relatedEntityId, threadId),
        ),
      );
      await db.delete(auditLogs).where(
        and(eq(auditLogs.entityType, "support_thread"), eq(auditLogs.entityId, threadId)),
      );
    } catch {
      /* best-effort */
    }
    // Restore csat_autosend_enabled.
    try {
      if (originalCsatSetting) {
        await db
          .update(systemSettings)
          .set({ value: originalCsatSetting.value as Record<string, unknown>, updatedAt: new Date() })
          .where(eq(systemSettings.key, "csat_autosend_enabled"));
      } else {
        await db.delete(systemSettings).where(eq(systemSettings.key, "csat_autosend_enabled"));
      }
    } catch {
      /* best-effort */
    }
    await closeServer();
  });

  it("kjører hele flyten ende-til-ende og logger telemetri", async () => {
    // 1) Åpne saken — GET detalj.
    const open = await jsonGet<SupportThreadDetailResponse>(
      `${serverUrl}/api/admin/support/threads/${threadId}`,
    );
    assert.equal(open.status, 200);
    assert.equal(open.body.thread.id, threadId);
    assert.ok(open.body.messages.length >= 1, "skal ha minst inbound-melding");
    assert.equal(open.body.messages[0].direction, "in");

    // 2) AI-utkast — cached returneres uten OpenAI-kall.
    const draft = await jsonPost<AiDraftResponse>(
      `${serverUrl}/api/admin/support/threads/${threadId}/ai-draft`,
    );
    assert.equal(draft.status, 200, `ai-draft feilet: ${JSON.stringify(draft.body)}`);
    assert.equal(draft.body.cached, true, "skal returnere cached draft");
    assert.equal(draft.body.basedOnMessageId, inboundMsgId);
    assert.ok(typeof draft.body.draft === "string" && draft.body.draft.length > 0);

    // 2b) UI fyrer ai_draft.used-telemetri når agenten faktisk limer inn utkastet.
    const aiUsed = await jsonPost<OkResponse>(
      `${serverUrl}/api/admin/support/threads/${threadId}/events`,
      { kind: "ai_draft.used", payload: { basedOnMessageId: inboundMsgId } },
    );
    assert.equal(aiUsed.status, 200);
    assert.equal(aiUsed.body.ok, true);

    // 3) KB-insert — UI fyrer kb.inserted når agenten limer inn et KB-svar.
    const kbInserted = await jsonPost<OkResponse>(
      `${serverUrl}/api/admin/support/threads/${threadId}/events`,
      { kind: "kb.inserted", payload: { articleId: `${TAG}-kb-1`, slug: "frakt-info" } },
    );
    assert.equal(kbInserted.status, 200);
    assert.equal(kbInserted.body.ok, true);

    // 4) Send svar via /reply (blokkeres som blocked_dev — ingen ekte e-post).
    const reply = await jsonPost<ReplyResponse>(
      `${serverUrl}/api/admin/support/threads/${threadId}/reply`,
      { body: "Hei! Pakken er på vei og leveres i morgen." },
    );
    assert.equal(reply.status, 200, `reply feilet: ${JSON.stringify(reply.body)}`);
    assert.equal(reply.body.ok, true);
    assert.equal(reply.body.sendStatus, "blocked_dev");

    const outAfterReply = await db
      .select()
      .from(supportMessages)
      .where(and(eq(supportMessages.threadId, threadId), eq(supportMessages.direction, "out")));
    assert.equal(outAfterReply.length, 1, "skal være nøyaktig én utgående melding etter send");

    // 4b) Send-telemetri (UI/«/messages»-routen logger dette automatisk;
    // når vi tester via /reply må vi fyre eventet manuelt).
    const sendEvt = await jsonPost<OkResponse>(
      `${serverUrl}/api/admin/support/threads/${threadId}/events`,
      { kind: "send", payload: { channel: "email", length: 42 } },
    );
    assert.equal(sendEvt.status, 200);

    // 5) Lukk saken — verifiserer CSAT-token + auto-send-event.
    const close = await jsonPost<CloseResponse>(
      `${serverUrl}/api/admin/support/threads/${threadId}/close`,
    );
    assert.equal(close.status, 200, `close feilet: ${JSON.stringify(close.body)}`);
    assert.equal(close.body.ok, true);
    assert.equal(close.body.alreadyClosed, false);
    assert.ok(typeof close.body.csatPath === "string" && close.body.csatPath.startsWith("/csat/"));
    assert.ok(typeof close.body.expiresAt === "number" && close.body.expiresAt > Date.now());

    // Tråden er nå resolved.
    const [finalThread] = await db
      .select()
      .from(supportThreads)
      .where(eq(supportThreads.id, threadId))
      .limit(1);
    assert.equal(finalThread.status, "resolved");
    const finalMeta = (finalThread.metadata ?? {}) as Record<string, unknown>;
    assert.equal(finalMeta.csatTicketRef, `thread:${threadId}`);

    // 6) Verifiser at support_thread_events har riktige rader.
    // Vi forventer minst: ai_draft.used, kb.inserted, send, csat_sent.
    const eventsRes = await db.execute<{ kind: string }>(sql`
      SELECT kind FROM support_thread_events WHERE thread_id = ${threadId}
    `);
    const eventRows = (
      (eventsRes as { rows?: Array<{ kind: string }> }).rows ??
      (eventsRes as unknown as Array<{ kind: string }>)
    );
    const kinds = new Set(eventRows.map((r) => String(r.kind)));
    for (const expected of ["ai_draft.used", "kb.inserted", "send", "csat_sent"]) {
      assert.ok(kinds.has(expected), `mangler support_thread_events-rad med kind='${expected}' (fikk: ${[...kinds].join(", ")})`);
    }

    // 6b) Verifiser at CSAT-mailen faktisk gikk gjennom outbound-pathen
    // ved å sjekke at en csat-communication-log med riktig mottaker ble
    // skrevet (BLOCK_OUTBOUND_COMMS gir status='blocked_dev', men loggraden
    // skal eksistere — det er beviset på at sendCsatSurvey ble kalt).
    const csatLogs = await db
      .select()
      .from(communicationLogs)
      .where(
        and(
          eq(communicationLogs.relatedEntityType, "support_thread"),
          eq(communicationLogs.relatedEntityId, threadId),
          eq(communicationLogs.type, "csat_invite"),
        ),
      );
    assert.equal(csatLogs.length, 1, "skal være nøyaktig én csat_survey communication-log etter close");
    assert.equal(csatLogs[0].recipientAddress, TEST_EMAIL, "CSAT-mailen må adresseres til kunden");
    assert.equal(csatLogs[0].channel, "email");

    // CSAT skal være idempotent — kall close en gang til, ikke skriv ny csat_sent.
    const close2 = await jsonPost<CloseResponse>(
      `${serverUrl}/api/admin/support/threads/${threadId}/close`,
    );
    assert.equal(close2.status, 200);
    assert.equal(close2.body.alreadyClosed, true);
    assert.equal(close2.body.csatPath, close.body.csatPath, "csatPath må være uendret ved idempotent close");

    const csatSentCount = await db.execute<{ c: number }>(sql`
      SELECT COUNT(*)::int AS c FROM support_thread_events
      WHERE thread_id = ${threadId} AND kind = 'csat_sent'
    `);
    const csatRows = (
      (csatSentCount as { rows?: Array<{ c: number }> }).rows ??
      (csatSentCount as unknown as Array<{ c: number }>)
    );
    assert.equal(Number(csatRows[0]?.c ?? 0), 1, "csat_sent skal være registrert nøyaktig én gang");
  });
});
