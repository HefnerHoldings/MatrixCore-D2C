// Task #1135 — Klient-tester for dashboard-pulse-integrasjonen:
//   - KpiCard viser anomaly-badge når props gir z-score
//   - Forecast-fill: forventet verdi presenteres når dagen er tom
//   - NL-classify oversetter naturlig språk → palette-handling
//
// Alle tester er rene rendrings-/oppslags-tester — ingen faktiske
// HTTP-kall.

import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";

import { KpiCard, ACCENTS } from "@/pages/admin/_shell/shared/_shell";
import { classifyGlobalSearchNl } from "@/hooks/useAdminApi";

describe("KpiCard — anomaly-badge", () => {
  it("rendrer rød badge + tooltip når anomaly er satt", () => {
    render(
      <KpiCard
        accent={ACCENTS.blue}
        label="OMSETNING I DAG"
        value="1 000"
        testId="kpi-omsetning"
        anomaly={{ z: -3.4, expected: 5000, actual: 1000, sub: "28d baseline" }}
      />,
    );
    const badge = screen.getByTestId("kpi-omsetning-anomaly");
    expect(badge).toBeTruthy();
    expect(badge.getAttribute("aria-label") ?? "").toContain("3.40σ");
    expect(badge.getAttribute("aria-label") ?? "").toContain("forventet");
    const text = screen.getByTestId("kpi-omsetning-anomaly-text");
    expect(text.textContent).toContain("σ avvik");
  });

  it("renderer ingen anomaly-badge når anomaly ikke er satt", () => {
    render(
      <KpiCard
        accent={ACCENTS.blue}
        label="OMSETNING I DAG"
        value="5 000"
        testId="kpi-omsetning"
      />,
    );
    expect(screen.queryByTestId("kpi-omsetning-anomaly")).toBeNull();
  });
});

describe("Forecast-fill — KPI-verdi-utregning (logikk)", () => {
  // Speiler logikken som EcomKommandoSentral bruker for å bestemme
  // KPI-verdi når dagen ikke har noen ordre ennå. Holdes som ren
  // funksjon her for å sikre at "≈ <forventet>" vises og at
  // todayRevenue=0 ikke skygger over forecast.
  function omsetningValue(opts: { todayRev: number | null; todayOrders: number | null; fcRev: number | null }): string {
    const { todayRev, todayOrders, fcRev } = opts;
    if (todayRev === null) return "—";
    const isEmpty = todayRev === 0 && (todayOrders ?? 0) === 0;
    if (isEmpty && fcRev !== null) return `≈ ${fcRev.toLocaleString("nb-NO")}`;
    return String(todayRev);
  }

  it("viser forventet revenue når dagen er tom", () => {
    const v = omsetningValue({ todayRev: 0, todayOrders: 0, fcRev: 8500 });
    expect(v.startsWith("≈ ")).toBe(true);
    expect(v.replace(/\s/g, "")).toBe("≈8500");
  });

  it("viser faktisk revenue når dagen har ordre", () => {
    expect(omsetningValue({ todayRev: 12000, todayOrders: 3, fcRev: 8500 })).toBe("12000");
  });

  it("faller tilbake til faktisk (0) når forecast mangler", () => {
    expect(omsetningValue({ todayRev: 0, todayOrders: 0, fcRev: null })).toBe("0");
  });

  it("viser '—' når dagen ikke er lastet ennå", () => {
    expect(omsetningValue({ todayRev: null, todayOrders: null, fcRev: 8500 })).toBe("—");
  });
});

describe("classifyGlobalSearchNl — NL → palette-handling", () => {
  const originalFetch = globalThis.fetch;

  it("returnerer action fra serveren når svar er ok", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        action: { intent: "open_orders", label: "Åpne ordre", href: "/admin/nettbutikk/ordre", hint: "" },
      }),
    }) as unknown as typeof fetch;

    const r = await classifyGlobalSearchNl("vis ordre i dag");
    expect(r).not.toBeNull();
    expect(r!.intent).toBe("open_orders");
    expect(r!.href).toBe("/admin/nettbutikk/ordre");

    globalThis.fetch = originalFetch;
  });

  it("returnerer null når serveren svarer feil", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({ ok: false, json: async () => ({}) }) as unknown as typeof fetch;
    const r = await classifyGlobalSearchNl("foobar");
    expect(r).toBeNull();
    globalThis.fetch = originalFetch;
  });
});
