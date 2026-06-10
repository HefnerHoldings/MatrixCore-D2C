// Task #2193 — røyk-tester for AltTekstKatalog: multi-select per rad og per
// gruppe, "AI-foreslå og lagre" som kjører gjennom valgte bilder med
// progress-teller, og at feil rapporteres i toast.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const updateMock = vi.fn();
const apiRequestMock = vi.fn();
const toastMock = vi.fn();

let imagesData: any = null;

vi.mock("@/hooks/useAdminApi", () => ({
  useAllProductImages: () => ({
    data: imagesData,
    isLoading: false,
    isError: false,
    isSuccess: true,
    error: null,
  }),
  useUpdateAnyProductImageAlt: () => ({
    mutateAsync: updateMock,
    isPending: false,
  }),
}));

vi.mock("@/lib/queryClient", () => ({
  apiRequest: (...args: any[]) => apiRequestMock(...args),
}));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: toastMock, dismiss: vi.fn() }),
}));

vi.mock("../shared/_shell", async () => {
  const React = await import("react");
  return {
    NerveShell: ({ children }: { children: ReactNode }) =>
      React.createElement("div", { "data-testid": "nerve-shell" }, children),
    KpiCard: ({ label, value, testId }: any) =>
      React.createElement(
        "div",
        { "data-testid": testId },
        React.createElement("span", null, label),
        React.createElement("span", null, String(value)),
      ),
    Card: ({ title, action, children }: any) =>
      React.createElement(
        "section",
        { "data-card-title": title },
        React.createElement("h3", null, title),
        action ?? null,
        children,
      ),
    ACCENTS: {
      violet: { bg: "", text: "", soft: "", hex: "#7C3AED" },
    },
    innholdNav: () => [],
    useNerveNavSelect: () => () => {},
  };
});

import AltTekstKatalog from "../innhold/AltTekstKatalog";

function renderWithClient(ui: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>{ui}</QueryClientProvider>,
  );
}

function makeImage(id: string, productId: string, productName: string, productSlug: string) {
  return {
    id,
    productId,
    productName,
    productSlug,
    url: `https://cdn.example.com/${id}.jpg`,
    alt: null,
    isPrimary: false,
    sortOrder: 0,
    createdAt: "2026-05-01T00:00:00Z",
  };
}

describe("AltTekstKatalog – bulk-handlinger", () => {
  beforeEach(() => {
    updateMock.mockReset().mockResolvedValue({ id: "ok" });
    apiRequestMock.mockReset();
    toastMock.mockReset();
    imagesData = {
      images: [
        makeImage("img-a1", "prod-a", "Ditt Produkt Solid", "royal-tan-solid"),
        makeImage("img-a2", "prod-a", "Ditt Produkt Solid", "royal-tan-solid"),
        makeImage("img-b1", "prod-b", "Ditt Selskap Glow", "vita-pura-glow"),
      ],
      coverage: { total: 3, withAlt: 0, missing: 3 },
      page: { limit: 200, offset: 0, returned: 3 },
    };
  });

  afterEach(() => {
    cleanup();
  });

  it("multi-select per rad — viser kun valgte i bulk-baren", () => {
    renderWithClient(<AltTekstKatalog />);
    fireEvent.click(screen.getByTestId("checkbox-image-img-a1"));
    fireEvent.click(screen.getByTestId("checkbox-image-img-b1"));
    expect(screen.getByTestId("text-bulk-selection")).toHaveTextContent("2 bilder valgt");
  });

  it("gruppe-checkbox velger alle bilder i samme produkt", () => {
    renderWithClient(<AltTekstKatalog />);
    fireEvent.click(screen.getByTestId("checkbox-group-royal-tan-solid"));
    expect(screen.getByTestId("text-bulk-selection")).toHaveTextContent("2 bilder valgt");
    expect((screen.getByTestId("checkbox-image-img-a1") as HTMLInputElement).checked).toBe(true);
    expect((screen.getByTestId("checkbox-image-img-a2") as HTMLInputElement).checked).toBe(true);
    expect((screen.getByTestId("checkbox-image-img-b1") as HTMLInputElement).checked).toBe(false);
  });

  it("AI-foreslå og lagre — kaller AI + lagre per valgt bilde og rapporterer suksess", async () => {
    apiRequestMock.mockImplementation(async (_method: string, url: string) => ({
      json: async () => ({ alt: `forslag for ${url}` }),
    }));
    renderWithClient(<AltTekstKatalog />);
    fireEvent.click(screen.getByTestId("checkbox-image-img-a1"));
    fireEvent.click(screen.getByTestId("checkbox-image-img-b1"));
    fireEvent.click(screen.getByTestId("btn-bulk-ai-suggest"));
    await waitFor(() => expect(updateMock).toHaveBeenCalledTimes(2));
    expect(apiRequestMock).toHaveBeenCalledTimes(2);
    expect(apiRequestMock).toHaveBeenCalledWith(
      "POST",
      "/api/admin/products/prod-a/images/img-a1/suggest-alt",
    );
    expect(apiRequestMock).toHaveBeenCalledWith(
      "POST",
      "/api/admin/products/prod-b/images/img-b1/suggest-alt",
    );
    expect(updateMock).toHaveBeenCalledWith({
      productId: "prod-a",
      imageId: "img-a1",
      alt: "forslag for /api/admin/products/prod-a/images/img-a1/suggest-alt",
    });
    await waitFor(() => expect(toastMock).toHaveBeenCalledTimes(1));
    const lastCall = toastMock.mock.calls[0][0];
    expect(lastCall.title).toBe("Bulk-AI fullført");
    expect(lastCall.description).toContain("2 bilder");
    expect(lastCall.variant).toBe("default");
  });

  it("AI-foreslå og lagre — progress-telleren stemmer underveis", async () => {
    let resolveFirst: (value: any) => void = () => {};
    const firstPromise = new Promise<any>((res) => {
      resolveFirst = res;
    });
    let call = 0;
    apiRequestMock.mockImplementation(async (_method: string, url: string) => {
      call += 1;
      if (call === 1) {
        await firstPromise;
      }
      return { json: async () => ({ alt: `alt ${url}` }) };
    });

    renderWithClient(<AltTekstKatalog />);
    fireEvent.click(screen.getByTestId("checkbox-image-img-a1"));
    fireEvent.click(screen.getByTestId("checkbox-image-img-a2"));
    fireEvent.click(screen.getByTestId("btn-bulk-ai-suggest"));

    // Mens første kall henger: progress = 0/2.
    await waitFor(() =>
      expect(screen.getByTestId("text-bulk-selection")).toHaveTextContent("Behandler 0 / 2"),
    );

    // Slipp første kall — progress skal gå til 1/2 og deretter 2/2 (deretter forsvinner baren).
    resolveFirst({ json: async () => ({ alt: "første" }) });
    await waitFor(() => expect(updateMock).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(toastMock).toHaveBeenCalledTimes(1));
    expect(toastMock.mock.calls[0][0].title).toBe("Bulk-AI fullført");
  });

  it("Tøm alt-tekst — avbrytes når brukeren avviser confirm", async () => {
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(false);
    renderWithClient(<AltTekstKatalog />);
    fireEvent.click(screen.getByTestId("checkbox-image-img-a1"));
    fireEvent.click(screen.getByTestId("btn-bulk-clear"));
    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(updateMock).not.toHaveBeenCalled();
    expect(toastMock).not.toHaveBeenCalled();
    confirmSpy.mockRestore();
  });

  it("Tøm alt-tekst — sender { alt: null } per valgt bilde og rapporterer suksess", async () => {
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
    renderWithClient(<AltTekstKatalog />);
    fireEvent.click(screen.getByTestId("checkbox-image-img-a1"));
    fireEvent.click(screen.getByTestId("checkbox-image-img-b1"));
    fireEvent.click(screen.getByTestId("btn-bulk-clear"));
    await waitFor(() => expect(updateMock).toHaveBeenCalledTimes(2));
    expect(updateMock).toHaveBeenCalledWith({ productId: "prod-a", imageId: "img-a1", alt: null });
    expect(updateMock).toHaveBeenCalledWith({ productId: "prod-b", imageId: "img-b1", alt: null });
    await waitFor(() => expect(toastMock).toHaveBeenCalledTimes(1));
    expect(toastMock.mock.calls[0][0].title).toBe("Bulk-tøm fullført");
    expect(toastMock.mock.calls[0][0].variant).toBe("default");
    confirmSpy.mockRestore();
  });

  it("Tøm alt-tekst — feil på enkeltbilder gir destructive toast", async () => {
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
    updateMock.mockImplementation(async ({ imageId }: { imageId: string }) => {
      if (imageId === "img-a1") throw new Error("DB nede");
      return { id: imageId };
    });
    renderWithClient(<AltTekstKatalog />);
    fireEvent.click(screen.getByTestId("checkbox-image-img-a1"));
    fireEvent.click(screen.getByTestId("checkbox-image-img-b1"));
    fireEvent.click(screen.getByTestId("btn-bulk-clear"));
    await waitFor(() => expect(toastMock).toHaveBeenCalledTimes(1));
    const call = toastMock.mock.calls[0][0];
    expect(call.title).toBe("Bulk-tøm fullført med feil");
    expect(call.variant).toBe("destructive");
    expect(call.description).toContain("1 feilet");
    confirmSpy.mockRestore();
  });

  it("AI-foreslå og lagre — feil på enkeltbilder rapporteres i toast", async () => {
    apiRequestMock.mockImplementation(async (_method: string, url: string) => {
      if (url.includes("img-a1")) {
        throw new Error("AI nede");
      }
      return { json: async () => ({ alt: "ok" }) };
    });
    renderWithClient(<AltTekstKatalog />);
    fireEvent.click(screen.getByTestId("checkbox-image-img-a1"));
    fireEvent.click(screen.getByTestId("checkbox-image-img-b1"));
    fireEvent.click(screen.getByTestId("btn-bulk-ai-suggest"));
    await waitFor(() => expect(toastMock).toHaveBeenCalledTimes(1));
    const call = toastMock.mock.calls[0][0];
    expect(call.title).toBe("Bulk-AI fullført med feil");
    expect(call.variant).toBe("destructive");
    expect(call.description).toContain("1 bilder oppdatert");
    expect(call.description).toContain("1 feilet");
    // Bare det vellykkede bildet skal være lagret.
    expect(updateMock).toHaveBeenCalledTimes(1);
    expect(updateMock).toHaveBeenCalledWith(
      expect.objectContaining({ imageId: "img-b1" }),
    );
  });
});
