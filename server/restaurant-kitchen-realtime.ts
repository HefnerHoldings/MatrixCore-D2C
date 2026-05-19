// Task #2790 — WebSocket-bro for kjøkken-skjermen.
//
// Validerer admin-cookie (samme oppskrift som helpdesk-realtime) og pusher
// kjøkken-event-er for adminens tenant via `restaurantKitchenBus`.
import type { IncomingMessage, Server } from "http";
import cookie from "cookie";
import signature from "cookie-signature";
import { eq, sql } from "drizzle-orm";
import { WebSocket, WebSocketServer } from "ws";
import { db, pool } from "./db";
import { organizations } from "@shared/schema";
import { logger } from "./logger";
import { restaurantKitchenBus, type KitchenEvent } from "./services/restaurant-kitchen/event-bus";

const TAG = "RestaurantKitchenRealtime";
const HEARTBEAT_MS = 25_000;

interface AdminAuth { tenantId: string; userId: string; }

async function validateAdmin(req: IncomingMessage): Promise<AdminAuth | null> {
  const cookieHeader = req.headers.cookie;
  if (!cookieHeader) return null;
  const cookies = cookie.parse(cookieHeader);
  const cookieName = process.env.NODE_ENV === "production" ? "__Host-sid" : "sid";
  const raw = cookies[cookieName];
  if (!raw) return null;
  const secret = process.env.SESSION_SECRET;
  if (!secret) return null;
  let sid: string | false = raw;
  if (raw.startsWith("s:")) {
    sid = signature.unsign(raw.slice(2), secret);
    if (sid === false) return null;
  }
  try {
    const r = await pool.query('SELECT sess FROM "session" WHERE sid = $1 AND expire > NOW()', [sid]);
    const sess = r.rows?.[0]?.sess as
      | { isAdmin?: boolean; userId?: string; activeOrgId?: string | null; frontId?: string | null }
      | undefined;
    if (!sess?.isAdmin || !sess.userId) return null;
    let tenantId: string | null = null;
    if (sess.activeOrgId) {
      const orgRow = await db.select({ tenantId: organizations.tenantId })
        .from(organizations).where(eq(organizations.id, sess.activeOrgId)).limit(1);
      tenantId = orgRow[0]?.tenantId ?? null;
    }
    if (!tenantId && sess.frontId) {
      const r2 = await db.execute(sql`
        SELECT o.tenant_id AS t FROM fronts f
        LEFT JOIN organizations o ON o.id = f.organization_id
        WHERE f.id = ${sess.frontId} LIMIT 1
      `);
      const row = (r2 as unknown as { rows?: Array<{ t: string | null }> }).rows?.[0];
      tenantId = row?.t ?? null;
    }
    if (!tenantId) {
      const r3 = await db.execute(sql`SELECT id FROM tenants ORDER BY created_at LIMIT 1`);
      tenantId = (r3 as unknown as { rows?: Array<{ id: string }> }).rows?.[0]?.id ?? null;
    }
    if (!tenantId) return null;
    return { tenantId, userId: sess.userId };
  } catch (err) {
    logger.warn(TAG, "admin session validate failed", { error: err instanceof Error ? err.message : String(err) });
    return null;
  }
}

function safeSend(ws: WebSocket, payload: unknown): void {
  if (ws.readyState !== WebSocket.OPEN) return;
  try { ws.send(JSON.stringify(payload)); } catch { /* noop */ }
}

export function setupRestaurantKitchenRealtimeWebSocket(server: Server): WebSocketServer {
  const wss = new WebSocketServer({ server, path: "/ws/restaurant-kitchen" });

  wss.on("connection", async (ws: WebSocket, req: IncomingMessage) => {
    const auth = await validateAdmin(req);
    if (!auth) { ws.close(4401, "unauthorized"); return; }
    const unsubscribe = restaurantKitchenBus.subscribeTenant(auth.tenantId, (ev: KitchenEvent) => {
      safeSend(ws, { type: "kitchen.event", event: ev });
    });
    safeSend(ws, { type: "kitchen.ready", tenantId: auth.tenantId });
    logger.info(TAG, `admin subscribed (tenant=${auth.tenantId}, user=${auth.userId})`);

    const heartbeat = setInterval(() => {
      if (ws.readyState !== WebSocket.OPEN) return;
      try { ws.ping(); } catch { /* noop */ }
    }, HEARTBEAT_MS);

    ws.on("message", (raw: Buffer) => {
      try {
        const msg = JSON.parse(raw.toString());
        if (msg?.type === "ping") safeSend(ws, { type: "pong", at: Date.now() });
      } catch { /* noop */ }
    });

    const teardown = () => { try { unsubscribe(); } catch { /* noop */ } clearInterval(heartbeat); };
    ws.on("close", teardown);
    ws.on("error", (err) => {
      logger.warn(TAG, "ws error", { error: err.message });
      teardown();
    });
  });

  logger.info(TAG, "WebSocket server bound at /ws/restaurant-kitchen");
  return wss;
}
