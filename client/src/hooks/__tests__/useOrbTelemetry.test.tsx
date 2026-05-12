// Task #2181 — Tester for useOrbTelemetry-hooken.

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider, useMutation } from "@tanstack/react-query";
import React from "react";
import { useOrbTelemetry } from "../useOrbTelemetry";
import { orbEventBus } from "@/lib/orbEventBus";

function wrapper({ client }: { client: QueryClient }) {
  return function Wrap({ children }: { children: React.ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}

describe("useOrbTelemetry", () => {
  let qc: QueryClient;

  beforeEach(() => {
    orbEventBus.reset();
    qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  });

  afterEach(() => {
    qc.clear();
  });

  it("aggregerer pulser fra bussen og oppdaterer severity", () => {
    const { result } = renderHook(
      () => useOrbTelemetry({ disableWebSocket: true }),
      { wrapper: wrapper({ client: qc }) },
    );

    expect(result.current.pulseQueue).toHaveLength(0);
    expect(result.current.severityLevel).toBe(0);

    act(() => {
      orbEventBus.emit({ type: "order.created", dedupKey: "a" });
    });
    expect(result.current.pulseQueue).toHaveLength(1);
    expect(result.current.severityLevel).toBe(1);

    act(() => {
      orbEventBus.emit({ type: "fraud.flagged", dedupKey: "b" });
    });
    expect(result.current.pulseQueue).toHaveLength(2);
    expect(result.current.severityLevel).toBe(3);
  });

  it("teller aktive mutations som tempo-økning", async () => {
    const { result } = renderHook(
      () => {
        const t = useOrbTelemetry({ disableWebSocket: true });
        const m = useMutation({
          mutationKey: ["order", "create"],
          mutationFn: async () =>
            await new Promise((r) => setTimeout(() => r("ok"), 30)),
        });
        return { t, m };
      },
      { wrapper: wrapper({ client: qc }) },
    );

    expect(result.current.t.tempoBpm).toBe(60);
    expect(result.current.t.activeJobs).toBe(0);

    await act(async () => {
      result.current.m.mutate();
      // Vent én tick så cache-subscribe får kjørt.
      await new Promise((r) => setTimeout(r, 0));
    });

    expect(result.current.t.activeJobs).toBe(1);
    expect(result.current.t.tempoBpm).toBe(70);

    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });

    expect(result.current.t.activeJobs).toBe(0);
    expect(result.current.t.tempoBpm).toBe(60);
    // En "order"-mutation som lykkes mappes til order.created.
    expect(
      result.current.t.pulseQueue.some((p) => p.type === "order.created"),
    ).toBe(true);
    // Og en job.started ble emittet ved start.
    expect(
      result.current.t.pulseQueue.some((p) => p.type === "job.started"),
    ).toBe(true);
  });

  it("burst av events respekterer rate-limit i bussen", () => {
    const { result } = renderHook(
      () => useOrbTelemetry({ disableWebSocket: true }),
      { wrapper: wrapper({ client: qc }) },
    );

    act(() => {
      for (let i = 0; i < 20; i++) {
        orbEventBus.emit({ type: "sms.delivered", dedupKey: `s${i}` });
      }
    });

    // Maks 6 pulser kommer gjennom samme sekund.
    expect(result.current.pulseQueue.length).toBeLessThanOrEqual(6);
  });
});
