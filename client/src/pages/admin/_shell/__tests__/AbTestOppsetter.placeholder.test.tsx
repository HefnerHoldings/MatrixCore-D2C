// Task #2193 — røyk-test for AbTestOppsetter: placeholder for landing-A/B
// reflekterer default-frontens domene + valgt produkt-slug.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

let defaultFrontDomain: string | null = "vitapura.no";
let productsList: { id: string; slug: string; name: string }[] = [];

vi.mock("@/hooks/useAdminApi", () => ({
  useExperiments: () => ({ data: [], isLoading: false, isError: false, isSuccess: true, error: null }),
  useCreateExperiment: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useActivateExperiment: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useProducts: () => ({ data: productsList, isLoading: false, isError: false, isSuccess: true }),
  useDefaultFront: () => ({
    front: defaultFrontDomain ? { id: "front-1", domain: defaultFrontDomain, isDefault: true, isActive: true } : null,
  }),
  formatRelative: (s: string) => s,
}));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn(), dismiss: vi.fn() }),
}));

vi.mock("../shared/_shell", async () => {
  const React = await import("react");
  return {
    NerveShell: ({ children }: { children: ReactNode }) =>
      React.createElement("div", { "data-testid": "nerve-shell" }, children),
    KpiCard: ({ label, value, testId }: any) =>
      React.createElement("div", { "data-testid": testId },
        React.createElement("span", null, label),
        React.createElement("span", null, String(value)),
      ),
    AiInsightRow: () => null,
    Card: ({ title, action, children }: any) =>
      React.createElement("section", { "data-card-title": title },
        React.createElement("h3", null, title),
        action ?? null,
        children,
      ),
    ACCENTS: { violet: { bg: "", text: "", soft: "", hex: "#7C3AED" } },
    innholdNav: () => [],
    useNerveNavSelect: () => () => {},
    useEscClose: () => {},
  };
});

import { AbTestOppsetterOverlay } from "../innhold/AbTestOppsetter";

function renderWithClient(ui: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>{ui}</QueryClientProvider>,
  );
}

describe("AbTestOppsetter – landing-placeholder reflekterer default-front", () => {
  beforeEach(() => {
    defaultFrontDomain = "vitapura.no";
    productsList = [
      { id: "p-1", slug: "carrot-glow", name: "Carrot Glow" },
      { id: "p-2", slug: "beta-bronze", name: "Beta Bronze" },
    ];
  });

  afterEach(() => {
    cleanup();
  });

  it("bruker default-frontens domene og fallback-slug 'produkt' når ingen produkt er valgt", () => {
    renderWithClient(<AbTestOppsetterOverlay onClose={() => {}} />);
    const inputA = screen.getByTestId("input-landing-a") as HTMLInputElement;
    const inputB = screen.getByTestId("input-landing-b") as HTMLInputElement;
    expect(inputA.placeholder).toBe("https://vitapura.no/produkt?variant=a");
    expect(inputB.placeholder).toBe("https://vitapura.no/produkt?variant=b");
  });

  it("oppdaterer placeholder med valgt produkt-slug", () => {
    renderWithClient(<AbTestOppsetterOverlay onClose={() => {}} />);
    const select = screen.getByTestId("select-produkt") as HTMLSelectElement;
    fireEvent.change(select, { target: { value: "beta-bronze" } });
    const inputA = screen.getByTestId("input-landing-a") as HTMLInputElement;
    const inputB = screen.getByTestId("input-landing-b") as HTMLInputElement;
    expect(inputA.placeholder).toBe("https://vitapura.no/beta-bronze?variant=a");
    expect(inputB.placeholder).toBe("https://vitapura.no/beta-bronze?variant=b");
  });

  it("faller tilbake på example.com når default-front mangler domene", () => {
    defaultFrontDomain = null;
    renderWithClient(<AbTestOppsetterOverlay onClose={() => {}} />);
    const inputA = screen.getByTestId("input-landing-a") as HTMLInputElement;
    expect(inputA.placeholder).toBe("https://example.com/produkt?variant=a");
  });

  it("respekterer eksplisitt http(s)-prefix i front-domenet uten å duplisere skjemaet", () => {
    defaultFrontDomain = "https://royaltan.no/";
    renderWithClient(<AbTestOppsetterOverlay onClose={() => {}} />);
    const inputA = screen.getByTestId("input-landing-a") as HTMLInputElement;
    expect(inputA.placeholder).toBe("https://royaltan.no/produkt?variant=a");
  });
});
