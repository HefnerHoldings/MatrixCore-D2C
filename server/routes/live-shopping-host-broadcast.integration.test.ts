// Task #2363 — Integrasjonstest for at vert-meldinger og pin oppdateres
// live på alle skjermer. Verifiserer at:
//   1. POST /api/admin/live-shopping/:id/host-chat bredkaster
//      `live:host_chat` på /ws/live?slug=<slug> med distinct payload.
//   2. POST .../:messageId/pin (true/false) bredkaster `live:host_pin`
//      med messageId / null.
//   3. En pinnet host_chat eldre enn 30-min-vinduet returneres fortsatt
//      av GET /api/storefront/v1/live/:slug/live (lookup-greinen).
//
// Hopper rent når DATABASE_URL ikke er satt.

import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import { WebSocket } from "ws";
import { eq, inArray } from "drizzle-orm";

import { db } from "../db";
import { liveShows, liveShowProducts, liveShowEvents, frontFeatureFlags, paymentProviders } from "@shared/schema";
import { ensureLiveShoppingTables } from "../services/live-shopping-ensure";
import { invalidateFrontFeatureCache } from "../services/front-features";
import { registerAdminLiveShoppingRoutes } from "./admin-live-shopping";
import { registerStorefrontV1Routes } from "./storefront-v1";
import { setupLiveWebSocket } from "../websocket";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

const RUN_ID = `t2363-${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
const FRONT_ID = `front-${RUN_ID}`;
const SLUG = `${RUN_ID}-show`;

interface Wired {
  port: number;
  close: () => Promise<void>;
}

async function listenServer(): Promise<Wired> {
  const app = express();
  app.use(express.json());
  app.set("trust proxy", true);
  // Felles middleware: admin-session med tilgang til FRONT_ID, og en
  // resolved storefront-front så /api/storefront/v1-rutene har req.front.
  app.use((req: Request, _res: Response, next: NextFunction) => {
    (req as Request & { session: Record<string, unknown> }).session = {
      isAdmin: true,
      role: "admin",
      userId: `u-${RUN_ID}`,
      frontId: FRONT_ID,
    };
    (req as Request & { user?: unknown }).user = { id: `u-${RUN_ID}`, username: "Vert" };
    (req as Request & { front?: unknown }).front = {
      front: { id: FRONT_ID, slug: SLUG, name: SLUG, isDefault: false, isActive: true },
      source: "test",
    };
    next();
  });
  registerAdminLiveShoppingRoutes(app);
  registerStorefrontV1Routes(app);

  return new Promise((resolve) => {
    const server = http.createServer(app);
    setupLiveWebSocket(server);
    server.listen(0, () => {
      const port = (server.address() as { port: number }).port;
      resolve({
        port,
        close: () => new Promise((res) => server.close(() => res())),
      });
    });
  });
}

async function call(
  port: number,
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; body: any }> {
  return new Promise((resolve) => {
    const data = body == null ? "" : JSON.stringify(body);
    const req = http.request(
      {
        host: "127.0.0.1",
        port,
        path,
        method,
        headers: data
          ? { "Content-Type": "application/json", "Content-Length": String(Buffer.byteLength(data)) }
          : {},
      },
      (res) => {
        let buf = "";
        res.on("data", (c: Buffer) => (buf += c.toString("utf8")));
        res.on("end", () => {
          try {
            resolve({ status: res.statusCode ?? 0, body: buf ? JSON.parse(buf) : null });
          } catch {
            resolve({ status: res.statusCode ?? 0, body: buf });
          }
        });
      },
    );
    if (data) req.write(data);
    req.end();
  });
}

interface WiredWs {
  ws: WebSocket;
  messages: Array<{ type: string; data: Record<string, unknown> }>;
  waitFor: (predicate: (m: { type: string; data: Record<string, unknown> }) => boolean, timeoutMs?: number) => Promise<{ type: string; data: Record<string, unknown> }>;
  close: () => void;
}

async function connectViewer(port: number, slug: string): Promise<WiredWs> {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/live?slug=${encodeURIComponent(slug)}`);
  const messages: Array<{ type: string; data: Record<string, unknown> }> = [];
  const listeners = new Set<(m: { type: string; data: Record<string, unknown> }) => void>();
  ws.on("message", (raw) => {
    let parsed: { type: string; data?: Record<string, unknown> };
    try { parsed = JSON.parse(raw.toString()); } catch { return; }
    const msg = { type: parsed.type, data: parsed.data ?? {} };
    messages.push(msg);
    for (const l of listeners) l(msg);
  });
  await new Promise<void>((resolve, reject) => {
    ws.once("open", () => resolve());
    ws.once("error", reject);
  });
  // Vent på første "connected"-melding for å sikre serveren har lagt
  // klienten i bucket-en før vi sender events.
  await new Promise<void>((resolve) => {
    if (messages.find((m) => m.type === "connected")) return resolve();
    const fn = (m: { type: string }) => {
      if (m.type === "connected") {
        listeners.delete(fn);
        resolve();
      }
    };
    listeners.add(fn);
  });

  return {
    ws,
    messages,
    waitFor: (predicate, timeoutMs = 3000) =>
      new Promise((resolve, reject) => {
        const found = messages.find(predicate);
        if (found) return resolve(found);
        const t = setTimeout(() => {
          listeners.delete(fn);
          reject(new Error(`Timeout — fikk ikke matchende WS-melding på ${timeoutMs}ms. Sett: ${JSON.stringify(messages)}`));
        }, timeoutMs);
        const fn = (m: { type: string; data: Record<string, unknown> }) => {
          if (predicate(m)) {
            clearTimeout(t);
            listeners.delete(fn);
            resolve(m);
          }
        };
        listeners.add(fn);
      }),
    close: () => ws.close(),
  };
}

async function seedShow(): Promise<{ id: string }> {
  const start = new Date(Date.now() - 60_000);
  const end = new Date(Date.now() + 3_600_000);
  const [row] = await db.insert(liveShows).values({
    frontId: FRONT_ID,
    slug: SLUG,
    title: "Live host-broadcast",
    videoKind: "hls",
    videoUrl: "https://cdn.example.no/live.m3u8",
    startAt: start,
    endAt: end,
    status: "live",
  }).returning();
  return { id: row.id };
}

async function enableLiveShoppingFeature(): Promise<void> {
  await db.insert(frontFeatureFlags).values({
    frontId: FRONT_ID,
    featureKey: "live_shopping",
    isEnabled: true,
  }).onConflictDoUpdate({
    target: [frontFeatureFlags.frontId, frontFeatureFlags.featureKey],
    set: { isEnabled: true, updatedAt: new Date() },
  });
  invalidateFrontFeatureCache(FRONT_ID);
}

async function cleanup(): Promise<void> {
  const showRows = await db.select({ id: liveShows.id }).from(liveShows).where(eq(liveShows.frontId, FRONT_ID));
  if (showRows.length) {
    const ids = showRows.map((r) => r.id);
    await db.delete(liveShowEvents).where(inArray(liveShowEvents.showId, ids));
    await db.delete(liveShowProducts).where(inArray(liveShowProducts.showId, ids));
    await db.delete(liveShows).where(inArray(liveShows.id, ids));
  }
  await db.delete(frontFeatureFlags).where(eq(frontFeatureFlags.frontId, FRONT_ID));
  await db.delete(paymentProviders).where(eq(paymentProviders.frontId, FRONT_ID));
  invalidateFrontFeatureCache(FRONT_ID);
}

describe("live-shopping host-chat/host-pin live broadcast (Task #2363)", { skip: SKIP }, () => {
  let server: Wired;
  let showId = "";

  before(async () => {
    await ensureLiveShoppingTables();
    await cleanup();
    // Admin-handleren krever en aktiv PSP for å OPPRETTE et show, men
    // ikke for å POSTe host-chat. Vi seeder showet direkte via DB for
    // å holde testen scope-ren.
    const seeded = await seedShow();
    showId = seeded.id;
    await enableLiveShoppingFeature();
    server = await listenServer();
  });

  after(async () => {
    if (server) await server.close();
    await cleanup();
  });

  it("admin host-chat bredkaster live:host_chat til tilkoblede seere", async () => {
    const viewer = await connectViewer(server.port, SLUG);
    try {
      const res = await call(server.port, "POST", `/api/admin/live-shopping/${showId}/host-chat`, {
        text: "Hei alle sammen!",
        hostName: "Anna",
      });
      assert.equal(res.status, 201, JSON.stringify(res.body));
      assert.equal(res.body.ok, true);
      const msgId = res.body.message.id as string;

      const wsMsg = await viewer.waitFor((m) => m.type === "live:host_chat");
      assert.equal(wsMsg.data.id, msgId);
      assert.equal(wsMsg.data.text, "Hei alle sammen!");
      assert.equal(wsMsg.data.hostName, "Anna");
      assert.equal(wsMsg.data.pinned, false);
      assert.ok(typeof wsMsg.data.createdAt === "string" && wsMsg.data.createdAt.length > 0);
    } finally {
      viewer.close();
    }
  });

  it("pin / unpin bredkaster live:host_pin med messageId og null", async () => {
    // Seed en ny host_chat-melding direkte (uten pin) som vi kan toggle på.
    const [row] = await db.insert(liveShowEvents).values({
      showId,
      frontId: FRONT_ID,
      kind: "host_chat",
      metadata: { text: "Velkommen!", hostName: "Anna", pinned: false },
    }).returning();
    const messageId = row.id;

    const viewer = await connectViewer(server.port, SLUG);
    try {
      // Pin
      const r1 = await call(server.port, "POST", `/api/admin/live-shopping/${showId}/host-chat/${messageId}/pin`, { pinned: true });
      assert.equal(r1.status, 200, JSON.stringify(r1.body));
      assert.equal(r1.body.pinnedHostMessageId, messageId);
      const pinMsg = await viewer.waitFor((m) => m.type === "live:host_pin" && m.data.messageId === messageId);
      assert.equal(pinMsg.data.messageId, messageId);

      // Verifiser at DB-en faktisk speiler pin-en (banner ville lese
      // herfra på sider som lastes etter eventet).
      const [show] = await db.select().from(liveShows).where(eq(liveShows.id, showId));
      assert.equal(show.pinnedHostMessageId, messageId);

      // Unpin
      const r2 = await call(server.port, "POST", `/api/admin/live-shopping/${showId}/host-chat/${messageId}/pin`, { pinned: false });
      assert.equal(r2.status, 200);
      assert.equal(r2.body.pinnedHostMessageId, null);
      const unpinMsg = await viewer.waitFor((m) => m.type === "live:host_pin" && m.data.messageId === null);
      assert.equal(unpinMsg.data.messageId, null);

      const [show2] = await db.select().from(liveShows).where(eq(liveShows.id, showId));
      assert.equal(show2.pinnedHostMessageId, null);
    } finally {
      viewer.close();
    }
  });

  it("pinnet host-melding overlever utenfor 30-min-vinduet (lookup-greinen i /live/:slug/live)", async () => {
    // Seed en host_chat eldre enn 30-min-vinduet (-45 min), så pin den
    // direkte via liveShows.pinnedHostMessageId. /live/:slug/live skal
    // fortsatt levere `pinnedHostMessage` via fallback-greinen som slår
    // opp pin-iden separat når den ikke ligger i de siste 30 minuttene.
    const oldCreated = new Date(Date.now() - 45 * 60_000);
    const [oldRow] = await db.insert(liveShowEvents).values({
      showId,
      frontId: FRONT_ID,
      kind: "host_chat",
      metadata: { text: "Eldre kunngjøring", hostName: "Anna", pinned: true },
      createdAt: oldCreated,
    }).returning();
    await db.update(liveShows).set({
      pinnedHostMessageId: oldRow.id,
      updatedAt: new Date(),
    }).where(eq(liveShows.id, showId));

    const res = await call(server.port, "GET", `/api/storefront/v1/live/${SLUG}/live`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.ok(res.body.pinnedHostMessage, "pinnedHostMessage skal være satt selv når raden er eldre enn 30 min");
    assert.equal(res.body.pinnedHostMessage.id, oldRow.id);
    assert.equal(res.body.pinnedHostMessage.text, "Eldre kunngjøring");
    assert.equal(res.body.pinnedHostMessage.pinned, true);

    // Den gamle meldingen skal IKKE ligge i den vanlige hostMessages-
    // listen (siste 30 min) — bare i pinnedHostMessage.
    const inList = (res.body.hostMessages as Array<{ id: string }>).some((m) => m.id === oldRow.id);
    assert.equal(inList, false, "gammel host_chat skal ikke lekke inn i 30-min-listen");
  });
});
