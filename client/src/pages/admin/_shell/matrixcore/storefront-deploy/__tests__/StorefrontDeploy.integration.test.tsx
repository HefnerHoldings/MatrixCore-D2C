// Task #2268 — Integrasjons-test for StorefrontDeploy-orchestratoren.
// Verifiserer:
//   1) Restart-flyten — klikk "Restart nå" trigger POST /restart, viser
//      restart-resultat-blokken og invaliderer config-queryen (refetch).
//   2) Rollback-flyten — klikk "Rull tilbake" på en config-rad i tidslinjen
//      kaller POST /rollback med riktig eventId.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  render,
  screen,
  cleanup,
  fireEvent,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";

vi.mock("../../../shared/_shell", async () => {
  const actual = await vi.importActual<Record<string, unknown>>("../../_shell");
  return {
    ...actual,
    NerveShell: ({ children }: { children: ReactNode }) => (
      <div data-testid="mock-shell">{children}</div>
    ),
    matrixcoreNav: () => [],
    ACCENTS: { cyan: { soft: "#aaa", strong: "#fff" } },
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
  };
});

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

const apiRequestMock = vi.fn();
vi.mock("@/lib/admin-utils", () => ({
  apiRequest: (...args: unknown[]) => apiRequestMock(...args),
}));

import StorefrontDeploy from "../../StorefrontDeploy";
import { makeDeployData } from "./fixtures";

function wrap(ui: ReactNode) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnMount: false } },
  });
  const { hook } = memoryLocation({ path: "/admin/matrixcore/storefront-deploy" });
  return {
    qc,
    ...render(
      <QueryClientProvider client={qc}>
        <Router hook={hook}>{ui}</Router>
      </QueryClientProvider>,
    ),
  };
}

beforeEach(() => apiRequestMock.mockReset());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function defaultRouting(): void {
  apiRequestMock.mockImplementation((url: string, opts?: RequestInit) => {
    if (url === "/api/admin/storefront-deploy" && (!opts || opts.method === undefined)) {
      return Promise.resolve(
        makeDeployData({
          config: {
            adminBaseUrl: "https://admin.example.no",
            frontSlug: "royal-tan",
            distDir: "",
            restartPending: true,
            updatedAt: "2026-05-14T10:00:00.000Z",
            updatedBy: "admin",
            lastRestartAt: null,
            lastRestartBy: null,
            health: makeDeployData().health,
          },
          events: [
            {
              id: "ev-1",
              action: "storefront_deploy.update",
              adminUser: "admin",
              details: {
                adminBaseUrl: "https://gammel.example.no",
                frontSlug: "royal-tan",
              },
              createdAt: "2026-05-14T10:00:00.000Z",
            },
          ],
        }),
      );
    }
    if (url === "/api/admin/fronts") return Promise.resolve([]);
    if (url === "/api/admin/storefront-deploy/sender-domains") {
      return Promise.resolve({ domains: [] });
    }
    if (url === "/api/admin/storefront-legacy-forwards") {
      return Promise.resolve({
        startedAt: "2026-05-14T10:00:00.000Z",
        hours: 24,
        endpoints: [],
      });
    }
    return Promise.resolve({});
  });
}

describe("StorefrontDeploy — integrasjon", () => {
  it("restart-flyten kaller /restart og invaliderer config-queryen", async () => {
    defaultRouting();
    const { qc } = wrap(<StorefrontDeploy />);

    await waitFor(() =>
      expect(screen.getByTestId("banner-restart-pending")).toBeInTheDocument(),
    );

    const invalidateSpy = vi.spyOn(qc, "invalidateQueries");
    apiRequestMock.mockImplementationOnce((url: string, opts?: RequestInit) => {
      expect(url).toBe("/api/admin/storefront-deploy/restart");
      expect(opts?.method).toBe("POST");
      return Promise.resolve({
        ok: true,
        phase: "verified",
        hook: { status: 200, ms: 42, error: null, body: null },
        poll: {
          matched: true,
          attempts: 2,
          totalMs: 1500,
          lastHealth: { status: "ok" },
          lastError: null,
        },
        config: makeDeployData().config,
      });
    });

    fireEvent.click(screen.getByTestId("button-restart-now"));

    await waitFor(() =>
      expect(screen.getByTestId("block-restart-result")).toBeInTheDocument(),
    );
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ["/api/admin/storefront-deploy"],
    });
  });

  it("rollback-flyten kaller /rollback med eventId fra tidslinjen", async () => {
    defaultRouting();
    wrap(<StorefrontDeploy />);

    await waitFor(() =>
      expect(screen.getByTestId("row-timeline-ev-1")).toBeInTheDocument(),
    );

    vi.spyOn(window, "confirm").mockReturnValue(true);
    apiRequestMock.mockImplementationOnce((url: string, opts?: RequestInit) => {
      expect(url).toBe("/api/admin/storefront-deploy/rollback");
      expect(opts?.method).toBe("POST");
      const body = JSON.parse((opts?.body as string) ?? "{}");
      expect(body).toEqual({ eventId: "ev-1" });
      return Promise.resolve({ config: makeDeployData().config });
    });

    fireEvent.click(screen.getByTestId("button-rollback-ev-1"));
    await waitFor(() => {
      const calls = apiRequestMock.mock.calls;
      expect(
        calls.some((c) => c[0] === "/api/admin/storefront-deploy/rollback"),
      ).toBe(true);
    });
  });
});
