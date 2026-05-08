// Task #888 — verifiserer at Article fyrer product_click med
// source: article_cta én gang per klikk og ikke ved re-render.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, cleanup, fireEvent } from "@testing-library/react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";

const getArticleMock = vi.fn();
const listProductsMock = vi.fn();
const trackEventMock = vi.fn();

vi.mock("@/lib/sdk", () => ({
  sdk: {
    getArticle: (...args: unknown[]) => getArticleMock(...args),
    listProducts: (...args: unknown[]) => listProductsMock(...args),
    trackEvent: (...args: unknown[]) => trackEventMock(...args),
  },
}));

import Article from "./Article";

const sampleArticle = {
  id: "a1",
  slug: "vaere-pen-i-sommer",
  title: "Vær pen i sommer",
  excerpt: null,
  contentHtml: "<p>Hei</p>",
  publishedAt: "2026-05-01T00:00:00Z",
  featuredImageUrl: null,
  featuredImageAlt: null,
  category: null,
};

const sampleProducts = [
  {
    id: "p1",
    slug: "vare-en",
    name: "Vare én",
    shortDescription: null,
    longDescription: null,
    priceMinor: 12900,
    comparePriceMinor: null,
    currency: "NOK",
    imageUrl: null,
    imageAlt: null,
    inStock: true,
    rating: null,
  },
];

function renderAt(path: string) {
  const { hook } = memoryLocation({ path, static: true });
  return render(
    <Router hook={hook}>
      <Article />
    </Router>,
  );
}

describe("<Article /> — product_click-tracking", () => {
  beforeEach(() => {
    getArticleMock.mockReset();
    listProductsMock.mockReset();
    trackEventMock.mockReset();
    getArticleMock.mockResolvedValue(sampleArticle);
    listProductsMock.mockResolvedValue({ products: sampleProducts, total: 1 });
    trackEventMock.mockResolvedValue({});
  });

  afterEach(() => cleanup());

  it("sender product_click én gang når en CTA klikkes", async () => {
    renderAt("/artikkel/vaere-pen-i-sommer");
    const link = await screen.findByTestId("link-article-product-vare-en");
    fireEvent.click(link);
    await waitFor(() => {
      const clicks = trackEventMock.mock.calls.filter(
        (c) => (c[0] as { eventName: string }).eventName === "product_click",
      );
      expect(clicks).toHaveLength(1);
    });
    const call = trackEventMock.mock.calls.find(
      (c) => (c[0] as { eventName: string }).eventName === "product_click",
    )!;
    expect(call[0]).toMatchObject({
      eventName: "product_click",
      payload: {
        productId: "p1",
        productSlug: "vare-en",
        articleSlug: "vaere-pen-i-sommer",
        source: "article_cta",
      },
    });
  });

  it("re-render uten klikk sender ikke product_click", async () => {
    const { hook } = memoryLocation({ path: "/artikkel/vaere-pen-i-sommer", static: true });
    const { rerender } = render(
      <Router hook={hook}>
        <Article />
      </Router>,
    );
    await screen.findByTestId("link-article-product-vare-en");
    rerender(
      <Router hook={hook}>
        <Article />
      </Router>,
    );
    expect(
      trackEventMock.mock.calls.filter(
        (c) => (c[0] as { eventName: string }).eventName === "product_click",
      ),
    ).toHaveLength(0);
  });
});

// Task #1514 — view_article + view_article_scroll-tracking. Speiler
// `view_item` / `view_item_scroll`-testene i Product.tracking.test.tsx.
describe("<Article /> — view_article + view_article_scroll-tracking (Task #1514)", () => {
  function callsOf(eventName: string) {
    return trackEventMock.mock.calls.filter(
      (c) => (c[0] as { eventName: string }).eventName === eventName,
    );
  }

  function setScroll({
    scrollY,
    innerHeight,
    scrollHeight,
  }: {
    scrollY: number;
    innerHeight: number;
    scrollHeight: number;
  }) {
    Object.defineProperty(window, "scrollY", { value: scrollY, configurable: true });
    Object.defineProperty(window, "innerHeight", { value: innerHeight, configurable: true });
    Object.defineProperty(document.documentElement, "scrollHeight", {
      value: scrollHeight,
      configurable: true,
    });
    Object.defineProperty(document.body, "scrollHeight", {
      value: scrollHeight,
      configurable: true,
    });
  }

  beforeEach(() => {
    getArticleMock.mockReset();
    listProductsMock.mockReset();
    trackEventMock.mockReset();
    getArticleMock.mockResolvedValue(sampleArticle);
    listProductsMock.mockResolvedValue({ products: [], total: 0 });
    trackEventMock.mockResolvedValue({});
    setScroll({ scrollY: 0, innerHeight: 800, scrollHeight: 4000 });
  });

  afterEach(() => {
    cleanup();
    sessionStorage.clear();
  });

  it("sender view_article nøyaktig én gang per Article-mount når artikkelen er lastet", async () => {
    renderAt("/artikkel/vaere-pen-i-sommer");

    await screen.findByTestId("text-article-title");
    await waitFor(() => expect(callsOf("view_article")).toHaveLength(1));

    const event = callsOf("view_article")[0][0] as {
      eventName: string;
      payload: Record<string, unknown>;
    };
    expect(event.eventName).toBe("view_article");
    expect(event.payload).toMatchObject({
      articleId: "a1",
      articleSlug: "vaere-pen-i-sommer",
    });
  });

  it("re-render duplikerer ikke view_article-eventet", async () => {
    const { hook } = memoryLocation({ path: "/artikkel/vaere-pen-i-sommer", static: true });
    const { rerender } = render(
      <Router hook={hook}>
        <Article />
      </Router>,
    );
    await screen.findByTestId("text-article-title");
    await waitFor(() => expect(callsOf("view_article")).toHaveLength(1));

    rerender(
      <Router hook={hook}>
        <Article />
      </Router>,
    );
    rerender(
      <Router hook={hook}>
        <Article />
      </Router>,
    );

    await new Promise((r) => setTimeout(r, 10));
    expect(callsOf("view_article")).toHaveLength(1);
  });

  it("fyrer view_article_scroll på 50 % og deretter 90 %, og hver terskel maksimalt én gang per mount", async () => {
    renderAt("/artikkel/vaere-pen-i-sommer");

    await screen.findByTestId("text-article-title");
    await waitFor(() => expect(callsOf("view_article")).toHaveLength(1));
    expect(callsOf("view_article_scroll")).toHaveLength(0);

    // Scroll til 60 % — 50 %-tersklen skal fyre.
    setScroll({ scrollY: 1600, innerHeight: 800, scrollHeight: 4000 });
    window.dispatchEvent(new Event("scroll"));
    await waitFor(() => expect(callsOf("view_article_scroll")).toHaveLength(1));

    // Flere scroll-events i samme bånd skal IKKE duplisere 50 %-eventet.
    setScroll({ scrollY: 1700, innerHeight: 800, scrollHeight: 4000 });
    window.dispatchEvent(new Event("scroll"));
    await new Promise((r) => setTimeout(r, 5));
    expect(callsOf("view_article_scroll")).toHaveLength(1);

    // Scroll til 95 % — 90 %-tersklen skal fyre.
    setScroll({ scrollY: 3000, innerHeight: 800, scrollHeight: 4000 });
    window.dispatchEvent(new Event("scroll"));
    await waitFor(() => expect(callsOf("view_article_scroll")).toHaveLength(2));

    // Helt til bunns — ingen ny event.
    setScroll({ scrollY: 3200, innerHeight: 800, scrollHeight: 4000 });
    window.dispatchEvent(new Event("scroll"));
    await new Promise((r) => setTimeout(r, 5));
    expect(callsOf("view_article_scroll")).toHaveLength(2);

    const [first, second] = callsOf("view_article_scroll").map((c) => c[0] as {
      eventName: string;
      payload: Record<string, unknown>;
    });
    expect(first.payload).toMatchObject({
      articleId: "a1",
      articleSlug: "vaere-pen-i-sommer",
      threshold: 50,
    });
    expect(second.payload).toMatchObject({ threshold: 90 });
  });

  it("fyrer ikke view_article_scroll når siden er kortere enn viewporten (ingen reell scroll)", async () => {
    setScroll({ scrollY: 0, innerHeight: 1000, scrollHeight: 600 });
    renderAt("/artikkel/vaere-pen-i-sommer");

    await screen.findByTestId("text-article-title");
    await waitFor(() => expect(callsOf("view_article")).toHaveLength(1));

    window.dispatchEvent(new Event("scroll"));
    window.dispatchEvent(new Event("scroll"));
    await new Promise((r) => setTimeout(r, 5));
    expect(callsOf("view_article_scroll")).toHaveLength(0);
  });
});
