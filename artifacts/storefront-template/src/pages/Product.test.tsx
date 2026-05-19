import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, cleanup, fireEvent } from "@testing-library/react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { FeatureDisabledError } from "@matrixcore/storefront-sdk";

const getProductMock = vi.fn();
const listReviewsMock = vi.fn();
const getCapabilitiesMock = vi.fn();
const listBundlesMock = vi.fn();

vi.mock("@/lib/sdk", () => ({
  sdk: {
    getProduct: (...args: unknown[]) => getProductMock(...args),
    listReviews: (...args: unknown[]) => listReviewsMock(...args),
    listVideoReviews: () => Promise.resolve({ reviews: [], total: 0 }),
    getCapabilities: (...args: unknown[]) => getCapabilitiesMock(...args),
    listBundles: (...args: unknown[]) => listBundlesMock(...args),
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

function renderAt(path: string) {
  const { hook } = memoryLocation({ path, static: true });
  return render(
    <Router hook={hook}>
      <Product />
    </Router>,
  );
}

describe("<Product /> — feature_disabled-banner", () => {
  beforeEach(() => {
    getProductMock.mockReset();
    listReviewsMock.mockReset();
    getCapabilitiesMock.mockReset();
    listBundlesMock.mockReset();
    listBundlesMock.mockResolvedValue({ bundles: [] });
    getCapabilitiesMock.mockResolvedValue({
      frontId: "f1",
      frontSlug: "demo-front",
      features: {},
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("viser banner-reviews-disabled når sdk.listReviews kaster FeatureDisabledError('reviews')", async () => {
    getProductMock.mockResolvedValue(sampleProduct);
    listReviewsMock.mockRejectedValue(
      new FeatureDisabledError("reviews", "demo-front", "Av"),
    );

    renderAt("/produkt/test-vare");

    expect(
      await screen.findByTestId("banner-reviews-disabled"),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("text-reviews-empty")).not.toBeInTheDocument();
    expect(screen.queryByTestId("list-reviews")).not.toBeInTheDocument();
  });

  it("viser banner også når feilen er et plain object (cross-bundle)", async () => {
    getProductMock.mockResolvedValue(sampleProduct);
    listReviewsMock.mockRejectedValue({
      name: "FeatureDisabledError",
      feature: "reviews",
      front: "demo-front",
      message: "Av",
    });

    renderAt("/produkt/test-vare");

    expect(
      await screen.findByTestId("banner-reviews-disabled"),
    ).toBeInTheDocument();
  });

  it("viser ikke banneret når feature_disabled gjelder en annen feature", async () => {
    getProductMock.mockResolvedValue(sampleProduct);
    listReviewsMock.mockRejectedValue(
      new FeatureDisabledError("checkout", "demo-front"),
    );

    renderAt("/produkt/test-vare");

    await screen.findByTestId("text-product-name");
    await waitFor(() => expect(listReviewsMock).toHaveBeenCalled());
    expect(
      screen.queryByTestId("banner-reviews-disabled"),
    ).not.toBeInTheDocument();
  });

  it("viser tom-liste-tekst (ikke banner) når sdk.listReviews lykkes med tom liste", async () => {
    getProductMock.mockResolvedValue(sampleProduct);
    listReviewsMock.mockResolvedValue({ reviews: [] });

    renderAt("/produkt/test-vare");

    expect(await screen.findByTestId("text-reviews-empty")).toBeInTheDocument();
    expect(
      screen.queryByTestId("banner-reviews-disabled"),
    ).not.toBeInTheDocument();
  });

  it("viser banner-reviews-disabled i admin-preview når caps.features.reviews=false (uten å vente på listReviews)", async () => {
    // Task #591 — pilot-redaktører skal se banneret upfront, basert
    // på capabilities-svaret, ikke kun etter at listReviews avvises.
    const w = window as unknown as { __MATRIXCORE__?: { adminPreview?: boolean } };
    w.__MATRIXCORE__ = { adminPreview: true };
    try {
      getProductMock.mockResolvedValue(sampleProduct);
      // listReviews kan godt lykkes — banneret skal likevel komme
      // fra capabilities i admin-preview.
      listReviewsMock.mockResolvedValue({ reviews: [] });
      getCapabilitiesMock.mockResolvedValue({
        frontId: "f1",
        frontSlug: "demo-front",
        features: { reviews: false },
      });

      renderAt("/produkt/test-vare");

      expect(
        await screen.findByTestId("banner-reviews-disabled"),
      ).toBeInTheDocument();
    } finally {
      delete w.__MATRIXCORE__;
    }
  });

  it("viser ikke banneret i live storefront (adminPreview=false) selv om caps.features.reviews=false", async () => {
    getProductMock.mockResolvedValue(sampleProduct);
    listReviewsMock.mockResolvedValue({ reviews: [] });
    getCapabilitiesMock.mockResolvedValue({
      frontId: "f1",
      frontSlug: "demo-front",
      features: { reviews: false },
    });

    renderAt("/produkt/test-vare");

    expect(await screen.findByTestId("text-reviews-empty")).toBeInTheDocument();
    expect(
      screen.queryByTestId("banner-reviews-disabled"),
    ).not.toBeInTheDocument();
  });
});

// Task #899 — produktgalleri.
describe("<Product /> — galleri", () => {
  beforeEach(() => {
    getProductMock.mockReset();
    listReviewsMock.mockReset();
    getCapabilitiesMock.mockReset();
    listBundlesMock.mockReset();
    listBundlesMock.mockResolvedValue({ bundles: [] });
    listReviewsMock.mockResolvedValue({ reviews: [] });
    getCapabilitiesMock.mockResolvedValue({
      frontId: "f1",
      frontSlug: "demo-front",
      features: {},
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("rendrer thumbnail-stripe når produktet har flere bilder, og bytter hovedbilde ved klikk", async () => {
    const productWithGallery = {
      ...sampleProduct,
      imageUrl: "https://cdn.test/img-1.jpg",
      imageAlt: "Front",
      gallery: [
        { url: "https://cdn.test/img-1.jpg", alt: "Front" },
        { url: "https://cdn.test/img-2.jpg", alt: "Bak" },
        { url: "https://cdn.test/img-3.jpg", alt: null },
      ],
    };
    getProductMock.mockResolvedValue(productWithGallery);

    renderAt("/produkt/test-vare");

    const main = (await screen.findByTestId("img-product-test-vare")) as HTMLImageElement;
    expect(main.src).toBe("https://cdn.test/img-1.jpg");
    const thumbs = await screen.findByTestId("thumbs-product-test-vare");
    expect(thumbs.querySelectorAll("button").length).toBe(3);

    fireEvent.click(screen.getByTestId("button-thumb-test-vare-1"));

    await waitFor(() => {
      const updated = screen.getByTestId("img-product-test-vare") as HTMLImageElement;
      expect(updated.src).toBe("https://cdn.test/img-2.jpg");
    });
  });

  it("rendrer ikke thumbnail-stripe når produktet bare har ett bilde", async () => {
    const productWithSingleImage = {
      ...sampleProduct,
      imageUrl: "https://cdn.test/img-only.jpg",
      imageAlt: "Sol",
      gallery: [{ url: "https://cdn.test/img-only.jpg", alt: "Sol" }],
    };
    getProductMock.mockResolvedValue(productWithSingleImage);

    renderAt("/produkt/test-vare");

    await screen.findByTestId("img-product-test-vare");
    expect(
      screen.queryByTestId("thumbs-product-test-vare"),
    ).not.toBeInTheDocument();
  });

  it("faller tilbake til imageUrl når galleriet mangler (eldre data)", async () => {
    const legacyProduct = {
      ...sampleProduct,
      imageUrl: "https://cdn.test/legacy.jpg",
      imageAlt: "Legacy",
    };
    getProductMock.mockResolvedValue(legacyProduct);

    renderAt("/produkt/test-vare");

    const main = (await screen.findByTestId("img-product-test-vare")) as HTMLImageElement;
    expect(main.src).toBe("https://cdn.test/legacy.jpg");
    expect(
      screen.queryByTestId("thumbs-product-test-vare"),
    ).not.toBeInTheDocument();
  });

  // Task #1431 — verifiserer at galleriet rendrer riktig element-type
  // for video/spin360, og at thumbs-stripen får ▶-overlay og 360°-badge.
  // En regresjon der vi falt tilbake til <img> for video, eller mistet
  // badge-en, ble tidligere ikke fanget av eksisterende tester.
  it("rendrer <video> for kind=\"video\" og spin360-container for kind=\"spin360\", med ▶-overlay og 360°-badge i thumbs", async () => {
    const productWithMixedMedia = {
      ...sampleProduct,
      imageUrl: "https://cdn.test/img-1.jpg",
      imageAlt: "Front",
      gallery: [
        { url: "https://cdn.test/img-1.jpg", alt: "Front", kind: "image" as const, posterUrl: null },
        { url: "https://cdn.test/clip.mp4", alt: "Klipp", kind: "video" as const, posterUrl: "https://cdn.test/clip-poster.jpg" },
        { url: "https://cdn.test/spin.jpg", alt: "Spin", kind: "spin360" as const, posterUrl: "https://cdn.test/spin-poster.jpg", frameCount: 36 },
      ],
    };
    getProductMock.mockResolvedValue(productWithMixedMedia);

    renderAt("/produkt/test-vare");

    // Default-aktivt media er bilde — bytt til video-thumb (idx=1).
    await screen.findByTestId("thumbs-product-test-vare");

    // ▶-overlay på video-thumb og 360°-badge på spin360-thumb.
    expect(screen.getByTestId("badge-video-test-vare-1")).toBeInTheDocument();
    expect(screen.getByTestId("badge-spin360-test-vare-2")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("button-thumb-test-vare-1"));
    await waitFor(() => {
      const video = screen.getByTestId("video-product-test-vare") as HTMLVideoElement;
      expect(video.tagName).toBe("VIDEO");
      expect(video.getAttribute("poster")).toBe("https://cdn.test/clip-poster.jpg");
    });
    // <img> fallback skal ikke lenger være på scenen for video-kind.
    expect(screen.queryByTestId("img-product-test-vare")).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId("button-thumb-test-vare-2"));
    await waitFor(() => {
      expect(screen.getByTestId("spin360-product-test-vare")).toBeInTheDocument();
    });
    expect(screen.queryByTestId("video-product-test-vare")).not.toBeInTheDocument();
    expect(screen.queryByTestId("img-product-test-vare")).not.toBeInTheDocument();
  });
});

// Task #971 — abonnement-vs-engangs-veksler.
describe("<Product /> — abonnement-vs-engangs-veksler", () => {
  beforeEach(() => {
    getProductMock.mockReset();
    listReviewsMock.mockReset();
    getCapabilitiesMock.mockReset();
    listBundlesMock.mockReset();
    listBundlesMock.mockResolvedValue({ bundles: [] });
    listReviewsMock.mockResolvedValue({ reviews: [] });
    getCapabilitiesMock.mockResolvedValue({
      frontId: "f1",
      frontSlug: "demo-front",
      features: {},
    });
    sessionStorage.clear();
    getProductMock.mockResolvedValue(sampleProduct);
  });

  afterEach(() => {
    cleanup();
    sessionStorage.clear();
  });

  it("viser velger og legger en abonnements-linje (isSubscription=true) i kurven når kunden velger Abonnement", async () => {
    renderAt("/produkt/test-vare");

    await screen.findByTestId("button-add-to-cart");
    expect(screen.getByTestId("radiogroup-purchase-type")).toBeInTheDocument();
    expect(screen.getByTestId("option-purchase-one_time")).toBeInTheDocument();
    expect(screen.getByTestId("option-purchase-subscription")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("radio-purchase-subscription"));
    fireEvent.click(screen.getByTestId("button-add-to-cart"));

    const raw = sessionStorage.getItem("mc_cart_pending");
    expect(raw).not.toBeNull();
    const lines = JSON.parse(raw as string);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      productId: "p1",
      qty: 1,
      isSubscription: true,
    });
  });

  it("legger en engangs-linje i kurven (uten isSubscription-flagg) når kunden ikke endrer valget", async () => {
    renderAt("/produkt/test-vare");

    fireEvent.click(await screen.findByTestId("button-add-to-cart"));

    const lines = JSON.parse(
      sessionStorage.getItem("mc_cart_pending") as string,
    );
    expect(lines).toHaveLength(1);
    expect(lines[0].productId).toBe("p1");
    expect(lines[0].isSubscription).toBeUndefined();
  });

  // Task #1622 — Når server eksponerer en abonnement-rabatt skal vi
  // vise "Abonner og spar X%" + ny pris rett i radio-knappen, slik at
  // verdiproposisjonen er synlig før kunden bytter valg.
  it("viser 'Abonner og spar X%' + ny pris når produktet har subscription.discountPercent", async () => {
    getProductMock.mockResolvedValue({
      ...sampleProduct,
      priceMinor: 49900,
      subscription: { discountPercent: 15, cadenceLabel: "hver måned" },
    });

    renderAt("/produkt/test-vare");

    const label = await screen.findByTestId("text-purchase-subscription-label");
    expect(label.textContent).toBe("Abonner og spar 15%");
    expect(
      screen.getByTestId("badge-purchase-subscription-discount").textContent,
    ).toBe("-15%");
    const sub = screen.getByTestId("text-purchase-subscription-sublabel");
    // 49900 minor * (1 - 0.15) = 42415 → "424 kr" (NOK, ingen desimaler i default-format)
    expect(sub.textContent).toContain("424");
    expect(sub.textContent).toContain("hver måned");
  });

  // Task #1622 — Når server returnerer null/0 for rabatten skal vi
  // beholde gammel "Abonnement"-tekst (ingen badge, ingen under-tekst).
  it("faller tilbake til 'Abonnement' når subscription-rabatten mangler", async () => {
    getProductMock.mockResolvedValue({
      ...sampleProduct,
      subscription: null,
    });

    renderAt("/produkt/test-vare");

    const label = await screen.findByTestId("text-purchase-subscription-label");
    expect(label.textContent).toBe("Abonnement");
    expect(
      screen.queryByTestId("badge-purchase-subscription-discount"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId("text-purchase-subscription-sublabel"),
    ).not.toBeInTheDocument();
  });

  // Task #1623 — intervall-velger (4/6/8 uker) vises kun når kunden
  // har valgt "Abonnement" og defaulter til 4 uker.
  it("viser intervall-velger med default 4 uker når Abonnement velges", async () => {
    renderAt("/produkt/test-vare");

    await screen.findByTestId("button-add-to-cart");
    expect(
      screen.queryByTestId("subscription-interval-block"),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId("radio-purchase-subscription"));

    expect(
      screen.getByTestId("subscription-interval-block"),
    ).toBeInTheDocument();
    expect(
      (screen.getByTestId("radio-subscription-interval-4") as HTMLInputElement)
        .checked,
    ).toBe(true);
    expect(
      (screen.getByTestId("radio-subscription-interval-6") as HTMLInputElement)
        .checked,
    ).toBe(false);
    expect(
      (screen.getByTestId("radio-subscription-interval-8") as HTMLInputElement)
        .checked,
    ).toBe(false);

    fireEvent.click(screen.getByTestId("button-add-to-cart"));

    const lines = JSON.parse(
      sessionStorage.getItem("mc_cart_pending") as string,
    );
    expect(lines[0]).toMatchObject({
      productId: "p1",
      isSubscription: true,
      subscriptionIntervalWeeks: 4,
    });
  });

  it("lagrer valgt intervall (6 uker) på kurv-linjen", async () => {
    renderAt("/produkt/test-vare");

    await screen.findByTestId("button-add-to-cart");
    fireEvent.click(screen.getByTestId("radio-purchase-subscription"));
    fireEvent.click(screen.getByTestId("radio-subscription-interval-6"));
    fireEvent.click(screen.getByTestId("button-add-to-cart"));

    const lines = JSON.parse(
      sessionStorage.getItem("mc_cart_pending") as string,
    );
    expect(lines[0].subscriptionIntervalWeeks).toBe(6);
  });

  it("lagrer valgt intervall (8 uker) på kurv-linjen", async () => {
    renderAt("/produkt/test-vare");

    await screen.findByTestId("button-add-to-cart");
    fireEvent.click(screen.getByTestId("radio-purchase-subscription"));
    fireEvent.click(screen.getByTestId("radio-subscription-interval-8"));
    fireEvent.click(screen.getByTestId("button-add-to-cart"));

    const lines = JSON.parse(
      sessionStorage.getItem("mc_cart_pending") as string,
    );
    expect(lines[0].subscriptionIntervalWeeks).toBe(8);
  });

  it("skjuler intervall-velgeren igjen når kunden bytter tilbake til engangskjøp", async () => {
    renderAt("/produkt/test-vare");

    await screen.findByTestId("button-add-to-cart");
    fireEvent.click(screen.getByTestId("radio-purchase-subscription"));
    expect(
      screen.getByTestId("subscription-interval-block"),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("radio-purchase-one_time"));
    expect(
      screen.queryByTestId("subscription-interval-block"),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId("button-add-to-cart"));
    const lines = JSON.parse(
      sessionStorage.getItem("mc_cart_pending") as string,
    );
    expect(lines[0].isSubscription).toBeUndefined();
    expect(lines[0].subscriptionIntervalWeeks).toBeUndefined();
  });

  it("skjuler abonnements-velgeren når fronten har slått av subscriptions-featuren", async () => {
    getCapabilitiesMock.mockResolvedValue({
      frontId: "f1",
      frontSlug: "demo-front",
      features: { subscriptions: false },
    });

    renderAt("/produkt/test-vare");

    await screen.findByTestId("button-add-to-cart");
    await waitFor(() => expect(getCapabilitiesMock).toHaveBeenCalled());
    expect(
      screen.queryByTestId("radiogroup-purchase-type"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId("option-purchase-subscription"),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId("button-add-to-cart"));
    const lines = JSON.parse(
      sessionStorage.getItem("mc_cart_pending") as string,
    );
    expect(lines[0].isSubscription).toBeUndefined();
  });
});
