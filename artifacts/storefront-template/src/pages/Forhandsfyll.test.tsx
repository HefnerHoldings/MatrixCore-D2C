
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, cleanup } from "@testing-library/react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import Forhandsfyll from "./Forhandsfyll";
import { clearCart, getCart } from "../lib/cart";

const ok = (body: unknown) =>
  ({ ok: true, json: async () => body }) as unknown as Response;
const fail = (status: number, code: string) =>
  ({ ok: false, status, json: async () => ({ error: code }) }) as unknown as Response;

const samplePayload = {
  ok: true,
  predictionId: "pred-1",
  product: {
    id: "prod-1",
    slug: "betakaroten-30",
    name: "Betakaroten 30",
    priceMinor: 39900,
    currency: "NOK",
    imageUrl: null,
  },
  quantity: 1,
  predictedRunoutAt: "2026-05-10T00:00:00.000Z",
  expiresAt: "2026-05-17T00:00:00.000Z",
};

function renderAt(path: string) {
  const { hook } = memoryLocation({ path, static: true });
  return render(
    <Router hook={hook}>
      <Forhandsfyll />
    </Router>,
  );
}

describe("<Forhandsfyll />", () => {
  beforeEach(() => {
    clearCart();
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    cleanup();
    vi.restoreAllMocks();
  });

  it("legger produkt i kurv og viser bekreftelse på vellykket consume", async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      // Storefrontet skal ALDRI gjøre en GET — kun POST /used som
      // gir atomisk consume + payload i samme svar.
      expect(init?.method).toBe("POST");
      expect(url).toContain("/used");
      return ok(samplePayload);
    });
    vi.stubGlobal("fetch", fetchMock);

    renderAt("/forhandsfyll/abc.def");

    await vi.waitFor(() => {
      expect(screen.getByTestId("forhandsfyll-success")).toBeTruthy();
    });
    expect(screen.getByTestId("text-product-name").textContent).toContain("Betakaroten 30");
    const cart = getCart();
    expect(cart.lines.length).toBe(1);
    expect(cart.lines[0].name).toBe("Betakaroten 30");
    expect(cart.lines[0].qty).toBe(1);
    expect(cart.lines[0].unitPriceMinor).toBe(39900);
  });

  it("viser feiltilstand for utgått token", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => fail(410, "expired")));
    renderAt("/forhandsfyll/utgatt");

    await vi.waitFor(() => {
      expect(screen.getByTestId("forhandsfyll-error")).toBeTruthy();
    });
    expect(screen.getByTestId("text-error-message").textContent).toContain("gått ut");
  });

  it("viser feiltilstand for brukt token", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => fail(410, "already_used")));
    renderAt("/forhandsfyll/brukt");

    await vi.waitFor(() => {
      expect(screen.getByTestId("forhandsfyll-error")).toBeTruthy();
    });
    expect(screen.getByTestId("text-error-message").textContent).toContain("allerede brukt");
  });
});
