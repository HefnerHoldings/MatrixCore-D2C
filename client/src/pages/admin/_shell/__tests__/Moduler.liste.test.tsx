// @vitest-environment jsdom
// Task #2951 — Liste-visning + URL-speiling for Moduler-siden.
//
// Verifiserer at:
//   1) Default-modus er "kort" og toggle-knappene er synlige.
//   2) Klikk på "Liste" oppdaterer URL (`?vis=liste`) og rendrer
//      tabellen (`tabell-moduler`) med minst én rad.
//   3) Klikk på "Kort" tilbakestiller URL og fjerner tabellen.
//
// NerveShell og matrixcoreNav mockes ut (samme mønster som
// `Funksjoner.test.tsx`) for å holde testen fil-isolert.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

vi.mock("../shared/_shell", async () => {
  const actual = await vi.importActual<typeof import("../shared/_shell")>(
    "../shared/_shell",
  );
  return {
    ...actual,
    NerveShell: ({ children }: { children: ReactNode }) => (
      <div data-testid="mock-nerveshell">{children}</div>
    ),
    matrixcoreNav: () => [],
  };
});

vi.mock("@/hooks/useModuleHealth", () => ({
  useModuleHealth: () => ({ byId: new Map(), available: false }),
  deriveHealth: () => "ukjent",
  formatLastRun: () => null,
}));

const toggleFavoriteRouteMock = vi.fn(async () => undefined);
vi.mock("@/hooks/useAdminApi", async () => {
  const actual = await vi.importActual<typeof import("@/hooks/useAdminApi")>(
    "@/hooks/useAdminApi",
  );
  return {
    ...actual,
    useAdminUserPrefs: () => ({
      data: { favorites: [], recentRoutes: [] },
      isLoading: false,
    }),
    toggleFavoriteRoute: (...args: unknown[]) => toggleFavoriteRouteMock(...args),
  };
});

import Moduler from "../matrixcore/Moduler";

function renderModuler() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <Moduler />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  toggleFavoriteRouteMock.mockClear();
  // Nullstill URL slik at hver test starter med ren state.
  window.history.replaceState({}, "", "/");
  try {
    window.localStorage.clear();
  } catch {
    /* jsdom — ignore */
  }
});

afterEach(() => {
  cleanup();
});

describe("Moduler — liste-visning toggle (Task #2951)", () => {
  it("default = kort: toggle-knappene rendres og tabellen er skjult", () => {
    renderModuler();
    expect(screen.getByTestId("toggle-vis-kort")).toBeTruthy();
    expect(screen.getByTestId("toggle-vis-liste")).toBeTruthy();
    expect(screen.queryByTestId("tabell-moduler")).toBeNull();
  });

  it("klikk på 'Liste' speiler valget i URL og rendrer tabellen", () => {
    renderModuler();
    fireEvent.click(screen.getByTestId("toggle-vis-liste"));

    expect(screen.getByTestId("tabell-moduler")).toBeTruthy();
    expect(window.location.search).toContain("vis=liste");

    // Minst én sort-header for å bekrefte at tabellen er ekte rendret.
    expect(screen.getByTestId("tabell-sort-navn")).toBeTruthy();
  });

  it("klikk tilbake på 'Kort' fjerner tabellen og rydder URL-en", () => {
    renderModuler();
    fireEvent.click(screen.getByTestId("toggle-vis-liste"));
    expect(screen.getByTestId("tabell-moduler")).toBeTruthy();

    fireEvent.click(screen.getByTestId("toggle-vis-kort"));
    expect(screen.queryByTestId("tabell-moduler")).toBeNull();
    expect(window.location.search).not.toContain("vis=liste");
  });
});
