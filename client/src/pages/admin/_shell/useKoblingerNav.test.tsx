import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

vi.mock("@/hooks/useAdminApi", () => ({
  useGa4Status: () => ({ data: { connected: true } }),
  useEngineTenants: () => ({ data: { rows: [{ id: "t1" }] } }),
}));

import { useKoblingerNav } from "./useKoblingerNav";

import { useTranslation } from "react-i18next";
function wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

function findItem(sections: ReturnType<typeof useKoblingerNav>, id: string) {
  for (const s of sections) {
    const it = s.items.find((i) => i.id === id);
    if (it) return it;
  }
  return undefined;
}

const SERVICES_ALL_CONNECTED = {
  services: [
    { slug: "stripe", status: "connected" },
    { slug: "vipps", status: "connected" },
    { slug: "klarna", status: "connected" },
  ],
};

describe("useKoblingerNav — accounting connector active-state", () => {
  const realFetch = global.fetch;
  beforeEach(() => {
    global.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/api/admin/services")) {
        return new Response(JSON.stringify(SERVICES_ALL_CONNECTED), { status: 200 });
      }
      if (url.endsWith("/api/admin/accounting/connectors")) {
        return new Response(
          JSON.stringify([{ id: "c1", isActive: false }]),
          { status: 200 },
        );
      }
      return new Response("{}", { status: 200 });
    }) as unknown as typeof fetch;
  });
  afterEach(() => {
    global.fetch = realFetch;
    vi.restoreAllMocks();
  });

  it(t("useKoblingerNav.test:flaggerRegnskapsSystemSomIkke"), async () => {
    const { result, rerender } = renderHook(() => useKoblingerNav(), { wrapper });
    // Vent på at queriene resolver
    await new Promise((r) => setTimeout(r, 30));
    rerender();
    const regnskap = findItem(result.current, "regnskap");
    expect(regnskap).toBeDefined();
    expect(regnskap?.notConfigured).toBe(true);
  });

  it(t("useKoblingerNav.test:regnerRegnskapsSystemSomKonfigurert"), async () => {
    (global.fetch as unknown as ReturnType<typeof vi.fn>).mockImplementation(
      async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("/api/admin/services")) {
          return new Response(JSON.stringify(SERVICES_ALL_CONNECTED), { status: 200 });
        }
        if (url.endsWith("/api/admin/accounting/connectors")) {
          return new Response(
            JSON.stringify([
              { id: "c1", isActive: false },
              { id: "c2", isActive: true },
            ]),
            { status: 200 },
          );
        }
        return new Response("{}", { status: 200 });
      },
    );
    const { result, rerender } = renderHook(() => useKoblingerNav(), { wrapper });
    await new Promise((r) => setTimeout(r, 30));
    rerender();
    const regnskap = findItem(result.current, "regnskap");
    expect(regnskap?.notConfigured).toBeFalsy();
  });
});
