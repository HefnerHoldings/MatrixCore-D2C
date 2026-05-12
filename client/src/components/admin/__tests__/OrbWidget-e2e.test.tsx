// @vitest-environment jsdom
// Task #2183 — Ekte OrbWidget admin-shell E2E.
//
// Vi mounter selve `OrbWidget` (ikke bare hooks) inne i et fullt sett
// med providere — QueryClient, OrbControlContext via egen render —
// og mocker bare den faktiske `OrbCanvas`-rendreren slik at vi kan
// fange ALLE refs som canvas leser i hver frame. Tunge avhengigheter
// (`useWebSocket`, `useOrbRealtime`, audio-pipeline, fetch til
// `/api/orb/*`) mockes minimalt så jsdom ikke kveles.
//
// Dette er nærmest mulig en ekte admin-skall-E2E: bus-event går inn,
// hele OrbWidget-pipelinen (telemetri + persona + visuals + alert-
// timer) kjører, og vi asserter at det canvas faktisk ville sett er
// korrekt for hver event-type i kravspeken.
import React from "react";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, act, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { orbEventBus } from "@/lib/orbEventBus";

// Fang alle props som OrbCanvas mottar — refs er stabile, så testen kan
// inspisere `.current` mellom act()-blokker etter at busen har emittert.
type CapturedCanvasProps = {
  pulseQueueRef?: React.MutableRefObject<any[]>;
  tempoBpmRef?: React.MutableRefObject<number>;
  haloIntensityRef?: React.MutableRefObject<number>;
  haloSeverityRef?: React.MutableRefObject<number>;
  personaTintRef?: React.MutableRefObject<string[]>;
  welcomeBackRef?: React.MutableRefObject<number>;
  initialsRef?: React.MutableRefObject<string>;
  isHoveringRef?: React.MutableRefObject<boolean>;
  transientHaloRef?: React.MutableRefObject<{ color: string; intensityBoost: number; until: number } | null>;
  ringInPulseRef?: React.MutableRefObject<{ color: string; until: number } | null>;
  state?: string;
};
const captured: { last: CapturedCanvasProps | null } = { last: null };

vi.mock("../OrbWidget-canvas", () => ({
  OrbCanvas: (props: CapturedCanvasProps) => {
    captured.last = props;
    return <div data-testid="orb-canvas-mock" />;
  },
}));

// useWebSocket: ingen ekte socket — bare returner no-op subscribers så
// `OrbWidget`-effekter ikke kaster.
vi.mock("@/hooks/useWebSocket", () => ({
  useWebSocket: () => ({ on: () => () => {}, send: () => {}, isConnected: false }),
}));

// useOrbRealtime: returner stubs for hele realtime-API-en som OrbWidget
// destructurer — vi tester ikke voice-flow her.
// useOrbPersona: stubb hele kroken med stable refs slik at vi ikke
// avhenger av `/api/admin/fronts`-respons i jsdom (kroken indekserer
// `frontsData.fronts[0]` og kaster om listen er tom). Vi tester ikke
// persona-logikken her — bare at OrbWidget propagerer refs til canvas.
vi.mock("@/hooks/useOrbPersona", () => ({
  useOrbPersona: () => ({
    persona: null,
    welcomeBack: false,
    initials: "",
    tintColors: [],
  }),
}));

vi.mock("../OrbWidget-realtime", () => ({
  useOrbRealtime: () => ({
    realtimeWsRef: { current: null },
    audioContextRef: { current: null },
    stopPlayback: () => {},
    connectRealtime: () => {},
    disconnectRealtime: () => {},
    toggleOrbMode: () => {},
  }),
}));

// fetch — alle `/api/orb/*`-kall returnerer tom struktur slik at
// notifications-effekten ikke spammer console med rejected promises.
const okEmpty = () =>
  Promise.resolve({
    ok: true,
    json: async () => ({ notifications: [] }),
    text: async () => "",
  } as any);

beforeEach(async () => {
  vi.stubGlobal("fetch", vi.fn(okEmpty));
  // requestAnimationFrame-shim — jsdom har en enkel én, men vi vil ikke
  // at OrbWidget-audio-loopen skal pumpe forever; gjør den til no-op.
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    return setTimeout(() => cb(performance.now()), 16) as unknown as number;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id as unknown as NodeJS.Timeout));
  // AudioContext-stub — useOrbRealtime bruker ikke vår, men OrbWidget har
  // en audio-effekt som kan trigge `new AudioContext()` defensivt.
  if (!(globalThis as any).AudioContext) {
    (globalThis as any).AudioContext = class {
      createMediaElementSource() {
        return { connect: () => {} };
      }
      createAnalyser() {
        return { fftSize: 0, frequencyBinCount: 0, connect: () => {}, getByteFrequencyData: () => {} };
      }
      get destination() {
        return {};
      }
    };
  }
  orbEventBus.reset();
  captured.last = null;
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function mountOrbWidget() {
  // Lazy-import etter at mocks er på plass.
  const { OrbWidget } = await import("../OrbWidget");
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const utils = render(
    <QueryClientProvider client={qc}>
      <OrbWidget />
    </QueryClientProvider>,
  );
  // La første render-effekter (notifications-fetch, ws-subscribe) settle.
  await act(async () => {
    await Promise.resolve();
  });
  return { utils, qc };
}

describe("OrbWidget admin-shell E2E (bus → canvas refs)", () => {
  it("monterer og sender canvas-refs ned (telemetri + visuals + persona)", async () => {
    await mountOrbWidget();
    expect(captured.last).not.toBeNull();
    // Telemetri-refs.
    expect(captured.last!.pulseQueueRef?.current).toEqual([]);
    expect(captured.last!.tempoBpmRef?.current).toBe(60);
    expect(captured.last!.haloSeverityRef?.current).toBe(0);
    // Visuals-refs.
    expect(captured.last!.transientHaloRef?.current).toBeNull();
    expect(captured.last!.ringInPulseRef?.current).toBeNull();
    // Persona-refs.
    expect(captured.last!.personaTintRef).toBeDefined();
    expect(captured.last!.welcomeBackRef).toBeDefined();
    expect(captured.last!.initialsRef).toBeDefined();
    expect(captured.last!.isHoveringRef?.current).toBe(false);
  });

  it("order.created → gull-puls i pulseQueueRef", async () => {
    await mountOrbWidget();
    await act(async () => {
      orbEventBus.emit({ type: "order.created", dedupKey: "e2e-oc" });
    });
    const q = captured.last!.pulseQueueRef!.current;
    expect(q.some((p) => p.type === "order.created" && p.color.toLowerCase() === "#d4af37")).toBe(true);
  });

  it("order.failed → burgunder-puls + 3s halo-boost + alert (1500ms)", async () => {
    await mountOrbWidget();
    await act(async () => {
      orbEventBus.emit({ type: "order.failed", dedupKey: "e2e-of" });
    });
    const q = captured.last!.pulseQueueRef!.current;
    expect(q.some((p) => p.type === "order.failed" && p.color.toLowerCase() === "#8b1e3f")).toBe(true);
    const halo = captured.last!.transientHaloRef!.current;
    expect(halo).not.toBeNull();
    expect(halo!.color.toLowerCase()).toBe("#8b1e3f");
    expect(halo!.until - Date.now()).toBeGreaterThan(2900);
    // Alert-state propagerer til canvas via `state` prop.
    expect(captured.last!.state).toBe("alert");
  });

  it("fraud.flagged sev=3 → severity-ref + halo-boost + alert (2000ms)", async () => {
    await mountOrbWidget();
    await act(async () => {
      orbEventBus.emit({ type: "fraud.flagged", severity: 3, dedupKey: "e2e-ff" });
    });
    expect(captured.last!.haloSeverityRef!.current).toBeCloseTo(1, 5);
    expect(captured.last!.haloIntensityRef!.current).toBeCloseTo(0.9, 5);
    const halo = captured.last!.transientHaloRef!.current;
    expect(halo).not.toBeNull();
    expect(halo!.intensityBoost).toBeGreaterThan(0.8);
    expect(halo!.until - Date.now()).toBeGreaterThan(1900);
    expect(captured.last!.state).toBe("alert");
  });

  it("fraud.flagged sev=1 → halo-boost UTEN alert", async () => {
    await mountOrbWidget();
    await act(async () => {
      orbEventBus.emit({ type: "fraud.flagged", severity: 1, dedupKey: "e2e-ff1" });
    });
    expect(captured.last!.transientHaloRef!.current).not.toBeNull();
    expect(captured.last!.state).not.toBe("alert");
  });

  it("notification.new → halo-puls i event-fargen + puls i kø", async () => {
    await mountOrbWidget();
    await act(async () => {
      orbEventBus.emit({ type: "notification.new", dedupKey: "e2e-nn" });
    });
    const halo = captured.last!.transientHaloRef!.current;
    expect(halo).not.toBeNull();
    expect(halo!.color.toLowerCase()).toBe("#eab308");
    expect(captured.last!.pulseQueueRef!.current.some((p) => p.type === "notification.new")).toBe(true);
  });

  it("sms.delivered → ring-in pulse i sky-farge (~800ms), ingen halo-boost", async () => {
    await mountOrbWidget();
    await act(async () => {
      orbEventBus.emit({ type: "sms.delivered", dedupKey: "e2e-sm" });
    });
    const rip = captured.last!.ringInPulseRef!.current;
    expect(rip).not.toBeNull();
    expect(rip!.color.toLowerCase()).toBe("#0ea5e9");
    expect(rip!.until - Date.now()).toBeGreaterThan(700);
    expect(captured.last!.transientHaloRef!.current).toBeNull();
  });

  it("job.started/job.completed (bus) endrer tempoBpmRef", async () => {
    await mountOrbWidget();
    expect(captured.last!.tempoBpmRef!.current).toBe(60);
    await act(async () => {
      orbEventBus.emit({ type: "job.started", source: "ws-realtime", dedupKey: "e2e-j1" });
    });
    expect(captured.last!.tempoBpmRef!.current).toBe(70);
    await act(async () => {
      orbEventBus.emit({ type: "job.started", source: "ws-realtime", dedupKey: "e2e-j2" });
    });
    expect(captured.last!.tempoBpmRef!.current).toBe(80);
    await act(async () => {
      orbEventBus.emit({ type: "job.completed", source: "ws-realtime", dedupKey: "e2e-j1c" });
      orbEventBus.emit({ type: "job.completed", source: "ws-realtime", dedupKey: "e2e-j2c" });
    });
    expect(captured.last!.tempoBpmRef!.current).toBe(60);
  });

  it("overlappende alert-events forlenger alert-vinduet (klipper ikke)", async () => {
    vi.useFakeTimers();
    try {
      await mountOrbWidget();
      // Først: kort alert (1500 ms) via order.failed.
      await act(async () => {
        orbEventBus.emit({ type: "order.failed", dedupKey: "e2e-overlap-a" });
      });
      expect(captured.last!.state).toBe("alert");

      // 500 ms senere: lang alert (2000 ms) via fraud.flagged sev=3.
      // Ny utløp ligger ved t=2500, eldre var t=1500 — den lange skal vinne.
      await act(async () => {
        vi.advanceTimersByTime(500);
        orbEventBus.emit({ type: "fraud.flagged", severity: 3, dedupKey: "e2e-overlap-b" });
      });
      expect(captured.last!.state).toBe("alert");

      // Spol fram til etter den ORIGINALE 1500 ms (t=1600). Hvis den gamle
      // timeren hadde fått klippet, ville state nå vært "idle". Den nye
      // skal holde alert-vinduet åpent.
      await act(async () => {
        vi.advanceTimersByTime(1100);
      });
      expect(captured.last!.state).toBe("alert");

      // Spol forbi den NYE 2000 ms (totalt > t=2500). Nå skal vi være idle.
      await act(async () => {
        vi.advanceTimersByTime(1000);
      });
      expect(captured.last!.state).not.toBe("alert");
    } finally {
      vi.useRealTimers();
    }
  });

  it("rydder bus-subscribere ved unmount (ingen ref-mutasjon etter unmount)", async () => {
    const { utils } = await mountOrbWidget();
    const haloRef = captured.last!.transientHaloRef!;
    utils.unmount();
    await act(async () => {
      orbEventBus.emit({ type: "order.failed", dedupKey: "e2e-after-unmount" });
    });
    // Refs er stable React-refs; etter unmount skal subscriberen ikke
    // lenger oppdatere `.current`.
    expect(haloRef.current).toBeNull();
  });
});
