import { useEffect, useRef, useState, useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";

export type WsEventType =
  | "order:new"
  | "order:status_changed"
  | "visitor:new"
  | "fraud:alert"
  | "system:event"
  | "content:published"
  | "notification:critical"
  | "quality_alert:ack"
  // Task #1862 — Carrier-tracking-poller (auto/manual) har skrevet
  // nye events for en ordres shipment. data inkluderer orderId +
  // shipmentId så vi kan målrette invaliderings-kallene.
  | "order:tracking_updated"
  // Task #1893 — Innboks: real-time push for sak-events.
  | "support:new_thread"
  | "support:new_message"
  | "support:assigned"
  | "support:priority_changed"
  | "support:thread_closed"
  | "support:sla_breach"
  | "support:presence"
  // Task #2386 — Kunde-Hub real-time push for notater og inline
  // aktivitets-kommentarer. data: { customerId, ... }.
  | "customer:note_changed"
  | "customer:activity_changed"
  | "connected"
  | "pong";

export interface WsEvent {
  type: WsEventType;
  data: Record<string, unknown>;
  timestamp: number;
}

type EventHandler = (event: WsEvent) => void;

const EVENT_QUERY_MAP: Record<string, string[]> = {
  "order:new": [
    "dashboard-orders",
    "dashboard-overview",
    "dashboard-comparison",
    "/api/admin/action-items",
    "dashboard-funnel",
  ],
  "order:status_changed": [
    "dashboard-orders",
    "dashboard-overview",
    "dashboard-comparison",
    "/api/admin/action-items",
  ],
  "visitor:new": [
    "dashboard-overview",
    "dashboard-comparison",
    "daily-trends",
    "source-attribution",
  ],
  "fraud:alert": [
    "/api/admin/action-items",
    "dashboard-orders",
  ],
  "system:event": [
    "system-events",
    "system-health",
  ],
  "content:published": [
    "system-events",
    "system-health",
  ],
  "notification:critical": [
    "admin-notif-unread",
    "admin-notifications",
  ],
  // Task #983 — Når en admin kvitterer ut et kvalitets-varsel,
  // re-fetcher andre påloggede admins sin QualityAlertsWidget umiddelbart
  // (i stedet for å vente på neste 60s polling) slik at hele teamet ser
  // "kvittert ut av X kl Y" i sanntid.
  "quality_alert:ack": [
    "article-hub-quality-alerts",
  ],
  // Task #1893 — Innboks-events. Alle invaliderer både tråd-listen og
  // SLA-status-kortet så åpne admins ser endringer i sanntid uten poll.
  "support:new_thread": [
    "/api/admin/support/threads",
    "/api/admin/inbox/sla-status",
  ],
  "support:new_message": [
    "/api/admin/support/threads",
    "/api/admin/inbox/sla-status",
  ],
  "support:assigned": [
    "/api/admin/support/threads",
  ],
  "support:priority_changed": [
    "/api/admin/support/threads",
  ],
  "support:thread_closed": [
    "/api/admin/support/threads",
    "/api/admin/inbox/sla-status",
  ],
  "support:sla_breach": [
    "/api/admin/support/threads",
    "/api/admin/inbox/sla-status",
    "admin-notif-unread",
    "admin-notifications",
  ],
  "support:presence": [],
};

export function useWebSocket() {
  const wsRef = useRef<WebSocket | null>(null);
  const queryClient = useQueryClient();
  const [isConnected, setIsConnected] = useState(false);
  const [lastEvent, setLastEvent] = useState<WsEvent | null>(null);
  const reconnectTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handlersRef = useRef<Map<string, Set<EventHandler>>>(new Map());
  const reconnectAttempts = useRef(0);
  const maxReconnectAttempts = 10;
  const mountedRef = useRef(true);
  const pingInterval = useRef<ReturnType<typeof setInterval> | null>(null);

  const connect = useCallback(() => {
    if (!mountedRef.current) return;
    if (wsRef.current?.readyState === WebSocket.OPEN) return;

    try {
      const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      const url = `${protocol}//${window.location.host}/ws`;
      const ws = new WebSocket(url);

      ws.onopen = () => {
        if (!mountedRef.current) { ws.close(); return; }
        setIsConnected(true);
        reconnectAttempts.current = 0;

        pingInterval.current = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: "ping" }));
          }
        }, 30000);
      };

      ws.onmessage = (evt) => {
        try {
          const event: WsEvent = JSON.parse(evt.data);
          if (event.type === "pong" || event.type === "connected") return;

          setLastEvent(event);

          const queryKeys = EVENT_QUERY_MAP[event.type];
          if (queryKeys) {
            for (const key of queryKeys) {
              queryClient.invalidateQueries({ queryKey: [key] });
            }
          }

          // Task #1862 — Dynamisk invalidering pr. orderId for
          // tracking-events. Drawer-en lytter på
          // ["/api/admin/orders", orderId, "detail"] og shipment-
          // queryen på `/api/admin/orders/${orderId}/shipment`. Vi
          // invaliderer også Ordre-listen så status-badge oppdateres.
          if (event.type === "order:tracking_updated") {
            const orderId = typeof event.data?.orderId === "string"
              ? event.data.orderId : null;
            if (orderId) {
              queryClient.invalidateQueries({
                queryKey: ["/api/admin/orders", orderId, "detail"],
              });
            }
            // Bredere invalidering for at Ordre-listen (useOrdersList:
            // queryKey = [`/api/admin/orders?...`]), shipment-queries
            // (`/api/admin/orders/${orderId}/shipment`) og status-
            // baserte KPI-er (`/api/orders/stats?...`) re-fetcher
            // umiddelbart — ikke bare drawer-en. Vi bruker predicate
            // siden listene har URL-strenger med variable query-params
            // som nøkkel og vi ikke vet eksakt hvilke som er montert.
            queryClient.invalidateQueries({
              predicate: (q) => {
                const k = q.queryKey[0];
                if (typeof k !== "string") return false;
                return (
                  k.startsWith("/api/admin/orders") ||
                  k.startsWith("/api/orders/stats") ||
                  k === "dashboard-orders" ||
                  k === "dashboard-overview"
                );
              },
            });
          }

          // Task #2386 — Kunde-Hub: invalider notater / aktivitets-kommentarer
          // for den spesifikke kunden eventet gjelder. customerId ligger
          // i data; uten den kan vi ikke målrette så vi dropper.
          if (event.type === "customer:note_changed" || event.type === "customer:activity_changed") {
            const customerId = typeof event.data?.customerId === "string"
              ? event.data.customerId : null;
            if (customerId) {
              const path = event.type === "customer:note_changed"
                ? `/api/admin/customers/${customerId}/notes`
                : `/api/admin/customers/${customerId}/activity-comments`;
              queryClient.invalidateQueries({ queryKey: [path] });
            }
          }

          // Task #1893 — Innboks: predicate-invalidering for tråd-listen
          // siden queryKey inkluderer URL med querystring (?status=...)
          // som ikke matcher en hardkodet prefix-key.
          if (event.type.startsWith("support:") && event.type !== "support:presence") {
            queryClient.invalidateQueries({
              predicate: (q) => {
                const k = q.queryKey[0];
                if (typeof k !== "string") return false;
                return (
                  k.startsWith("/api/admin/support/threads") ||
                  k === "/api/admin/inbox/sla-status"
                );
              },
            });
          }

          const handlers = handlersRef.current.get(event.type);
          if (handlers) {
            for (const handler of handlers) {
              handler(event);
            }
          }

          const allHandlers = handlersRef.current.get("*");
          if (allHandlers) {
            for (const handler of allHandlers) {
              handler(event);
            }
          }
        } catch {}
      };

      ws.onclose = () => {
        setIsConnected(false);
        if (pingInterval.current) clearInterval(pingInterval.current);
        wsRef.current = null;

        if (mountedRef.current && reconnectAttempts.current < maxReconnectAttempts) {
          const delay = Math.min(1000 * Math.pow(2, reconnectAttempts.current), 30000);
          reconnectAttempts.current++;
          reconnectTimeout.current = setTimeout(connect, delay);
        }
      };

      ws.onerror = () => {};

      wsRef.current = ws;
    } catch {}
  }, [queryClient]);

  const on = useCallback((eventType: string, handler: EventHandler) => {
    if (!handlersRef.current.has(eventType)) {
      handlersRef.current.set(eventType, new Set());
    }
    handlersRef.current.get(eventType)!.add(handler);

    return () => {
      handlersRef.current.get(eventType)?.delete(handler);
    };
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    connect();

    return () => {
      mountedRef.current = false;
      if (reconnectTimeout.current) clearTimeout(reconnectTimeout.current);
      if (pingInterval.current) clearInterval(pingInterval.current);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [connect]);

  return { isConnected, lastEvent, on };
}
