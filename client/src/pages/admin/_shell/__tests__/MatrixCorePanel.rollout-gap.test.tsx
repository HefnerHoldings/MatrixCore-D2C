// Task #1039 — RolloutGapCard rendrer rød/rose stil og "Kritisk"-badge
// når en `required`-feature mangler på minst én front.
//
// Vi mocker `fetch` direkte (det er det `fetchJson` i useAdminApi
// bygger på) slik at react-query får ekte hydrering uten å treffe
// nettverket. `useLocation` fra wouter mocker vi for å unngå router-
// kontekst i jsdom.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

vi.mock("wouter", async () => {
  const actual = await vi.importActual<typeof import("wouter")>("wouter");
  return {
    ...actual,
    useLocation: () => ["/admin/matrixcore", () => {}] as const,
  };
});

import { RolloutGapCard } from "../matrixcore/MatrixCorePanel";

interface FrontFix {
  id: string;
  slug: string;
  name: string;
  domain: string | null;
  isDefault: boolean;
  isActive: boolean;
}

type Severity = "required" | "recommended" | "optional";

interface RowFix {
  key: string;
  label: string;
  isEnabled: boolean;
  severity: Severity;
}

function makeFetchResponses(
  fronts: FrontFix[],
  perFront: Record<string, RowFix[]>,
) {
  return (input: RequestInfo | URL): Promise<Response> => {
    const url = typeof input === "string" ? input : input.toString();
    if (url === "/api/admin/fronts") {
      return Promise.resolve(
        new Response(JSON.stringify(fronts), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );
    }
    const m = url.match(/^\/api\/admin\/front-features\/([^/?]+)/);
    if (m) {
      const frontId = m[1];
      const rows = perFront[frontId] ?? [];
      const front = fronts.find((f) => f.id === frontId);
      return Promise.resolve(
        new Response(
          JSON.stringify({
            front: front ? { id: front.id, slug: front.slug, name: front.name } : { id: frontId, slug: frontId, name: frontId },
            rows,
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      );
    }
    return Promise.resolve(new Response("not mocked: " + url, { status: 500 }));
  };
}

function Wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: Infinity },
    },
  });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

const FRONTS: FrontFix[] = [
  { id: "front-a", slug: "front-a", name: "Front A", domain: null, isDefault: true, isActive: true },
  { id: "front-b", slug: "front-b", name: "Front B", domain: null, isDefault: false, isActive: true },
];

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn());
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("RolloutGapCard — severity-prioritering", () => {
  it("rendrer rød/rose stil og 'Kritisk'-badge når en required-feature mangler på minst én front", async () => {
    // Front A har cookie_banner (required) PÅ, Front B har den AV.
    // I tillegg er en recommended av på begge — slik at vi sikrer at
    // kortet eskalerer til rose så lenge minst ett kritisk gap finnes.
    const perFront: Record<string, RowFix[]> = {
      "front-a": [
        { key: "cookie_banner", label: "Cookie-banner", isEnabled: true, severity: "required" },
        { key: "reviews", label: "Anmeldelser", isEnabled: false, severity: "recommended" },
      ],
      "front-b": [
        { key: "cookie_banner", label: "Cookie-banner", isEnabled: false, severity: "required" },
        { key: "reviews", label: "Anmeldelser", isEnabled: false, severity: "recommended" },
      ],
    };
    vi.stubGlobal("fetch", vi.fn(makeFetchResponses(FRONTS, perFront)));

    render(
      <Wrapper>
        <RolloutGapCard />
      </Wrapper>,
    );

    const card = await screen.findByTestId("card-rollout-gap");
    expect(card.getAttribute("data-severity")).toBe("required");
    expect(card.className).toMatch(/rose-300/);
    expect(card.className).not.toMatch(/amber-200/);

    // Kritisk-counter skal være > 0
    const reqText = screen.getByTestId("text-rollout-gap-required");
    expect(reqText.textContent).toMatch(/^1 kritisk/);

    // Første rad er en required-feature og skal vise "Kritisk"-badgen.
    const badge = screen.getByTestId("badge-rollout-gap-first-severity");
    expect(badge.textContent).toBe("Kritisk");
  });

  it("rendrer amber-stil (ingen 'Kritisk'-badge) når kun anbefalte gap finnes", async () => {
    const perFront: Record<string, RowFix[]> = {
      "front-a": [
        { key: "cookie_banner", label: "Cookie-banner", isEnabled: true, severity: "required" },
        { key: "reviews", label: "Anmeldelser", isEnabled: false, severity: "recommended" },
      ],
      "front-b": [
        { key: "cookie_banner", label: "Cookie-banner", isEnabled: true, severity: "required" },
        { key: "reviews", label: "Anmeldelser", isEnabled: false, severity: "recommended" },
      ],
    };
    vi.stubGlobal("fetch", vi.fn(makeFetchResponses(FRONTS, perFront)));

    render(
      <Wrapper>
        <RolloutGapCard />
      </Wrapper>,
    );

    const card = await screen.findByTestId("card-rollout-gap");
    expect(card.getAttribute("data-severity")).toBe("recommended");
    expect(card.className).toMatch(/amber-200/);
    expect(card.className).not.toMatch(/rose-300/);

    const reqText = screen.getByTestId("text-rollout-gap-required");
    expect(reqText.textContent).toMatch(/^0 kritisk/);

    const badge = screen.getByTestId("badge-rollout-gap-first-severity");
    expect(badge.textContent).toBe("Anbefalt");
  });

  it("skjuler kortet helt når ingen front har gap", async () => {
    const perFront: Record<string, RowFix[]> = {
      "front-a": [
        { key: "cookie_banner", label: "Cookie-banner", isEnabled: true, severity: "required" },
      ],
      "front-b": [
        { key: "cookie_banner", label: "Cookie-banner", isEnabled: true, severity: "required" },
      ],
    };
    vi.stubGlobal("fetch", vi.fn(makeFetchResponses(FRONTS, perFront)));

    render(
      <Wrapper>
        <RolloutGapCard />
      </Wrapper>,
    );

    // Vent på at queries er løst, og bekreft at kortet ikke vises.
    await waitFor(() => {
      // fetch må ha blitt kalt for begge fronter + front-listen
      expect((globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThanOrEqual(3);
    });
    expect(screen.queryByTestId("card-rollout-gap")).toBeNull();
  });
});
