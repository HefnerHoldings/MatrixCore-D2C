// Task #2268 — Render-test for LegacyForwardsPanel.
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

vi.mock("../../../shared/_shell", () => ({
  Card: ({
    title,
    subtitle,
    action,
    children,
  }: {
    title?: ReactNode;
    subtitle?: ReactNode;
    action?: ReactNode;
    children: ReactNode;
  }) => (
    <section>
      {title}
      {subtitle}
      {action}
      {children}
    </section>
  ),
  StatusPill: ({ children }: { children: ReactNode }) => <span>{children}</span>,
}));

const apiRequestMock = vi.fn();
vi.mock("@/lib/admin-utils", () => ({
  apiRequest: (...args: unknown[]) => apiRequestMock(...args),
}));

import { LegacyForwardsPanel } from "../LegacyForwardsPanel";

function wrap(ui: ReactNode) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnMount: false } },
  });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

beforeEach(() => apiRequestMock.mockReset());
afterEach(() => cleanup());

describe("LegacyForwardsPanel", () => {
  it("viser tom-tilstand når ingen endepunkter har trafikk", async () => {
    apiRequestMock.mockResolvedValue({
      startedAt: "2026-05-14T10:00:00.000Z",
      hours: 24,
      endpoints: [],
    });
    wrap(<LegacyForwardsPanel />);
    await waitFor(() =>
      expect(screen.getByTestId("text-legacy-forwards-empty")).toBeInTheDocument(),
    );
  });

  it("rendrer en rad per endepunkt", async () => {
    apiRequestMock.mockResolvedValue({
      startedAt: "2026-05-14T10:00:00.000Z",
      hours: 24,
      endpoints: [
        {
          endpoint: "/api/storefront/v1/products",
          lastHour: 5,
          last24h: 50,
          total: 500,
          hourly: [1, 2, 3, 4, 5, 6, 7, 8],
        },
      ],
    });
    wrap(<LegacyForwardsPanel />);
    await waitFor(() =>
      expect(screen.getByTestId("block-legacy-forwards")).toBeInTheDocument(),
    );
    expect(
      screen.getByTestId("text-legacy-last-hour-_api_storefront_v1_products"),
    ).toHaveTextContent("5");
  });

});
