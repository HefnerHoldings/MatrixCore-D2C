// Task #1509 — Verifiser at Alt+↑/↓-snarveien faktisk reorder favoritter
// i fullskjerm-paletten (KommandoPalett.tsx) og at den nye rekkefølgen
// persisteres via `reorderFavoriteRoutes`. Bruker mocked API-laget slik
// at testen kjører helt uten nettverk eller backend.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, cleanup, fireEvent, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const reorderMock = vi.fn(async (_order: string[]) => true);
const toggleFavMock = vi.fn(async () => undefined);
const recordRecentMock = vi.fn(async () => undefined);
const classifyNlMock = vi.fn(async () => null);

let currentFavorites: string[] = ["/admin/a", "/admin/b", "/admin/c"];

vi.mock("@/hooks/useAdminApi", () => ({
  useAdminUserPrefs: () => ({
    data: { favorites: currentFavorites, recentRoutes: [] },
    isLoading: false,
    isError: false,
  }),
  useGlobalSearchV2: () => ({ data: undefined, isFetching: false }),
  reorderFavoriteRoutes: (order: string[]) => reorderMock(order),
  toggleFavoriteRoute: (...args: unknown[]) => toggleFavMock(...args),
  recordRecentRoute: (...args: unknown[]) => recordRecentMock(...args),
  classifyGlobalSearchNl: (...args: unknown[]) => classifyNlMock(...args),
}));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn(), dismiss: vi.fn() }),
  toast: vi.fn(),
}));

vi.mock("@/hooks/useAdminMe", () => ({
  useAdminMe: () => ({
    user: {
      id: "u-test",
      name: "Test Admin",
      email: "test@admin.local",
      role: "admin",
      frontId: null,
    },
    isLoading: false,
  }),
}));

vi.mock("wouter", () => ({
  useLocation: () => ["/admin", vi.fn()],
}));

import KommandoPalett from "../shared/KommandoPalett";

function renderPalette() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <KommandoPalett />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  reorderMock.mockClear();
  toggleFavMock.mockClear();
  currentFavorites = ["/admin/a", "/admin/b", "/admin/c"];
});

afterEach(() => {
  cleanup();
});

describe("KommandoPalett — Alt+↑/↓ reorder av favoritter (Task #1509)", () => {
  it("Alt+ArrowDown flytter første favoritt ned og persisterer ny rekkefølge", async () => {
    renderPalette();
    const input = screen.getByTestId("input-palette-query") as HTMLInputElement;
    // Første palette-item etter mount er første favoritt (/admin/a) — den
    // er allerede valgt fordi selectedIdx initieres til 0.
    fireEvent.keyDown(input, { key: "ArrowDown", altKey: true });

    expect(reorderMock).toHaveBeenCalledTimes(1);
    expect(reorderMock.mock.calls[0][0]).toEqual([
      "/admin/b",
      "/admin/a",
      "/admin/c",
    ]);
  });

  it("Alt+ArrowUp på andre favoritt flytter den opp", async () => {
    renderPalette();
    const input = screen.getByTestId("input-palette-query") as HTMLInputElement;
    // Naviger ned til /admin/b (index 1) uten Alt — vanlig pil-ned.
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "ArrowUp", altKey: true });

    expect(reorderMock).toHaveBeenCalledTimes(1);
    expect(reorderMock.mock.calls[0][0]).toEqual([
      "/admin/b",
      "/admin/a",
      "/admin/c",
    ]);
  });

  it("Alt+ArrowUp på første favoritt er en no-op (ingen API-kall)", async () => {
    renderPalette();
    const input = screen.getByTestId("input-palette-query") as HTMLInputElement;
    fireEvent.keyDown(input, { key: "ArrowUp", altKey: true });
    expect(reorderMock).not.toHaveBeenCalled();
  });

  it("optimistisk lokal rekkefølge gjenspeiles i FAVORITTER-lista umiddelbart", async () => {
    renderPalette();
    const input = screen.getByTestId("input-palette-query") as HTMLInputElement;
    fireEvent.keyDown(input, { key: "ArrowDown", altKey: true });

    // Etter Alt+↓ skal /admin/b ligge først i lista (lokal optimistic state),
    // også før server-cachen er invalidert.
    const favList = screen.getByTestId("list-palette-favorites");
    const buttons = favList.querySelectorAll("[data-testid^='btn-palette-item-fav-']");
    expect(buttons.length).toBe(3);
    expect(buttons[0].getAttribute("data-testid")).toBe("btn-palette-item-fav-/admin/b");
    expect(buttons[1].getAttribute("data-testid")).toBe("btn-palette-item-fav-/admin/a");
  });
});
