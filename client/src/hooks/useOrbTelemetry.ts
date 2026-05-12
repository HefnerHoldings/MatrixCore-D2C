// Task #2181 — Orb telemetri-hook.
//
// Lytter på `orbEventBus`, React Query mutation-cache og WebSocket-strømmer
// (/ws + /ws/orb-realtime), oversetter til orb-events og aggregerer:
//   - `pulseQueue` — FIFO av pulser (siste 60 s) for canvas-rendering
//   - `tempoBpm`   — base 60 bpm + 10 bpm pr. aktiv bakgrunnsjobb (clampet)
//   - `severityLevel` — maks severity (0–3) i siste 60 s
//
// Hooken returnerer både state (for React-render) og refs (for canvas-loops
// som må lese siste verdi uten å trigge re-render).

import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  orbEventBus,
  type OrbEvent,
  type OrbEventType,
  type OrbSeverity,
} from "@/lib/orbEventBus";

const PULSE_QUEUE_TTL_MS = 60_000;
const PULSE_QUEUE_MAX = 64;
const TEMPO_BASE = 60;
const TEMPO_PER_JOB = 10;
const TEMPO_MAX = 180;

export interface OrbPulse extends OrbEvent {
  id: string;
}

export interface OrbTelemetry {
  pulseQueue: OrbPulse[];
  tempoBpm: number;
  severityLevel: OrbSeverity;
  activeJobs: number;
  refs: {
    pulseQueue: { current: OrbPulse[] };
    tempoBpm: { current: number };
    severityLevel: { current: OrbSeverity };
    activeJobs: { current: number };
  };
}

// Mapping fra eksisterende WS-event-typer til orb-bus-typer.
const WS_TO_BUS: Partial<Record<string, OrbEventType>> = {
  "order:new": "order.created",
  "fraud:alert": "fraud.flagged",
  "notification:critical": "notification.new",
};

interface UseOrbTelemetryOptions {
  /** Slå av WS-broen (typisk i tester). */
  disableWebSocket?: boolean;
}

let pulseSeq = 0;

export function useOrbTelemetry(options: UseOrbTelemetryOptions = {}): OrbTelemetry {
  const queryClient = useQueryClient();
  const [pulseQueue, setPulseQueue] = useState<OrbPulse[]>([]);
  const [tempoBpm, setTempoBpm] = useState<number>(TEMPO_BASE);
  const [severityLevel, setSeverityLevel] = useState<OrbSeverity>(0);
  const [activeJobs, setActiveJobs] = useState<number>(0);

  const pulseQueueRef = useRef<OrbPulse[]>([]);
  const tempoRef = useRef<number>(TEMPO_BASE);
  const severityRef = useRef<OrbSeverity>(0);
  const activeJobsRef = useRef<number>(0);

  const recomputeAggregates = useCallback(() => {
    const now = Date.now();
    const fresh = pulseQueueRef.current.filter(
      (p) => now - p.ts <= PULSE_QUEUE_TTL_MS,
    );
    if (fresh.length !== pulseQueueRef.current.length) {
      pulseQueueRef.current = fresh;
      setPulseQueue(fresh);
    }
    let sev: OrbSeverity = 0;
    for (const p of fresh) {
      if (p.severity > sev) sev = p.severity;
    }
    if (sev !== severityRef.current) {
      severityRef.current = sev;
      setSeverityLevel(sev);
    }
  }, []);

  // Bus-driven aktive jobber (job.started/job.completed). Disse kombineres
  // med React Query-pending-mutations for tempo-beregning. Vi holder dem
  // adskilt så fixture-events i tester driver tempo direkte uten å måtte
  // gå via mutation-cachen.
  const busActiveJobsRef = useRef<number>(0);

  // Felles tempo-beregning. Kalles fra både bus-jobb-handler og mutation-
  // tikker. `floorToZero` sikrer at vi aldri går negativt på dekrement.
  const recomputeTempo = useCallback((mutationCount: number) => {
    const total = Math.max(0, mutationCount) + Math.max(0, busActiveJobsRef.current);
    if (total !== activeJobsRef.current) {
      activeJobsRef.current = total;
      setActiveJobs(total);
    }
    const tempo = Math.min(TEMPO_MAX, TEMPO_BASE + total * TEMPO_PER_JOB);
    if (tempo !== tempoRef.current) {
      tempoRef.current = tempo;
      setTempoBpm(tempo);
    }
  }, []);

  // Refs for siste mutation-pending-tall så bus-handler kan re-beregne tempo
  // uten å glemme mutations-bidraget.
  const mutationActiveRef = useRef<number>(0);

  // 1) Bus-subscriber — alle events havner her.
  useEffect(() => {
    const off = orbEventBus.subscribe((event: OrbEvent) => {
      const pulse: OrbPulse = { ...event, id: `p${++pulseSeq}` };
      const next = [...pulseQueueRef.current, pulse];
      // FIFO-buffer.
      while (next.length > PULSE_QUEUE_MAX) next.shift();
      const cutoff = Date.now() - PULSE_QUEUE_TTL_MS;
      const filtered = next.filter((p) => p.ts >= cutoff);
      pulseQueueRef.current = filtered;
      setPulseQueue(filtered);

      if (pulse.severity > severityRef.current) {
        severityRef.current = pulse.severity;
        setSeverityLevel(pulse.severity);
      }

      // Task #2183 — Bus-drevne jobber påvirker tempo direkte. Vi teller
      // kun events som ikke kommer fra mutation-cachen (source ≠ "mutation"),
      // ellers ville vi dobbelt-telle React Query-mutationer.
      if (event.source !== "mutation") {
        if (event.type === "job.started") {
          busActiveJobsRef.current = busActiveJobsRef.current + 1;
          recomputeTempo(mutationActiveRef.current);
        } else if (event.type === "job.completed") {
          busActiveJobsRef.current = Math.max(0, busActiveJobsRef.current - 1);
          recomputeTempo(mutationActiveRef.current);
        }
      }
    });
    return off;
  }, [recomputeTempo]);

  // 2) Periodisk re-aggregering så TTL og severity henger med selv uten nye events.
  useEffect(() => {
    const id = setInterval(recomputeAggregates, 1000);
    return () => clearInterval(id);
  }, [recomputeAggregates]);

  // 3) React Query mutation-cache — count aktive mutations + emit job.started/completed.
  useEffect(() => {
    const cache = queryClient.getMutationCache();
    const seenStart = new Set<number>();
    const seenEnd = new Set<number>();

    const tickJobs = () => {
      const all = cache.getAll();
      let pending = 0;
      for (const m of all) {
        if (m.state.status === "pending") pending++;
      }
      mutationActiveRef.current = pending;
      // Task #2183 — kombiner mutation-pending + bus-aktive jobber.
      recomputeTempo(pending);
    };

    const off = cache.subscribe((evt) => {
      const m = (evt as { mutation?: unknown }).mutation as
        | { mutationId: number; state: { status: string }; options: { mutationKey?: unknown[] } }
        | undefined;
      if (!m) { tickJobs(); return; }

      const key = Array.isArray(m.options.mutationKey)
        ? m.options.mutationKey.map(String).join(":")
        : "";

      if (m.state.status === "pending" && !seenStart.has(m.mutationId)) {
        seenStart.add(m.mutationId);
        const busType = classifyMutationKey(key, "start");
        orbEventBus.emit({
          type: busType,
          source: "mutation",
          payload: { mutationKey: key || null, mutationId: m.mutationId },
          dedupKey: `mut:${m.mutationId}:start`,
        });
      } else if (
        (m.state.status === "success" || m.state.status === "error") &&
        !seenEnd.has(m.mutationId)
      ) {
        seenEnd.add(m.mutationId);
        const busType = classifyMutationKey(key, m.state.status === "error" ? "error" : "complete");
        orbEventBus.emit({
          type: busType,
          source: "mutation",
          payload: { mutationKey: key || null, mutationId: m.mutationId, status: m.state.status },
          dedupKey: `mut:${m.mutationId}:end`,
        });
      }
      tickJobs();
    });

    tickJobs();
    return off;
  }, [queryClient]);

  // 4) WS-bro — lytt på /ws og /ws/orb-realtime, oversett til bus-events.
  useEffect(() => {
    if (options.disableWebSocket) return;
    if (typeof window === "undefined" || typeof WebSocket === "undefined") return;

    const sockets: WebSocket[] = [];
    let cancelled = false;

    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const host = window.location.host;

    const open = (path: string, onMessage: (data: unknown) => void) => {
      try {
        const ws = new WebSocket(`${protocol}//${host}${path}`);
        ws.onmessage = (evt) => {
          try { onMessage(JSON.parse(evt.data)); } catch {}
        };
        ws.onerror = () => {};
        sockets.push(ws);
      } catch {}
    };

    open("/ws", (msg) => {
      if (cancelled || !msg || typeof msg !== "object") return;
      const m = msg as { type?: string; data?: Record<string, unknown> };
      if (!m.type) return;
      const busType = WS_TO_BUS[m.type];
      if (busType) {
        orbEventBus.emit({
          type: busType,
          source: "ws",
          payload: m.data,
          dedupKey: `ws:${m.type}:${JSON.stringify(m.data ?? {})}`.slice(0, 200),
        });
      }
    });

    open("/ws/orb-realtime", (msg) => {
      if (cancelled || !msg || typeof msg !== "object") return;
      const m = msg as { type?: string; payload?: Record<string, unknown> };
      // Realtime-strømmen rapporterer egne events — vi tolker bare deploy/job-hint.
      if (m.type === "deploy.rolling" || m.type === "job.started" || m.type === "job.completed") {
        orbEventBus.emit({
          type: m.type as OrbEventType,
          source: "ws-realtime",
          payload: m.payload,
        });
      }
    });

    return () => {
      cancelled = true;
      for (const s of sockets) {
        try { s.close(); } catch {}
      }
    };
  }, [options.disableWebSocket]);

  return useMemo<OrbTelemetry>(() => ({
    pulseQueue,
    tempoBpm,
    severityLevel,
    activeJobs,
    refs: {
      pulseQueue: pulseQueueRef,
      tempoBpm: tempoRef,
      severityLevel: severityRef,
      activeJobs: activeJobsRef,
    },
  }), [pulseQueue, tempoBpm, severityLevel, activeJobs]);
}

function classifyMutationKey(
  key: string,
  phase: "start" | "complete" | "error",
): OrbEventType {
  const k = key.toLowerCase();
  if (phase === "error") {
    if (k.includes("order") || k.includes("ordre")) return "order.failed";
    return "job.completed";
  }
  if (phase === "start") {
    if (k.includes("deploy")) return "deploy.rolling";
    return "job.started";
  }
  // complete
  if (k.includes("order") || k.includes("ordre")) return "order.created";
  if (k.includes("fraud")) return "fraud.flagged";
  if (k.includes("sms")) return "sms.delivered";
  if (k.includes("cart")) return "cart.abandoned";
  return "job.completed";
}
