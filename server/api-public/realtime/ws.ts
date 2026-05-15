// Task #2304 — WebSocket-server for /api/v1/realtime.
//
// Auth: ?api_key=mck_… eller Sec-WebSocket-Protocol: bearer,<token>.
// Aksepterer både BaaS API-nøkler og OAuth-tokens (mco_at_…).
// Klient-protokoll (JSON-meldinger):
//   { "op": "subscribe",   "channels": ["orders","inventory"] }
//   { "op": "unsubscribe", "channels": ["orders"] }
//   { "op": "ping" }
//   server → klient:
//   { "type": "ready",   "channels": [...] }
//   { "type": "event",   "channel": "...", "event_type": "...", "data": {...}, "at": 1234 }
//   { "type": "pong" }
//   { "type": "error",   "code": "...", "message": "..." }
import { WebSocketServer, WebSocket } from "ws";
import type { Server, IncomingMessage } from "http";
import { sql } from "drizzle-orm";
import { db } from "../../db";
import { logger } from "../../logger";
import { hashApiKey, isBaasKey, isOauthAccessToken } from "../middleware/api-key-auth";
import { resolveOauthAccessToken } from "../oauth";
import { baasApiKeys, BAAS_REALTIME_CHANNELS, type BaasRealtimeChannel } from "@shared/schema";
import { baasRealtimeBus } from "./event-bus";

interface AuthedSocket {
  tenantId: string;
  apiKeyId: string;
  scopes: string[];
}

async function resolveAuth(raw: string | null | undefined): Promise<AuthedSocket | null> {
  if (!raw) return null;
  if (isOauthAccessToken(raw)) {
    const r = await resolveOauthAccessToken(raw);
    return r ? { tenantId: r.tenantId, apiKeyId: r.tokenId, scopes: r.scopes } : null;
  }
  if (!isBaasKey(raw)) return null;
  const hash = hashApiKey(raw);
  const rows = await db.select().from(baasApiKeys)
    .where(sql`${baasApiKeys.keyHash} = ${hash}`).limit(1);
  const k = rows[0];
  if (!k || k.revokedAt || (k.expiresAt && k.expiresAt < new Date())) return null;
  return { tenantId: k.tenantId, apiKeyId: k.id, scopes: (k.scopes as string[]) ?? [] };
}

function tokenFromRequest(req: IncomingMessage): string | null {
  const url = new URL(req.url ?? "/", "http://x");
  const fromQuery = url.searchParams.get("api_key") ?? url.searchParams.get("access_token");
  if (fromQuery) return fromQuery;
  const proto = req.headers["sec-websocket-protocol"];
  if (typeof proto === "string") {
    // Format "bearer, <token>"
    const parts = proto.split(",").map((s) => s.trim());
    const idx = parts.findIndex((p) => p.toLowerCase() === "bearer");
    if (idx >= 0 && parts[idx + 1]) return parts[idx + 1];
  }
  const auth = req.headers.authorization;
  if (auth?.toLowerCase().startsWith("bearer ")) return auth.slice(7).trim();
  return null;
}

export function setupBaasRealtimeWebSocket(server: Server): WebSocketServer {
  const wss = new WebSocketServer({ server, path: "/api/v1/realtime" });
  wss.on("connection", async (ws: WebSocket, req: IncomingMessage) => {
    const raw = tokenFromRequest(req);
    const auth = await resolveAuth(raw);
    if (!auth) {
      try { ws.send(JSON.stringify({ type: "error", code: "unauthorized" })); } catch { /* ignore */ }
      ws.close(4401, "unauthorized");
      return;
    }
    const subscribed = new Map<BaasRealtimeChannel, () => void>();
    const subscribe = (channels: BaasRealtimeChannel[]) => {
      for (const ch of channels) {
        if (!(BAAS_REALTIME_CHANNELS as readonly string[]).includes(ch)) continue;
        if (subscribed.has(ch)) continue;
        const off = baasRealtimeBus().subscribe(ch, auth.tenantId, (event) => {
          if (ws.readyState !== WebSocket.OPEN) return;
          try {
            ws.send(JSON.stringify({
              type: "event",
              channel: event.channel,
              event_type: event.type,
              data: event.data,
              at: event.at,
            }));
          } catch { /* ignore */ }
        });
        subscribed.set(ch, off);
      }
    };
    const unsubscribe = (channels: BaasRealtimeChannel[]) => {
      for (const ch of channels) {
        const off = subscribed.get(ch);
        if (off) { off(); subscribed.delete(ch); }
      }
    };

    // Default: subscribe alle kanaler — klient kan refine senere.
    subscribe([...BAAS_REALTIME_CHANNELS]);
    try {
      ws.send(JSON.stringify({ type: "ready", channels: [...subscribed.keys()], tenantId: auth.tenantId }));
    } catch { /* ignore */ }

    ws.on("message", (data) => {
      let msg: { op?: string; channels?: string[] };
      try { msg = JSON.parse(data.toString()); } catch {
        try { ws.send(JSON.stringify({ type: "error", code: "bad_json" })); } catch { /* ignore */ }
        return;
      }
      if (msg.op === "ping") {
        try { ws.send(JSON.stringify({ type: "pong" })); } catch { /* ignore */ }
        return;
      }
      if (msg.op === "subscribe" && Array.isArray(msg.channels)) {
        subscribe(msg.channels as BaasRealtimeChannel[]);
        try { ws.send(JSON.stringify({ type: "subscribed", channels: [...subscribed.keys()] })); } catch { /* ignore */ }
        return;
      }
      if (msg.op === "unsubscribe" && Array.isArray(msg.channels)) {
        unsubscribe(msg.channels as BaasRealtimeChannel[]);
        try { ws.send(JSON.stringify({ type: "unsubscribed", channels: [...subscribed.keys()] })); } catch { /* ignore */ }
        return;
      }
      try { ws.send(JSON.stringify({ type: "error", code: "unknown_op" })); } catch { /* ignore */ }
    });

    const heartbeat = setInterval(() => {
      if (ws.readyState !== WebSocket.OPEN) return;
      try { ws.ping(); } catch { /* ignore */ }
    }, 25_000);

    ws.on("close", () => {
      clearInterval(heartbeat);
      for (const off of subscribed.values()) off();
      subscribed.clear();
    });
    ws.on("error", (err) => {
      logger.warn("BaasRealtimeWS", "socket error", { err: String(err) });
    });
  });

  logger.info("BaasRealtimeWS", "WebSocket server attached at /api/v1/realtime");
  return wss;
}
