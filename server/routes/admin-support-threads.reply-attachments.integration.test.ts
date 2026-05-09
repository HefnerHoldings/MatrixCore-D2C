// Task #1933 — Cover the support reply route with automated tests.
//
// Branches we lock down i denne fila:
//   1. POST /reply lykkes med vedlegg (mocket object-storage), persisterer
//      attachment-metadata på support_messages og oppretter audit-rad.
//   2. POST /reply for SMS-tråder med vedlegg → 400 (SMS støtter ikke MMS).
//   3. POST /reply hvor totalt vedlegg-størrelse > 25 MB → 413.
//   4. POST /reply for tråd som tilhører en annen front (ikke-superadmin)
//      → 404 (front-scope-vakt).
//   5. POST /threads/upload returnerer normalisert /objects/...-sti.
//
// Tester monkey-patcher ObjectStorageService.prototype slik at
// reply-routen aldri snakker mot Google Cloud Storage. BLOCK_OUTBOUND_COMMS
// settes til "true" så Resend/Twilio aldri kalles.
//
// Krever DATABASE_URL (test-DB). Hopper over hvis ikke tilgjengelig.

import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import type { NextFunction, Request, Response } from "express";

import { db } from "../db";
import { eq, and } from "drizzle-orm";
import { registerAdminSupportThreadsRoutes } from "./admin-support-threads";
import { ObjectStorageService } from "../replit_integrations/object_storage/objectStorage";
import {
  supportThreads,
  supportMessages,
  communicationLogs,
  auditLogs,
} from "@shared/schema";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

const TAG = "task-1933-test";

type SessionShape = { userId: string; role: string; isAdmin: true; frontId?: string | null };
type FrontShape = { front: { id: string } } | undefined;

let nextSession: SessionShape = { userId: "test-user-1933", role: "superadmin", isAdmin: true };
let nextFront: FrontShape = undefined;

async function startServer(): Promise<{ url: string; close: () => Promise<void> }> {
  const app = express();
  app.use(express.json({ limit: "60mb" }));
  app.use((req: Request, _res: Response, next: NextFunction) => {
    (req as any).session = { ...nextSession };
    if (nextFront) (req as any).front = nextFront;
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

// Per-objectPath mock-størrelse for getObjectEntityFile. Setter testene før
// hvert reply-kall.
const mockFileSizes = new Map<string, number>();

const origUploadURL = ObjectStorageService.prototype.getObjectEntityUploadURL;
const origNormalize = ObjectStorageService.prototype.normalizeObjectEntityPath;
const origGetFile = ObjectStorageService.prototype.getObjectEntityFile;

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
          try { await db.delete(communicationLogs).where(eq(communicationLogs.id, m.logId)); } catch {}
        }
      }
      await db.delete(auditLogs).where(
        and(eq(auditLogs.entityType, "support_thread"), eq(auditLogs.entityId, tid)),
      );
    } catch {
      /* best-effort */
    }
  }
}

describe("Task #1933 — support reply route", { skip: SKIP }, () => {
  let serverUrl = "";
  let closeServer: () => Promise<void> = async () => {};
  const originalBlock = process.env.BLOCK_OUTBOUND_COMMS;
  const createdThreadIds: string[] = [];

  before(async () => {
    process.env.BLOCK_OUTBOUND_COMMS = "true";

    // Monkey-patch object storage så vi aldri snakker mot GCS.
    ObjectStorageService.prototype.getObjectEntityUploadURL = async function () {
      return "https://storage.googleapis.com/test-bucket/.private/uploads/abc-1933";
    };
    ObjectStorageService.prototype.normalizeObjectEntityPath = function (rawPath: string) {
      if (rawPath.startsWith("https://storage.googleapis.com/")) {
        return "/objects/uploads/abc-1933";
      }
      return rawPath;
    };
    ObjectStorageService.prototype.getObjectEntityFile = async function (objectPath: string) {
      const size = mockFileSizes.get(objectPath) ?? 1024;
      return {
        async download() {
          return [Buffer.alloc(size)];
        },
      } as any;
    };

    const s = await startServer();
    serverUrl = s.url;
    closeServer = s.close;
  });

  after(async () => {
    if (originalBlock === undefined) delete process.env.BLOCK_OUTBOUND_COMMS;
    else process.env.BLOCK_OUTBOUND_COMMS = originalBlock;
    ObjectStorageService.prototype.getObjectEntityUploadURL = origUploadURL;
    ObjectStorageService.prototype.normalizeObjectEntityPath = origNormalize;
    ObjectStorageService.prototype.getObjectEntityFile = origGetFile;
    await cleanup(createdThreadIds);
    await closeServer();
  });

  async function createEmailThread(opts: { frontId?: string | null; recipient?: string } = {}): Promise<string> {
    const threadId = `${TAG}-thread-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    createdThreadIds.push(threadId);
    await db.insert(supportThreads).values({
      id: threadId,
      frontId: opts.frontId ?? null,
      channel: "email",
      subject: "Reply-test 1933",
      status: "open",
      priority: "normal",
      slaCategory: "default",
      lastCustomerMessageAt: new Date(Date.now() - 60_000),
      metadata: {
        test: TAG,
        recipientAddress: opts.recipient ?? `${TAG}-kunde@example.test`,
        recipientName: "Reply Tester",
        source: "inbound",
      },
    });
    return threadId;
  }

  async function createSmsThread(): Promise<string> {
    const threadId = `${TAG}-sms-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    createdThreadIds.push(threadId);
    await db.insert(supportThreads).values({
      id: threadId,
      channel: "sms",
      subject: "SMS-test 1933",
      status: "open",
      priority: "normal",
      slaCategory: "default",
      lastCustomerMessageAt: new Date(Date.now() - 60_000),
      metadata: { test: TAG, recipientAddress: "+4790000000", recipientName: "SMS Tester" },
    });
    return threadId;
  }

  it("POST /reply med vedlegg lagrer attachment-metadata + audit-rad", async () => {
    nextSession = { userId: "test-user-1933", role: "superadmin", isAdmin: true };
    nextFront = undefined;
    const threadId = await createEmailThread();
    mockFileSizes.set("/objects/att-ok-1", 4096);
    mockFileSizes.set("/objects/att-ok-2", 8192);

    const resp = await fetch(`${serverUrl}/api/admin/support/threads/${threadId}/reply`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        body: "Hei! Vedleggene følger med.",
        attachments: [
          { objectPath: "/objects/att-ok-1", filename: "kvittering.pdf", contentType: "application/pdf" },
          { objectPath: "/objects/att-ok-2", filename: "skjermbilde.png", contentType: "image/png" },
        ],
      }),
    });
    const body = await resp.json();
    assert.equal(resp.status, 200, `forventet 200, fikk ${resp.status}: ${JSON.stringify(body)}`);
    assert.equal(body.ok, true);
    assert.equal(body.sendStatus, "blocked_dev");

    // Verifiser at attachment-metadata er persistert på out-meldingen.
    const outRows = await db
      .select()
      .from(supportMessages)
      .where(and(eq(supportMessages.threadId, threadId), eq(supportMessages.direction, "out")));
    assert.equal(outRows.length, 1);
    const meta = (outRows[0].metadata ?? {}) as Record<string, any>;
    const atts = meta.attachments as any[];
    assert.ok(Array.isArray(atts) && atts.length === 2, "skal lagre begge vedlegg på meldingen");
    assert.equal(atts[0].filename, "kvittering.pdf");
    assert.equal(atts[0].size, 4096);
    assert.equal(atts[1].size, 8192);

    // Audit-rad skal være opprettet med attachmentCount/attachmentBytes.
    const audits = await db
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.entityType, "support_thread"), eq(auditLogs.entityId, threadId)));
    const replyAudit = audits.find((a) => a.action === "support_thread.reply");
    assert.ok(replyAudit, "skal være en support_thread.reply audit-rad");
    const details = (replyAudit!.details ?? {}) as Record<string, any>;
    assert.equal(details.attachmentCount, 2);
    assert.equal(details.attachmentBytes, 4096 + 8192);
  });

  it("POST /reply for SMS-tråd med vedlegg gir 400", async () => {
    nextSession = { userId: "test-user-1933", role: "superadmin", isAdmin: true };
    nextFront = undefined;
    const threadId = await createSmsThread();

    const resp = await fetch(`${serverUrl}/api/admin/support/threads/${threadId}/reply`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        body: "Hei – test",
        attachments: [{ objectPath: "/objects/att-sms", filename: "f.pdf" }],
      }),
    });
    const body = await resp.json();
    assert.equal(resp.status, 400, `forventet 400, fikk ${resp.status}: ${JSON.stringify(body)}`);
    assert.match(String(body.error ?? ""), /SMS/i);

    // Sanity: ingen out-melding skal være skrevet.
    const outRows = await db
      .select()
      .from(supportMessages)
      .where(and(eq(supportMessages.threadId, threadId), eq(supportMessages.direction, "out")));
    assert.equal(outRows.length, 0);
  });

  it("POST /reply med vedlegg over 25 MB totalt gir 413", async () => {
    nextSession = { userId: "test-user-1933", role: "superadmin", isAdmin: true };
    nextFront = undefined;
    const threadId = await createEmailThread();
    // To filer på 15 MB = 30 MB totalt → over 25 MB-grensen.
    const big = 15 * 1024 * 1024;
    mockFileSizes.set("/objects/att-big-1", big);
    mockFileSizes.set("/objects/att-big-2", big);

    const resp = await fetch(`${serverUrl}/api/admin/support/threads/${threadId}/reply`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        body: "Med store vedlegg",
        attachments: [
          { objectPath: "/objects/att-big-1", filename: "stor1.bin" },
          { objectPath: "/objects/att-big-2", filename: "stor2.bin" },
        ],
      }),
    });
    const body = await resp.json();
    assert.equal(resp.status, 413, `forventet 413, fikk ${resp.status}: ${JSON.stringify(body)}`);
    assert.match(String(body.error ?? ""), /MB|store/i);

    // Ingen out-melding skal være skrevet.
    const outRows = await db
      .select()
      .from(supportMessages)
      .where(and(eq(supportMessages.threadId, threadId), eq(supportMessages.direction, "out")));
    assert.equal(outRows.length, 0);
  });

  it("POST /reply blokkeres for annen front (ikke-superadmin) → 404", async () => {
    nextSession = { userId: "test-user-1933", role: "admin", isAdmin: true, frontId: "front-A" };
    nextFront = { front: { id: "front-A" } };
    const threadId = await createEmailThread({ frontId: "front-B" });

    const resp = await fetch(`${serverUrl}/api/admin/support/threads/${threadId}/reply`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ body: "Burde ikke gå gjennom" }),
    });
    const body = await resp.json();
    assert.equal(resp.status, 404, `forventet 404, fikk ${resp.status}: ${JSON.stringify(body)}`);
    assert.match(String(body.error ?? ""), /finnes ikke/i);

    const outRows = await db
      .select()
      .from(supportMessages)
      .where(and(eq(supportMessages.threadId, threadId), eq(supportMessages.direction, "out")));
    assert.equal(outRows.length, 0);
  });

  it("POST /threads/upload returnerer normalisert /objects/-sti", async () => {
    nextSession = { userId: "test-user-1933", role: "superadmin", isAdmin: true };
    nextFront = undefined;

    const resp = await fetch(`${serverUrl}/api/admin/support/threads/upload`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ filename: "kvittering.pdf", contentType: "application/pdf", size: 1024 }),
    });
    const body = await resp.json();
    assert.equal(resp.status, 200, `forventet 200, fikk ${resp.status}: ${JSON.stringify(body)}`);
    assert.equal(typeof body.uploadURL, "string");
    assert.match(body.uploadURL, /^https:\/\//);
    assert.equal(typeof body.objectPath, "string");
    assert.match(body.objectPath, /^\/objects\//, "objectPath skal være normalisert til /objects/...");
    assert.equal(body.filename, "kvittering.pdf");
    assert.equal(body.contentType, "application/pdf");
  });
});
