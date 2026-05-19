// Task #1509 — Verifiser at Alt+↑/↓-snarveien i shell-paletten (⌘K-paletten
// inni NerveShell) faktisk reorder favoritter og persisterer ny rekkefølge
// via `reorderFavoriteRoutes`. Speiler dekningen vi har for fullskjerm-
// versjonen i `KommandoPalett.favorite-reorder.test.tsx` — sammen låser
// disse to testene at en refaktor av en av paletten ikke stille bryter
// drag-and-drop / tastatur-reorder.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, cleanup, fireEvent, screen, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const reorderMock = vi.fn(async (_order: string[]) => true);
const toggleFavMock = vi.fn(async () => undefined);

vi.mock("../shared/_HjelpTour", () => ({ default: () => null }));
vi.mock("../matrixcore/FrontProvisioningWizard", () => ({ default: () => null }));
vi.mock("../shared/NotifPanel", () => ({
  NotifPanel: () => null,
  useNotifUnreadCount: () => 0,
}));
vi.mock("../../matrixcore-logos/WordmarkRule", () => ({
  WordmarkRule: () => null,
}));
vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn(), dismiss: vi.fn() }),
  toast: vi.fn(),
}));
vi.mock("@/hooks/useAdminApi", () => ({
  useSidebarCounts: () => ({ counts: {}, isError: false, isLoading: false }),
  useGlobalSearchV2: () => ({ data: undefined, isFetching: false }),
  useBadgeCounts: () => ({ data: undefined, isError: false, isLoading: false }),
  useActionItems: () => ({ data: undefined, isError: false, isLoading: false }),
  useAdminUserPrefs: () => ({
    data: { favorites: ["/admin/a", "/admin/b", "/admin/c"], recentRoutes: [] },
    isLoading: false,
    isError: false,
  }),
  toggleFavoriteRoute: (...args: unknown[]) => toggleFavMock(...args),
  reorderFavoriteRoutes: (order: string[]) => reorderMock(order),
}));

import {
  NerveShell,
  ACCENTS,
  type HubKey,
  type NavSection,
  type NerveAdminUser,
} from "../shared/_shell";

const REGULAR_ADMIN: NerveAdminUser = {
  id: "u-1",
  name: "Vanlig Admin",
  email: "admin@royaltan.test",
  initials: "VA",
  role: "admin",
  roleLabel: "Admin",
  frontId: "front-1",
};

function makeNav(): NavSection[] {
  return [
    {
      label: "OVERSIKT",
      items: [{ id: "puls", label: "Dashboard", icon: <span>⌂</span> }],
    },
  ];
}

function renderShell(children: ReactNode = <div>content</div>) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  qc.setQueryData(["/api/admin/feature-toggles/effective"], { modules: {}, pages: {} });
  return render(
    <QueryClientProvider client={qc}>
      <NerveShell
        brand="MatrixCore"
        productName="Admin"
        pageCrumbs={["Test"]}
        pageTitle="Test"
        pageSubtitle="Test-subtittel"
        nav={makeNav()}
        accent={ACCENTS.blue}
        activeHub={"innhold" as HubKey}
        user={REGULAR_ADMIN}
      >
        {children}
      </NerveShell>
    </QueryClientProvider>,
  );
}

function openPalette() {
  // Cmd+K åpner paletten — handler ligger globalt på document.
  act(() => {
    fireEvent.keyDown(document, { key: "k", metaKey: true });
  });
}

beforeEach(() => {
  reorderMock.mockClear();
  toggleFavMock.mockClear();
  try { window.localStorage.setItem("matrix_tour_seen", "1"); } catch { /* jsdom */ }
});

afterEach(() => {
  cleanup();
});

describe("Shell-palett (NerveShell ⌘K) — Alt+↑/↓ reorder av favoritter (Task #1509)", () => {
  it("Alt+ArrowDown på første favoritt persisterer ny rekkefølge", () => {
    renderShell();
    openPalette();
    // FlatPalette starter med Favoritter-gruppen; index 0 er /admin/a.
    act(() => {
      fireEvent.keyDown(document, { key: "ArrowDown", altKey: true });
    });
    expect(reorderMock).toHaveBeenCalledTimes(1);
    expect(reorderMock.mock.calls[0][0]).toEqual([
      "/admin/b",
      "/admin/a",
      "/admin/c",
    ]);
  });

  it("Alt+ArrowUp på andre favoritt flytter den opp", () => {
    renderShell();
    openPalette();
    // Vanlig pil ned → index 1 (/admin/b)
    act(() => {
      fireEvent.keyDown(document, { key: "ArrowDown" });
    });
    act(() => {
      fireEvent.keyDown(document, { key: "ArrowUp", altKey: true });
    });
    expect(reorderMock).toHaveBeenCalledTimes(1);
    expect(reorderMock.mock.calls[0][0]).toEqual([
      "/admin/b",
      "/admin/a",
      "/admin/c",
    ]);
  });

  it("Alt+ArrowUp på første favoritt er en no-op", () => {
    renderShell();
    openPalette();
    act(() => {
      fireEvent.keyDown(document, { key: "ArrowUp", altKey: true });
    });
    expect(reorderMock).not.toHaveBeenCalled();
  });

  it("optimistisk lokal rekkefølge gjenspeiles i shell-favoritt-lista umiddelbart", () => {
    renderShell();
    openPalette();
    act(() => {
      fireEvent.keyDown(document, { key: "ArrowDown", altKey: true });
    });
    const favList = screen.getByTestId("list-shell-favorites");
    const handles = favList.querySelectorAll("[data-testid^='drag-handle-shell-fav-']");
    expect(handles.length).toBe(3);
    expect(handles[0].getAttribute("data-testid")).toBe("drag-handle-shell-fav-/admin/b");
    expect(handles[1].getAttribute("data-testid")).toBe("drag-handle-shell-fav-/admin/a");
  });
});
