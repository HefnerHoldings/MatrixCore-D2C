// Task #1039 — Severity-filter-chip i FunksjonerPerFront filtrerer
// tabellen riktig: chip-severity-required → kun `required`-rader synlige.
//
// Vi mocker `fetch` direkte slik at react-query hydreres med vår fixture
// uten å treffe nettverk, og mocker `_shell.NerveShell` til en lett
// passthrough så jsdom-runen slipper sidemeny/portaler/auth-guards.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

vi.mock("wouter", async () => {
  const actual = await vi.importActual<typeof import("wouter")>("wouter");
  return {
    ...actual,
    useLocation: () => ["/admin/matrixcore/funksjoner-per-front", () => {}] as const,
    Link: ({ children }: { children: ReactNode }) => <span>{children}</span>,
  };
});

vi.mock("../shared/_shell", async () => {
  const actual = await vi.importActual<typeof import("../_shell")>("../_shell");
  return {
    ...actual,
    NerveShell: ({ children }: { children: ReactNode }) => (
      <div data-testid="mock-nerveshell">{children}</div>
    ),
    matrixcoreNav: () => [],
  };
});

import FunksjonerPerFront from "../matrixcore/FunksjonerPerFront";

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
  description: string;
  isEnabled: boolean;
  source: "override" | "default";
  defaultEnabled: boolean;
  disabledMessage: string | null;
  severity: Severity;
}

function row(key: string, label: string, severity: Severity, isEnabled = true): RowFix {
  return {
    key,
    label,
    description: `${label} beskrivelse`,
    isEnabled,
    source: "default",
    defaultEnabled: isEnabled,
    disabledMessage: null,
    severity,
  };
}

const FRONTS: FrontFix[] = [
  { id: "front-a", slug: "front-a", name: "Front A", domain: null, isDefault: true, isActive: true },
];

// Tre rader: én av hver severity, så vi kan asserte filtreringen presist.
const ROWS: RowFix[] = [
  row("cookie_banner", "Cookie-banner", "required", true),
  row("reviews", "Anmeldelser", "recommended", true),
  row("loyalty", "Lojalitet", "optional", false),
];

function makeFetch() {
  return vi.fn((input: RequestInfo | URL): Promise<Response> => {
    const url = typeof input === "string" ? input : input.toString();
    if (url === "/api/admin/fronts") {
      return Promise.resolve(
        new Response(JSON.stringify(FRONTS), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );
    }
    if (url.startsWith("/api/admin/front-features/") && url.includes("/events")) {
      const front = FRONTS[0];
      return Promise.resolve(
        new Response(JSON.stringify({ front: { id: front.id, slug: front.slug, name: front.name }, events: [] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );
    }
    const m = url.match(/^\/api\/admin\/front-features\/([^/?]+)/);
    if (m) {
      const front = FRONTS.find((f) => f.id === m[1]) ?? FRONTS[0];
      return Promise.resolve(
        new Response(
          JSON.stringify({ front: { id: front.id, slug: front.slug, name: front.name }, rows: ROWS }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      );
    }
    return Promise.resolve(new Response("not mocked: " + url, { status: 500 }));
  });
}

function Wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  vi.stubGlobal("fetch", makeFetch());
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("FunksjonerPerFront — severity-filter-chip", () => {
  it("viser alle rader (required + recommended + optional) i default-vy", async () => {
    render(
      <Wrapper>
        <FunksjonerPerFront />
      </Wrapper>,
    );

    // Vent på at tabellen rendres
    await screen.findByTestId("table-features");
    expect(screen.getByTestId("row-feature-cookie_banner")).toBeInTheDocument();
    expect(screen.getByTestId("row-feature-reviews")).toBeInTheDocument();
    expect(screen.getByTestId("row-feature-loyalty")).toBeInTheDocument();

    // chip-severity-all skal være aktiv (telleren = totalt antall rader).
    const chipAll = screen.getByTestId("chip-severity-all");
    expect(chipAll.textContent).toMatch(/3/);
  });

  it("chip-severity-required filtrerer tabellen til kun required-rader", async () => {
    render(
      <Wrapper>
        <FunksjonerPerFront />
      </Wrapper>,
    );

    await screen.findByTestId("table-features");

    // Klikk required-chipen
    fireEvent.click(screen.getByTestId("chip-severity-required"));

    // Kun cookie_banner-raden (severity=required) skal være synlig.
    await waitFor(() => {
      expect(screen.getByTestId("row-feature-cookie_banner")).toBeInTheDocument();
      expect(screen.queryByTestId("row-feature-reviews")).toBeNull();
      expect(screen.queryByTestId("row-feature-loyalty")).toBeNull();
    });

    // Raden har data-severity="required" så testene kan asserte
    // sortering/filtrering uten å lese DOM-tekst.
    const requiredRow = screen.getByTestId("row-feature-cookie_banner");
    expect(requiredRow.getAttribute("data-severity")).toBe("required");
  });

  it("chip-severity-recommended viser kun recommended-rader, optional viser kun optional-rader", async () => {
    render(
      <Wrapper>
        <FunksjonerPerFront />
      </Wrapper>,
    );

    await screen.findByTestId("table-features");

    fireEvent.click(screen.getByTestId("chip-severity-recommended"));
    await waitFor(() => {
      expect(screen.getByTestId("row-feature-reviews")).toBeInTheDocument();
      expect(screen.queryByTestId("row-feature-cookie_banner")).toBeNull();
      expect(screen.queryByTestId("row-feature-loyalty")).toBeNull();
    });

    fireEvent.click(screen.getByTestId("chip-severity-optional"));
    await waitFor(() => {
      expect(screen.getByTestId("row-feature-loyalty")).toBeInTheDocument();
      expect(screen.queryByTestId("row-feature-cookie_banner")).toBeNull();
      expect(screen.queryByTestId("row-feature-reviews")).toBeNull();
    });
  });

  it("'Tøm filter'-knappen tilbakestiller filtrene og viser alle rader igjen", async () => {
    render(
      <Wrapper>
        <FunksjonerPerFront />
      </Wrapper>,
    );

    await screen.findByTestId("table-features");
    fireEvent.click(screen.getByTestId("chip-severity-required"));
    await waitFor(() => {
      expect(screen.queryByTestId("row-feature-loyalty")).toBeNull();
    });

    fireEvent.click(screen.getByTestId("button-clear-severity-filter"));
    await waitFor(() => {
      expect(screen.getByTestId("row-feature-cookie_banner")).toBeInTheDocument();
      expect(screen.getByTestId("row-feature-reviews")).toBeInTheDocument();
      expect(screen.getByTestId("row-feature-loyalty")).toBeInTheDocument();
    });
  });
});
