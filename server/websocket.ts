import { WebSocketServer, WebSocket } from "ws";
import type { Server } from "http";
import type { IncomingMessage } from "http";
import cookie from "cookie";
import signature from "cookie-signature";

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
  | "quality_alert:ack";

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

export function getConnectedClients(): number {
  return clients.size;
}
