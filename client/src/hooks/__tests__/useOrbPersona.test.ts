// Task #2182 — Tester for OrbPersona-helpere og hook-livssyklus.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement, type ReactNode } from "react";

import {
  computeIdleTintHexes,
  frontHexToIdlePalette,
  shouldShowWelcomeBack,
  lerpPalette,
  useOrbPersona,
  WELCOME_BACK_INACTIVITY_MS,
  WELCOME_BACK_DURATION_MS,
} from "@/hooks/useOrbPersona";
import { hexToHsl } from "@/components/admin/OrbWidget-types";

const BASE = ["#D4AF37", "#c8930a", "#f0d060", "#e8c030"];

describe("computeIdleTintHexes — tid-på-dag", () => {
  it("returnerer uendret palett midt på dagen (kl 14)", () => {
    expect(computeIdleTintHexes(BASE, 14)).toEqual(BASE);
  });

  it("morgen (kl 7) skifter hue varmere og hever lightness", () => {
    const out = computeIdleTintHexes(BASE, 7);
    expect(out).not.toEqual(BASE);
    const [hBase, , lBase] = hexToHsl(BASE[0]);
    const [hOut, , lOut] = hexToHsl(out[0]);
    expect(Math.abs(hOut - hBase - 8 / 360)).toBeLessThan(0.005);
    expect(lOut).toBeGreaterThan(lBase);
  });

  it("kveld (kl 19) skifter hue kjøligere", () => {
    const out = computeIdleTintHexes(BASE, 19);
    const [hBase] = hexToHsl(BASE[0]);
    const [hOut] = hexToHsl(out[0]);
    expect(hOut).toBeLessThan(hBase);
  });

  it("natt (kl 23) demper lightness og saturation", () => {
    const out = computeIdleTintHexes(BASE, 23);
    const [, sBase, lBase] = hexToHsl(BASE[0]);
    const [, sOut, lOut] = hexToHsl(out[0]);
    expect(lOut).toBeLessThan(lBase);
    expect(sOut).toBeLessThanOrEqual(sBase);
  });

  it("tidlig natt (kl 3) er også dempet", () => {
    const out = computeIdleTintHexes(BASE, 3);
    const [, , lBase] = hexToHsl(BASE[0]);
    const [, , lOut] = hexToHsl(out[0]);
    expect(lOut).toBeLessThan(lBase);
  });
});

describe("frontHexToIdlePalette", () => {
  it("returnerer 4 varianter (base + mørk + 2 lyse)", () => {
    const p = frontHexToIdlePalette("#3B82F6");
    expect(p).toHaveLength(4);
    expect(p[0].toLowerCase()).toBe("#3b82f6");
    const [, , l1] = hexToHsl(p[1]);
    const [, , l0] = hexToHsl(p[0]);
    const [, , l2] = hexToHsl(p[2]);
    expect(l1).toBeLessThan(l0);
    expect(l2).toBeGreaterThan(l0);
  });
});

describe("lerpPalette", () => {
  it("t=0 returnerer (omtrent) from-palett", () => {
    const out = lerpPalette(["#000000"], ["#ffffff"], 0);
    const [, , l] = hexToHsl(out[0]);
    expect(l).toBeLessThan(0.05);
  });
  it("t=1 returnerer (omtrent) to-palett", () => {
    const out = lerpPalette(["#000000"], ["#ffffff"], 1);
    const [, , l] = hexToHsl(out[0]);
    expect(l).toBeGreaterThan(0.95);
  });
  it("t=0.5 ligger mellom from og to", () => {
    const out = lerpPalette(["#000000"], ["#ffffff"], 0.5);
    const [, , l] = hexToHsl(out[0]);
    expect(l).toBeGreaterThan(0.3);
    expect(l).toBeLessThan(0.7);
  });
});

describe("shouldShowWelcomeBack — inaktivitets-terskel", () => {
  it("trigger ikke ved kort fravær (5 min)", () => {
    const now = 1_700_000_000_000;
    expect(shouldShowWelcomeBack(now, now - 5 * 60 * 1000)).toBe(false);
  });
  it("trigger nøyaktig på terskelen (30 min)", () => {
    const now = 1_700_000_000_000;
    expect(shouldShowWelcomeBack(now, now - WELCOME_BACK_INACTIVITY_MS)).toBe(true);
  });
  it("trigger ved langvarig fravær (45 min)", () => {
    const now = 1_700_000_000_000;
    expect(shouldShowWelcomeBack(now, now - 45 * 60 * 1000)).toBe(true);
  });
  it("respekterer custom terskel", () => {
    const now = 1_700_000_000_000;
    expect(shouldShowWelcomeBack(now, now - 10 * 60 * 1000, 5 * 60 * 1000)).toBe(true);
    expect(shouldShowWelcomeBack(now, now - 4 * 60 * 1000, 5 * 60 * 1000)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Hook-livssyklus: vi mocker useAdminMe + global fetch for /api/admin/me/fronts
// og verifiserer (a) visibility-trigger etter > 30 min inaktivitet, og (b) at
// frontTint reagerer på endring av aktiv front uten remount.
// ---------------------------------------------------------------------------

let mockMe: any = {
  id: "u1",
  name: "Anna Nordmann",
  email: "anna@example.com",
  initials: "AN",
  role: "admin",
  roleLabel: "Admin",
  frontId: "front-a",
  lastActiveAt: null,
};

vi.mock("@/hooks/useAdminMe", () => ({
  useAdminMe: () => ({
    user: mockMe,
    isLoading: false,
    isError: false,
    isUnauthorized: false,
    refetch: () => Promise.resolve({ data: mockMe }),
  }),
}));

function makeWrapper() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0, staleTime: 0 } },
  });
  const Wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client: qc }, children);
  return { qc, Wrapper };
}

const FRONTS_PAYLOAD_A = {
  activeFrontId: "front-a",
  fronts: [
    { id: "front-a", primaryColor: "#3B82F6" },
    { id: "front-b", primaryColor: "#EC4899" },
  ],
};

const FRONTS_PAYLOAD_B = {
  activeFrontId: "front-b",
  fronts: [
    { id: "front-a", primaryColor: "#3B82F6" },
    { id: "front-b", primaryColor: "#EC4899" },
  ],
};

describe("useOrbPersona — hook-livssyklus", () => {
  const realFetch = global.fetch;

  beforeEach(() => {
    mockMe = {
      id: "u1",
      name: "Anna",
      email: "anna@example.com",
      initials: "AN",
      role: "admin",
      roleLabel: "Admin",
      frontId: "front-a",
      lastActiveAt: null,
    };
  });

  afterEach(() => {
    global.fetch = realFetch;
    vi.useRealTimers();
  });

  it("velkommen-tilbake trigger etter > 30 min inaktivitet ved retur til fanen", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    global.fetch = vi.fn(async () =>
      new Response(JSON.stringify(FRONTS_PAYLOAD_A), { status: 200 }),
    ) as any;
    const { Wrapper } = makeWrapper();

    // Sett siste aktive 31 min tilbake i tid via lastActiveAt.
    const now = Date.now();
    mockMe = { ...mockMe, lastActiveAt: new Date(now - 31 * 60 * 1000).toISOString() };

    const { result } = renderHook(() => useOrbPersona({ hourOverride: 14 }), {
      wrapper: Wrapper,
    });
    expect(result.current.welcomeBack).toBe(false);

    // Simuler at brukeren returnerer til fanen.
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => "visible",
    });
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(result.current.welcomeBack).toBe(true);

    // Etter 4 sek skal flagget falle tilbake til false.
    await act(async () => {
      vi.advanceTimersByTime(WELCOME_BACK_DURATION_MS + 50);
    });
    expect(result.current.welcomeBack).toBe(false);
  });

  it("velkommen-tilbake trigger IKKE etter kort fravær (< 30 min)", async () => {
    global.fetch = vi.fn(async () =>
      new Response(JSON.stringify(FRONTS_PAYLOAD_A), { status: 200 }),
    ) as any;
    const { Wrapper } = makeWrapper();

    const now = Date.now();
    mockMe = { ...mockMe, lastActiveAt: new Date(now - 2 * 60 * 1000).toISOString() };

    const { result } = renderHook(() => useOrbPersona({ hourOverride: 14 }), {
      wrapper: Wrapper,
    });
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => "visible",
    });
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(result.current.welcomeBack).toBe(false);
  });

  it("frontTint reagerer på front-bytte uten remount", async () => {
    let payload: any = FRONTS_PAYLOAD_A;
    global.fetch = vi.fn(async () =>
      new Response(JSON.stringify(payload), { status: 200 }),
    ) as any;
    const { qc, Wrapper } = makeWrapper();

    const { result } = renderHook(() => useOrbPersona({ hourOverride: 14 }), {
      wrapper: Wrapper,
    });

    // Vent på første hent.
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
    const blueTint = result.current.frontTint[0].toLowerCase();
    expect(blueTint).toBe("#3b82f6");
    expect(result.current.glowColor.toLowerCase()).toBe("#3b82f6");

    // Simuler at shell bytter aktiv front: oppdater session-state og
    // invalider query-en — samme mønster som `_shell.tsx::switchActiveFront`.
    payload = FRONTS_PAYLOAD_B;
    mockMe = { ...mockMe, frontId: "front-b" };
    await act(async () => {
      await qc.invalidateQueries();
      await new Promise((r) => setTimeout(r, 10));
    });

    expect(result.current.frontTint[0].toLowerCase()).toBe("#ec4899");
    expect(result.current.glowColor.toLowerCase()).toBe("#ec4899");
  });
});
