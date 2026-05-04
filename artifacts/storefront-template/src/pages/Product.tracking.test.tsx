// Task #586 — verifiserer at Product-siden sender `add_to_cart`-events
// for både try-on-flyten og bundle-flyten, og at re-render ikke duplikerer
// kallene.
//
// Task #887 — verifiserer i tillegg at `view_item` fyrer én gang per
// produkt-side-mount så snart produktet er lastet, og at re-render ikke
// duplikerer eventet.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, cleanup, fireEvent } from "@testing-library/react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";

const getProductMock = vi.fn();
const listReviewsMock = vi.fn();
const getCapabilitiesMock = vi.fn();
const listBundlesMock = vi.fn();
const trackEventMock = vi.fn();

vi.mock("@/lib/sdk", () => ({
  sdk: {
    getProduct: (...args: unknown[]) => getProductMock(...args),
    listReviews: (...args: unknown[]) => listReviewsMock(...args),
    getCapabilities: (...args: unknown[]) => getCapabilitiesMock(...args),
    listBundles: (...args: unknown[]) => listBundlesMock(...args),
    trackEvent: (...args: unknown[]) => trackEventMock(...args),
  },
}));

import Product from "./Product";

const sampleProduct = {
  id: "p1",
  slug: "test-vare",
  name: "Test-vare",
  shortDescription: "Kort beskrivelse",
  longDescription: "Lang beskrivelse",
  priceMinor: 12900,
  currency: "NOK",
  images: [],
  inStock: true,
};

const sampleBundle = {
  id: "b1",
  bundleSku: "BUNDLE-1",
  name: "Bundle én",
  description: null,
  bundlePriceMinor: 19900,
  components: [
    { componentSku: "SKU-A", quantity: 1, name: "Vare A", unitPriceMinor: 12900 },
    { componentSku: "SKU-B", quantity: 1, name: "Vare B", unitPriceMinor: 9900 },
  ],
};

function callsOf(eventName: string) {
  return trackEventMock.mock.calls.filter(
    (c) => (c[0] as { eventName: string }).eventName === eventName,
  );
}

function renderAt(path: string) {
  const { hook } = memoryLocation({ path, static: true });
  return render(
    <Router hook={hook}>
      <Product />
    </Router>,
  );
}

describe("<Product /> — add_to_cart-tracking", () => {
  beforeEach(() => {
    getProductMock.mockReset();
    listReviewsMock.mockReset();
    getCapabilitiesMock.mockReset();
    listBundlesMock.mockReset();
    trackEventMock.mockReset();
    trackEventMock.mockResolvedValue({});
    listReviewsMock.mockResolvedValue({ reviews: [] });
    getCapabilitiesMock.mockResolvedValue({
      frontId: "f1",
      frontSlug: "demo-front",
      features: {},
    });
  });

  afterEach(() => {
    cleanup();
    sessionStorage.clear();
  });

  it("sender add_to_cart én gang når brukeren legger en bundle i kurven", async () => {
    getProductMock.mockResolvedValue(sampleProduct);
    listBundlesMock.mockResolvedValue({ bundles: [sampleBundle] });

    renderAt("/produkt/test-vare");

    const btn = await screen.findByTestId("button-add-bundle-BUNDLE-1");
    fireEvent.click(btn);

    await waitFor(() => expect(callsOf("add_to_cart")).toHaveLength(1));
    const event = callsOf("add_to_cart")[0][0] as {
      eventName: string;
      valueMinor: number;
      payload: Record<string, unknown>;
    };
    expect(event.eventName).toBe("add_to_cart");
    expect(event.valueMinor).toBe(19900);
    expect(event.payload).toMatchObject({
      productId: "p1",
      bundleId: "b1",
      bundleSku: "BUNDLE-1",
      source: "bundle",
      componentCount: 2,
    });
  });

  it("sender ikke nytt add_to_cart ved re-render uten klikk", async () => {
    getProductMock.mockResolvedValue(sampleProduct);
    listBundlesMock.mockResolvedValue({ bundles: [sampleBundle] });

    const { rerender } = renderAt("/produkt/test-vare");

    await screen.findByTestId("text-product-name");
    // Re-render flere ganger uten å klikke knappen.
    const { hook } = memoryLocation({ path: "/produkt/test-vare", static: true });
    rerender(
      <Router hook={hook}>
        <Product />
      </Router>,
    );
    rerender(
      <Router hook={hook}>
        <Product />
      </Router>,
    );

    expect(callsOf("add_to_cart")).toHaveLength(0);
  });

  it("sender én add_to_cart per klikk (to klikk = to events)", async () => {
    getProductMock.mockResolvedValue(sampleProduct);
    listBundlesMock.mockResolvedValue({ bundles: [sampleBundle] });

    renderAt("/produkt/test-vare");

    const btn = await screen.findByTestId("button-add-bundle-BUNDLE-1");
    fireEvent.click(btn);
    fireEvent.click(btn);

    await waitFor(() => expect(callsOf("add_to_cart")).toHaveLength(2));
    expect(callsOf("add_to_cart")[0][0]).toMatchObject({ eventName: "add_to_cart" });
    expect(callsOf("add_to_cart")[1][0]).toMatchObject({ eventName: "add_to_cart" });
  });
});

describe("<Product /> — view_item-tracking (Task #887)", () => {
  beforeEach(() => {
    getProductMock.mockReset();
    listReviewsMock.mockReset();
    getCapabilitiesMock.mockReset();
    listBundlesMock.mockReset();
    trackEventMock.mockReset();
    trackEventMock.mockResolvedValue({});
    listReviewsMock.mockResolvedValue({ reviews: [] });
    listBundlesMock.mockResolvedValue({ bundles: [] });
    getCapabilitiesMock.mockResolvedValue({
      frontId: "f1",
      frontSlug: "demo-front",
      features: {},
    });
  });

  afterEach(() => {
    cleanup();
    sessionStorage.clear();
  });

  it("sender view_item nøyaktig én gang per Product-mount når produktet er lastet", async () => {
    getProductMock.mockResolvedValue(sampleProduct);

    renderAt("/produkt/test-vare");

    await screen.findByTestId("text-product-name");
    await waitFor(() => expect(callsOf("view_item")).toHaveLength(1));

    const event = callsOf("view_item")[0][0] as {
      eventName: string;
      valueMinor: number;
      currency: string;
      payload: Record<string, unknown>;
    };
    expect(event).toMatchObject({
      eventName: "view_item",
      valueMinor: 12900,
      currency: "NOK",
    });
    expect(event.payload).toMatchObject({
      productId: "p1",
      productSlug: "test-vare",
    });
  });

  it("re-render duplikerer ikke view_item-eventet", async () => {
    getProductMock.mockResolvedValue(sampleProduct);

    const { hook } = memoryLocation({ path: "/produkt/test-vare", static: true });
    const { rerender } = render(
      <Router hook={hook}>
        <Product />
      </Router>,
    );

    await screen.findByTestId("text-product-name");
    await waitFor(() => expect(callsOf("view_item")).toHaveLength(1));

    rerender(
      <Router hook={hook}>
        <Product />
      </Router>,
    );
    rerender(
      <Router hook={hook}>
        <Product />
      </Router>,
    );

    // Gi useEffect-ene en sjanse til å kjøre på nytt — view_item skal
    // fortsatt kun ha blitt sendt én gang.
    await new Promise((r) => setTimeout(r, 10));
    expect(callsOf("view_item")).toHaveLength(1);
  });

  it("sender ikke view_item før produktet er lastet (mens fetch er pending)", async () => {
    let resolveProduct: ((p: typeof sampleProduct) => void) | null = null;
    getProductMock.mockReturnValue(
      new Promise<typeof sampleProduct>((resolve) => {
        resolveProduct = resolve;
      }),
    );

    renderAt("/produkt/test-vare");

    await screen.findByTestId("text-product-loading");
    expect(callsOf("view_item")).toHaveLength(0);

    resolveProduct!(sampleProduct);
    await screen.findByTestId("text-product-name");
    await waitFor(() => expect(callsOf("view_item")).toHaveLength(1));
  });

  it("ved navigasjon til ny produkt-slug fyrer view_item på nytt med ny payload — aldri med utdatert produkt", async () => {
    const otherProduct = {
      ...sampleProduct,
      id: "p2",
      slug: "annen-vare",
      name: "Annen vare",
      priceMinor: 24900,
    };
    // Returner riktig produkt basert på slug-parameteret. Slik kan vi
    // simulere at samme Product-komponent re-bruker mount når wouter
    // bytter route-param fra "test-vare" til "annen-vare".
    getProductMock.mockImplementation((slug: string) =>
      Promise.resolve(slug === "annen-vare" ? otherProduct : sampleProduct),
    );

    const { hook, navigate } = memoryLocation({ path: "/produkt/test-vare" });
    render(
      <Router hook={hook}>
        <Product />
      </Router>,
    );

    await screen.findByTestId("text-product-name");
    await waitFor(() => expect(callsOf("view_item")).toHaveLength(1));
    expect((callsOf("view_item")[0][0] as { payload: { productSlug: string } }).payload.productSlug)
      .toBe("test-vare");

    // Naviger til et annet produkt — samme komponent-instans, ny slug.
    navigate("/produkt/annen-vare");

    await waitFor(() =>
      expect(screen.getByTestId("text-product-name").textContent).toBe("Annen vare"),
    );
    await waitFor(() => expect(callsOf("view_item")).toHaveLength(2));

    const secondCall = callsOf("view_item")[1][0] as {
      valueMinor: number;
      payload: { productId: string; productSlug: string };
    };
    expect(secondCall.payload).toMatchObject({
      productId: "p2",
      productSlug: "annen-vare",
    });
    expect(secondCall.valueMinor).toBe(24900);

    // Ingen view_item-kall skal noensinne ha hatt en payload som
    // blander ny slug med gammelt produkt (eller omvendt).
    for (const [event] of callsOf("view_item")) {
      const e = event as { payload: { productId: string; productSlug: string } };
      if (e.payload.productSlug === "test-vare") expect(e.payload.productId).toBe("p1");
      if (e.payload.productSlug === "annen-vare") expect(e.payload.productId).toBe("p2");
    }
  });

  it("respekterer tracking_pixels-feature-gaten i useTracking (no-op videre kall)", async () => {
    getProductMock.mockResolvedValue(sampleProduct);
    // Første track-kall (view_item) feiler med FeatureDisabledError, og
    // useTracking skal låse hooken så ingen videre kall sendes — men
    // trackEvent vil fortsatt bli kalt nøyaktig én gang for view_item.
    trackEventMock.mockReset();
    trackEventMock.mockRejectedValueOnce({
      name: "FeatureDisabledError",
      feature: "tracking_pixels",
    });

    renderAt("/produkt/test-vare");

    await waitFor(() => expect(trackEventMock).toHaveBeenCalledTimes(1));
    expect(callsOf("view_item")).toHaveLength(1);
  });
});
