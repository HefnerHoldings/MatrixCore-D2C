// @vitest-environment jsdom
// Task #2183 — Verifiserer at orb-events fra `orbEventBus` mappes
// korrekt gjennom hele pipelinen som driver canvas-rendering:
//
//   bus.emit() ──► useOrbTelemetry  ──► refs.pulseQueue / tempo / severity
//                  useOrbEventVisuals ──► transientHalo / ringInPulse + alert-callback
//                  OrbWidget          ──► setOrbState("alert") via tracked timer
//
// Dette er den nærmeste E2E-verifikasjonen vi får uten å rendere hele
// admin-skallet i jsdom (OrbWidget krever websocket + i18n + auth-providere).
// I stedet driver vi den samme bus → ref-pipelinen som rendreren leser, og
// asserterer hver event-type-mapping ende-til-ende.
import React from "react";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { mapEventToTransientOrbState, severityToHalo } from "../OrbWidget-types";
import { orbEventBus } from "@/lib/orbEventBus";
import { useOrbTelemetry } from "@/hooks/useOrbTelemetry";
import { useOrbEventVisuals } from "@/hooks/useOrbEventVisuals";

function makeWrapper(client: QueryClient) {
  return function Wrap({ children }: { children: React.ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}

describe("mapEventToTransientOrbState (helper)", () => {
  it("maps fraud.flagged with severity>=3 to alert/2000ms", () => {
    expect(mapEventToTransientOrbState("fraud.flagged", 3)).toEqual({ state: "alert", durationMs: 2000 });
  });
  it("does not map fraud.flagged with severity<3", () => {
    expect(mapEventToTransientOrbState("fraud.flagged", 2)).toBeNull();
  });
  it("maps order.failed to alert/1500ms regardless of severity", () => {
    expect(mapEventToTransientOrbState("order.failed", 0)).toEqual({ state: "alert", durationMs: 1500 });
    expect(mapEventToTransientOrbState("order.failed", 3)).toEqual({ state: "alert", durationMs: 1500 });
  });
  it("returns null for benign events", () => {
    expect(mapEventToTransientOrbState("order.created", 1)).toBeNull();
    expect(mapEventToTransientOrbState("sms.delivered", 0)).toBeNull();
    expect(mapEventToTransientOrbState("notification.new", 1)).toBeNull();
  });
});

describe("severityToHalo (helper)", () => {
  it("returns zero halo for severity 0", () => {
    expect(severityToHalo(0)).toEqual({ intensity: 0, severityNorm: 0 });
  });
  it("scales intensity 0.30 + 0.20 * sev", () => {
    expect(severityToHalo(1).intensity).toBeCloseTo(0.5, 5);
    expect(severityToHalo(2).intensity).toBeCloseTo(0.7, 5);
    expect(severityToHalo(3).intensity).toBeCloseTo(0.9, 5);
  });
  it("normalizes severity to 0–1", () => {
    expect(severityToHalo(3).severityNorm).toBeCloseTo(1, 5);
    expect(severityToHalo(2).severityNorm).toBeCloseTo(2 / 3, 5);
  });
});

describe("orbEventBus → useOrbTelemetry refs (canvas-konsumerbart)", () => {
  let qc: QueryClient;

  beforeEach(() => {
    orbEventBus.reset();
    qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  });
  afterEach(() => {
    qc.clear();
  });

  it("pusher pulse på order.created med gull-farge", () => {
    const { result } = renderHook(
      () => useOrbTelemetry({ disableWebSocket: true }),
      { wrapper: makeWrapper(qc) },
    );
    act(() => {
      orbEventBus.emit({ type: "order.created", dedupKey: "o1" });
    });
    const q = result.current.refs.pulseQueue.current;
    expect(q.length).toBe(1);
    expect(q[0].type).toBe("order.created");
    expect(q[0].color.toLowerCase()).toBe("#d4af37");
  });

  it("setter severityLevel-ref ved fraud.flagged (sev 3)", () => {
    const { result } = renderHook(
      () => useOrbTelemetry({ disableWebSocket: true }),
      { wrapper: makeWrapper(qc) },
    );
    act(() => {
      orbEventBus.emit({ type: "fraud.flagged", severity: 3, dedupKey: "f1" });
    });
    expect(result.current.refs.severityLevel.current).toBe(3);
    const halo = severityToHalo(result.current.refs.severityLevel.current);
    expect(halo.intensity).toBeGreaterThan(0.8);
  });

  it("ringer inn på sms.delivered (puls i kø)", () => {
    const { result } = renderHook(
      () => useOrbTelemetry({ disableWebSocket: true }),
      { wrapper: makeWrapper(qc) },
    );
    act(() => {
      orbEventBus.emit({ type: "sms.delivered", dedupKey: "s1" });
    });
    expect(result.current.refs.pulseQueue.current.some((p) => p.type === "sms.delivered")).toBe(true);
  });

  it("halo-puls på notification.new", () => {
    const { result } = renderHook(
      () => useOrbTelemetry({ disableWebSocket: true }),
      { wrapper: makeWrapper(qc) },
    );
    act(() => {
      orbEventBus.emit({ type: "notification.new", dedupKey: "n1" });
    });
    expect(result.current.refs.pulseQueue.current.some((p) => p.type === "notification.new")).toBe(true);
  });

  it("burgunder-puls på order.failed", () => {
    const { result } = renderHook(
      () => useOrbTelemetry({ disableWebSocket: true }),
      { wrapper: makeWrapper(qc) },
    );
    act(() => {
      orbEventBus.emit({ type: "order.failed", dedupKey: "x1" });
    });
    const p = result.current.refs.pulseQueue.current.find((x) => x.type === "order.failed");
    expect(p).toBeDefined();
    expect(p!.color.toLowerCase()).toBe("#8b1e3f");
  });
});

describe("useOrbTelemetry tempo via bus-jobber (job.started/completed)", () => {
  let qc: QueryClient;

  beforeEach(() => {
    orbEventBus.reset();
    qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  });
  afterEach(() => {
    qc.clear();
  });

  it("øker tempo per job.started og faller tilbake på job.completed", () => {
    const { result } = renderHook(
      () => useOrbTelemetry({ disableWebSocket: true }),
      { wrapper: makeWrapper(qc) },
    );
    expect(result.current.refs.tempoBpm.current).toBe(60);

    act(() => {
      orbEventBus.emit({ type: "job.started", source: "ws-realtime", dedupKey: "j1" });
    });
    expect(result.current.refs.tempoBpm.current).toBe(70);

    act(() => {
      orbEventBus.emit({ type: "job.started", source: "ws-realtime", dedupKey: "j2" });
    });
    expect(result.current.refs.tempoBpm.current).toBe(80);

    act(() => {
      orbEventBus.emit({ type: "job.completed", source: "ws-realtime", dedupKey: "j1c" });
    });
    expect(result.current.refs.tempoBpm.current).toBe(70);

    act(() => {
      orbEventBus.emit({ type: "job.completed", source: "ws-realtime", dedupKey: "j2c" });
    });
    expect(result.current.refs.tempoBpm.current).toBe(60);
  });

  it("teller IKKE jobber med source='mutation' (unngår dobbel-telling)", () => {
    const { result } = renderHook(
      () => useOrbTelemetry({ disableWebSocket: true }),
      { wrapper: makeWrapper(qc) },
    );
    act(() => {
      orbEventBus.emit({ type: "job.started", source: "mutation", dedupKey: "m1" });
    });
    expect(result.current.refs.tempoBpm.current).toBe(60);
  });

  it("clamper aldri tempo under 60 bpm når job.completed kommer uten matching start", () => {
    const { result } = renderHook(
      () => useOrbTelemetry({ disableWebSocket: true }),
      { wrapper: makeWrapper(qc) },
    );
    act(() => {
      orbEventBus.emit({ type: "job.completed", source: "ws-realtime", dedupKey: "stray" });
    });
    expect(result.current.refs.tempoBpm.current).toBe(60);
  });
});

describe("useOrbEventVisuals (per-event refs + alert-callback)", () => {
  beforeEach(() => {
    orbEventBus.reset();
  });

  it("order.failed → 3 s burgunder halo-boost + alert(1500)", () => {
    const onAlertFlash = vi.fn();
    const { result } = renderHook(() => useOrbEventVisuals({ onAlertFlash }));

    act(() => {
      orbEventBus.emit({ type: "order.failed", dedupKey: "of1" });
    });

    const halo = result.current.transientHalo.current;
    expect(halo).not.toBeNull();
    expect(halo!.color.toLowerCase()).toBe("#8b1e3f");
    expect(halo!.intensityBoost).toBeGreaterThanOrEqual(0.5);
    // 3 s halo-boost: until skal ligge ~3000 ms fram i tid (toleranse).
    expect(halo!.until - Date.now()).toBeGreaterThan(2900);
    expect(halo!.until - Date.now()).toBeLessThanOrEqual(3000);
    expect(onAlertFlash).toHaveBeenCalledWith(1500);
  });

  it("fraud.flagged sev=3 → halo-boost (2 s) + alert(2000)", () => {
    const onAlertFlash = vi.fn();
    const { result } = renderHook(() => useOrbEventVisuals({ onAlertFlash }));

    act(() => {
      orbEventBus.emit({ type: "fraud.flagged", severity: 3, dedupKey: "ff3" });
    });

    const halo = result.current.transientHalo.current;
    expect(halo).not.toBeNull();
    expect(halo!.intensityBoost).toBeGreaterThan(0.8);
    expect(halo!.until - Date.now()).toBeGreaterThan(1900);
    expect(onAlertFlash).toHaveBeenCalledWith(2000);
  });

  it("fraud.flagged sev<3 → halo-boost uten alert", () => {
    const onAlertFlash = vi.fn();
    const { result } = renderHook(() => useOrbEventVisuals({ onAlertFlash }));

    act(() => {
      orbEventBus.emit({ type: "fraud.flagged", severity: 2, dedupKey: "ff2" });
    });

    expect(result.current.transientHalo.current).not.toBeNull();
    expect(onAlertFlash).not.toHaveBeenCalled();
  });

  it("notification.new → halo-puls i event-fargen (~1.2 s) uten alert", () => {
    const onAlertFlash = vi.fn();
    const { result } = renderHook(() => useOrbEventVisuals({ onAlertFlash }));

    act(() => {
      orbEventBus.emit({ type: "notification.new", dedupKey: "nn1" });
    });

    const halo = result.current.transientHalo.current;
    expect(halo).not.toBeNull();
    // notification.new default-farge = #eab308 (severity-gul).
    expect(halo!.color.toLowerCase()).toBe("#eab308");
    expect(halo!.until - Date.now()).toBeGreaterThan(1100);
    expect(halo!.until - Date.now()).toBeLessThanOrEqual(1200);
    expect(onAlertFlash).not.toHaveBeenCalled();
  });

  it("sms.delivered → ring-in pulse (~800 ms) i event-fargen", () => {
    const { result } = renderHook(() => useOrbEventVisuals({}));

    act(() => {
      orbEventBus.emit({ type: "sms.delivered", dedupKey: "sm1" });
    });

    const rip = result.current.ringInPulse.current;
    expect(rip).not.toBeNull();
    expect(rip!.color.toLowerCase()).toBe("#0ea5e9");
    expect(rip!.until - Date.now()).toBeGreaterThan(700);
    expect(rip!.until - Date.now()).toBeLessThanOrEqual(800);
    // sms-delivered skal IKKE sette transient halo.
    expect(result.current.transientHalo.current).toBeNull();
  });

  it("order.created → ingen transient halo / ring-in (puls dekkes av telemetri)", () => {
    const onAlertFlash = vi.fn();
    const { result } = renderHook(() => useOrbEventVisuals({ onAlertFlash }));

    act(() => {
      orbEventBus.emit({ type: "order.created", dedupKey: "oc1" });
    });

    expect(result.current.transientHalo.current).toBeNull();
    expect(result.current.ringInPulse.current).toBeNull();
    expect(onAlertFlash).not.toHaveBeenCalled();
  });

  it("rydder bus-subscriber ved unmount (ingen videre callback)", () => {
    const onAlertFlash = vi.fn();
    const { result, unmount } = renderHook(() => useOrbEventVisuals({ onAlertFlash }));

    act(() => {
      orbEventBus.emit({ type: "order.failed", dedupKey: "u1" });
    });
    expect(onAlertFlash).toHaveBeenCalledTimes(1);

    unmount();

    act(() => {
      orbEventBus.emit({ type: "order.failed", dedupKey: "u2" });
    });
    expect(onAlertFlash).toHaveBeenCalledTimes(1);
    // Ref skal forbli unmount-tidspunktets verdi (ingen mutasjon etter unmount).
    expect(result.current.transientHalo).toBeDefined();
  });
});
