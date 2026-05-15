import { WebSocketServer, WebSocket } from "ws";
import type { Server } from "http";
import type { IncomingMessage } from "http";
import cookie from "cookie";
import signature from "cookie-signature";
import { logger } from "./logger";
import { getDefaultCacheTransport, type CacheTransport } from "./cache/shared-cache";

let wss: WebSocketServer | null = null;
const clients = new Set<WebSocket>();

export type WsEventType =
  | "order:new"
  | "order:status_changed"
  | "visitor:new"
  | "fraud:alert"
  | "system:event"
  | "content:published"
  | "notification:critical"
  // Task #983 — Et kvalitets-varsel i Article Hub ble manuelt kvittert
  // ut av en admin. Brukes for å oppdatere widget-en hos andre påloggede
  // admins i sanntid slik at de ikke begynner på samme tiltak.
  | "quality_alert:ack"
  // Task #1862 — Carrier-tracking-poller (eller manuell refresh) har
  // skrevet nye events for en ordres shipment. Klienten bruker dette
  // til å invalidere ordre-detalj + shipment-queries i sanntid slik at
  // admin ser nye stopp uten å reloade. data: { orderId, shipmentId,
  // newEvents, status, source: "auto" | "manual" }.
  | "order:tracking_updated"
  // Task #1893 — Innboks: real-time push når en sak endrer state
  // (nye meldinger, tildeling, prioritet, brudd, lukket) eller når
  // en agent åpner/lukker en sak (presence). Klienten invaliderer
  // /api/admin/support/threads* og /api/admin/inbox/sla-status.
  | "support:new_thread"
  | "support:new_message"
  | "support:assigned"
  | "support:priority_changed"
  | "support:thread_closed"
  | "support:sla_breach"
  | "support:presence"
  // Task #2117 — Live-shopping: admin publiserer en cue (produkt-spotlight,
  // rabattkode, status-bytte) som pushes til alle storefront-klienter på
  // riktig show-slug i sanntid. Ankrer mot `/ws/live?slug=<slug>`.
  | "live:cue"
  | "live:status"
  // Task #2345 — Verten/admin sender en chat-melding tilbake til seerne
  // mens sendingen pågår. data: { id, text, hostName, pinned, createdAt }.
  | "live:host_chat"
  // Task #2345 — Pinne/unpinne en host-melding over chat-strømmen.
  // data: { messageId } eller { messageId: null } for å unpinne.
  | "live:host_pin"
  // Task #2386 — Kunde-Hub real-time. `customer:note_changed` fyres ved
  // create/patch/delete av customer_notes. `customer:activity_changed`
  // fyres ved create/delete av customer_activity_comments. data:
  // { customerId, action: "created"|"updated"|"deleted", noteId? }.
  | "customer:note_changed"
  | "customer:activity_changed";

export interface WsEvent {
  type: WsEventType;
  data: Record<string, unknown>;
  timestamp: number;
}

function validateSession(req: IncomingMessage): boolean {
  const cookieHeader = req.headers.cookie;
  if (!cookieHeader) return false;

  const cookies = cookie.parse(cookieHeader);
  const isProduction = process.env.NODE_ENV === "production";
  const cookieName = isProduction ? "__Host-sid" : "sid";
  const sessionCookie = cookies[cookieName];

  if (!sessionCookie) return false;

  const secret = process.env.SESSION_SECRET;
  if (!secret) return true;

  if (sessionCookie.startsWith("s:")) {
    const unsigned = signature.unsign(sessionCookie.slice(2), secret);
    return unsigned !== false;
  }

  return !!sessionCookie;
}

export function setupWebSocket(server: Server): WebSocketServer {
  wss = new WebSocketServer({ server, path: "/ws" });
  // Task #1862 — Abonner eagerly på cross-instans broadcast-kanalen
  // ved oppstart slik at en node som KUN serverer WS-klienter (uten
  // selv å publisere noen tracking-events) likevel mottar events
  // fra andre noder og leverer dem til sine clients.
  ensureBroadcastTransport();

  wss.on("connection", (ws: WebSocket, req: IncomingMessage) => {
    if (!validateSession(req)) {
      ws.close(4401, "Unauthorized");
      return;
    }

    clients.add(ws);

    ws.send(JSON.stringify({
      type: "connected",
      data: { clientCount: clients.size },
      timestamp: Date.now(),
    }));

    ws.on("close", () => {
      clients.delete(ws);
    });

    ws.on("error", () => {
      clients.delete(ws);
    });

    ws.on("message", (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        if (msg.type === "ping") {
          ws.send(JSON.stringify({ type: "pong", timestamp: Date.now() }));
        }
      } catch {}
    });
  });

  return wss;
}

export function broadcast(type: WsEventType, data: Record<string, unknown> = {}): void {
  if (!wss) return;

  const event: WsEvent = {
    type,
    data,
    timestamp: Date.now(),
  };

  const message = JSON.stringify(event);

  for (const client of clients) {
    if (client.readyState === WebSocket.OPEN) {
      try {
        client.send(message);
      } catch {}
    }
  }
}

// =====================================================================
// Task #1862 — Cross-instans WebSocket-broadcast.
//
// `broadcast()` over når kun klienter som er koblet til DENNE Node-
// prosessen. I prod kjører vi flere instanser bak load-balanceren, så
// en tracking-event som genereres på node A må også fyres ut til
// admin-klienter som tilfeldigvis er koblet på node B.
//
// Vi gjenbruker SharedCache-transporten (Postgres LISTEN/NOTIFY når
// `CACHE_TRANSPORT=postgres-notify`, ellers in-memory som er en no-op
// cross-process). Hver melding merkes med en `instanceId` slik at vi
// dropper vårt eget ekko og ikke dobbel-leverer til lokale clients.
// Designet speiler `payment-event-bus.ts`.
// =====================================================================

const WS_BROADCAST_CHANNEL = "ws_broadcast";
const WS_INSTANCE_ID = `${process.pid}-${Math.random().toString(36).slice(2, 10)}`;

interface WireBroadcast {
  instanceId: string;
  type: WsEventType;
  data: Record<string, unknown>;
}

let wsTransport: CacheTransport | null = null;
let wsTransportSubscribed = false;

function ensureBroadcastTransport(): CacheTransport | null {
  if (wsTransportSubscribed && wsTransport) return wsTransport;
  try {
    const t = getDefaultCacheTransport();
    wsTransport = t;
    if (!wsTransportSubscribed) {
      t.subscribe(WS_BROADCAST_CHANNEL, (raw) => {
        let msg: WireBroadcast;
        try {
          msg = JSON.parse(raw) as WireBroadcast;
        } catch {
          return;
        }
        if (!msg || typeof msg !== "object" || !msg.type) return;
        if (msg.instanceId === WS_INSTANCE_ID) return; // dropp eget ekko
        // Lever ut til lokale clients på denne noden — vi har allerede
        // fyrt på opphavs-noden, så dette er bare for "remote leg".
        broadcast(msg.type, msg.data ?? {});
      });
      wsTransportSubscribed = true;
    }
    return t;
  } catch (err) {
    logger.error("Websocket", "broadcast transport subscribe failed", {
      err: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
}

/**
 * Broadcast til alle admin-klienter på tvers av Node-instanser.
 * Lever lokalt umiddelbart og fan-out via SharedCache-transporten
 * slik at andre noder også fyrer eventet til sine clients.
 */
export function broadcastCrossInstance(
  type: WsEventType,
  data: Record<string, unknown> = {},
): void {
  // Lokal fast-path
  broadcast(type, data);
  // Cross-process fan-out
  const t = ensureBroadcastTransport();
  if (!t) return;
  try {
    const wire: WireBroadcast = { instanceId: WS_INSTANCE_ID, type, data };
    t.publish(WS_BROADCAST_CHANNEL, JSON.stringify(wire));
  } catch (err) {
    logger.error("Websocket", "broadcast transport publish failed", {
      err: err instanceof Error ? err.message : String(err),
    });
  }
}

export function getConnectedClients(): number {
  return clients.size;
}

// =====================================================================
// Task #2117 — Public live-shopping WebSocket på `/ws/live?slug=<slug>`.
//
// Egen WSS (uten admin-session-validering) som lar storefront-klienter
// abonnere på cue-events for én konkret live-sending. Vi gjenbruker
// SharedCache-kanalen så cues publisert på node A når clients koblet på
// node B, men holder klient-settet adskilt fra det interne admin-WS-et
// fordi tilgangs-modellen er ulik (offentlig pr slug vs admin-cookie).
// =====================================================================

let liveWss: WebSocketServer | null = null;
const liveClientsBySlug = new Map<string, Set<WebSocket>>();
const LIVE_BROADCAST_CHANNEL = "ws_live_broadcast";

interface LiveWireMessage {
  instanceId: string;
  slug: string;
  type: WsEventType;
  data: Record<string, unknown>;
}

function ensureLiveTransport(): CacheTransport | null {
  const t = ensureBroadcastTransport();
  if (!t) return null;
  // Idempotent — `subscribe` registrerer en ny callback hver gang den
  // kalles, så vi gater på vår egen flag.
  if (!liveTransportSubscribed) {
    try {
      t.subscribe(LIVE_BROADCAST_CHANNEL, (raw) => {
        let msg: LiveWireMessage;
        try { msg = JSON.parse(raw) as LiveWireMessage; } catch { return; }
        if (!msg || typeof msg !== "object" || !msg.slug || !msg.type) return;
        if (msg.instanceId === WS_INSTANCE_ID) return;
        deliverLocalLive(msg.slug, msg.type, msg.data ?? {});
      });
      liveTransportSubscribed = true;
    } catch (err) {
      logger.error("Websocket", "live transport subscribe failed", {
        err: err instanceof Error ? err.message : String(err),
      });
    }
  }
  return t;
}

let liveTransportSubscribed = false;

function deliverLocalLive(slug: string, type: WsEventType, data: Record<string, unknown>): void {
  const bucket = liveClientsBySlug.get(slug);
  if (!bucket || bucket.size === 0) return;
  const msg = JSON.stringify({ type, data, timestamp: Date.now() });
  for (const c of bucket) {
    if (c.readyState === WebSocket.OPEN) {
      try { c.send(msg); } catch { /* drop */ }
    }
  }
}

export function setupLiveWebSocket(server: Server): WebSocketServer {
  liveWss = new WebSocketServer({ server, path: "/ws/live" });
  ensureLiveTransport();

  liveWss.on("connection", (ws: WebSocket, req: IncomingMessage) => {
    // Parse slug fra query — påkrevd. Ingen session-validering: storefront
    // er offentlig og live-shows har egne synlighets-regler i HTTP-laget.
    const url = new URL(req.url ?? "/", "http://localhost");
    const slug = (url.searchParams.get("slug") ?? "").trim().toLowerCase();
    if (!slug || slug.length > 160 || !/^[a-z0-9][a-z0-9-]{0,159}$/.test(slug)) {
      ws.close(4400, "missing_or_invalid_slug");
      return;
    }
    let bucket = liveClientsBySlug.get(slug);
    if (!bucket) {
      bucket = new Set();
      liveClientsBySlug.set(slug, bucket);
    }
    bucket.add(ws);
    ws.send(JSON.stringify({ type: "connected", data: { slug }, timestamp: Date.now() }));

    ws.on("close", () => {
      const b = liveClientsBySlug.get(slug);
      if (b) {
        b.delete(ws);
        if (b.size === 0) liveClientsBySlug.delete(slug);
      }
    });
    ws.on("error", () => { /* silent */ });
    ws.on("message", (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        if (msg.type === "ping") ws.send(JSON.stringify({ type: "pong", timestamp: Date.now() }));
      } catch {}
    });
  });

  return liveWss;
}

/**
 * Publiser et live-event (cue / status-bytte) til alle storefront-klienter
 * koblet på `slug`, inkludert clients på andre Node-instanser.
 */
export function broadcastLive(
  slug: string,
  type: WsEventType,
  data: Record<string, unknown> = {},
): void {
  const normalized = slug.trim().toLowerCase();
  if (!normalized) return;
  // Lokal levering først.
  deliverLocalLive(normalized, type, data);
  // Cross-instance fan-out.
  const t = ensureLiveTransport();
  if (!t) return;
  try {
    const wire: LiveWireMessage = { instanceId: WS_INSTANCE_ID, slug: normalized, type, data };
    t.publish(LIVE_BROADCAST_CHANNEL, JSON.stringify(wire));
  } catch (err) {
    logger.error("Websocket", "live broadcast publish failed", {
      err: err instanceof Error ? err.message : String(err),
    });
  }
}

export function getLiveSubscriberCount(slug: string): number {
  return liveClientsBySlug.get(slug.trim().toLowerCase())?.size ?? 0;
}
