import { useState, useEffect, useCallback, useRef } from "react";

export interface ProactiveAlert {
  id: string;
  eventType: string;
  title: string;
  body: string;
  priority: number;
  severity: "info" | "warning" | "error";
  entityType: string;
  entityId?: string;
  navigatePath?: string;
  payload: Record<string, any>;
  createdAt: string;
}

interface MuteStatus {
  muted: boolean;
  until: string | null;
}

export function useProactiveAlerts(enabled: boolean = true) {
  const [alerts, setAlerts] = useState<ProactiveAlert[]>([]);
  const [muteStatus, setMuteStatus] = useState<MuteStatus>({ muted: false, until: null });
  const eventSourceRef = useRef<EventSource | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const openedOnceRef = useRef(false);
  const failuresRef = useRef(0);

  const fetchAlerts = useCallback(async () => {
    if (!enabled) return;
    try {
      const resp = await fetch("/api/core/proactive-alerts", { credentials: "include" });
      if (resp.status === 401) return;
      if (resp.ok) {
        const data = await resp.json();
        setAlerts(data.alerts || []);
        if (data.muteStatus) setMuteStatus(data.muteStatus);
      }
    } catch {}
  }, [enabled]);

  const connectSSE = useCallback(() => {
    if (!enabled) return;
    if (eventSourceRef.current) {
      eventSourceRef.current.close();
    }

    const es = new EventSource("/api/notifications/stream", { withCredentials: true });
    eventSourceRef.current = es;

    es.onopen = () => {
      openedOnceRef.current = true;
      failuresRef.current = 0;
    };

    es.addEventListener("proactive-alert", (event) => {
      try {
        const data = JSON.parse(event.data);
        const alert: ProactiveAlert | undefined = data.alert ?? data;
        if (alert && alert.id) {
          setAlerts(prev => {
            const exists = prev.some(a => a.id === alert.id);
            if (exists) return prev;
            const updated = [...prev, alert].sort((a, b) => a.priority - b.priority);
            return updated.slice(0, 20);
          });
          // Task #2404 — broadkaster også på window slik at åpne admin-views
          // (f.eks. KampanjeHub) kan reagere på alerts om sin egen entitet
          // uten å åpne en ny EventSource.
          try {
            window.dispatchEvent(new CustomEvent("coreorb:proactive-alert", { detail: alert }));
          } catch {}
        }
      } catch {}
    });

    es.addEventListener("proactive-alerts-cleared", () => {
      setAlerts([]);
    });

    es.onerror = () => {
      es.close();
      eventSourceRef.current = null;
      // If we never managed to open the stream (likely 401 / unauthenticated),
      // stop retrying — the hook will reconnect when `enabled` flips back on.
      if (!openedOnceRef.current) {
        failuresRef.current += 1;
        if (failuresRef.current >= 2) return;
      }
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = setTimeout(connectSSE, 10000);
    };
  }, [enabled]);

  useEffect(() => {
    if (!enabled) {
      // Tear down any existing connection and clear state when disabled.
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
      }
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      openedOnceRef.current = false;
      failuresRef.current = 0;
      setAlerts([]);
      return;
    }

    fetchAlerts();
    connectSSE();

    return () => {
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
      }
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
      }
    };
  }, [enabled, fetchAlerts, connectSSE]);

  const dismiss = useCallback(async (alertId: string) => {
    setAlerts(prev => prev.filter(a => a.id !== alertId));
    try {
      await fetch("/api/core/proactive-alerts/dismiss", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ alertId }),
      });
    } catch {}
  }, []);

  const dismissAll = useCallback(async () => {
    setAlerts([]);
    try {
      await fetch("/api/core/proactive-alerts/dismiss", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ all: true }),
      });
    } catch {}
  }, []);

  const mute = useCallback(async (durationMinutes: number) => {
    try {
      const resp = await fetch("/api/core/proactive-alerts/mute", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ durationMinutes }),
      });
      if (resp.ok) {
        const data = await resp.json();
        setMuteStatus({ muted: true, until: data.mutedUntil });
      }
    } catch {}
  }, []);

  const unmute = useCallback(async () => {
    try {
      const resp = await fetch("/api/core/proactive-alerts/unmute", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
      });
      if (resp.ok) {
        setMuteStatus({ muted: false, until: null });
      }
    } catch {}
  }, []);

  return {
    alerts,
    alertCount: alerts.length,
    topAlert: alerts[0] || null,
    muteStatus,
    dismiss,
    dismissAll,
    mute,
    unmute,
    fetchAlerts,
  };
}
