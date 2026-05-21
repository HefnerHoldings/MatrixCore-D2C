// Task #3037 — Vitest-dekning for public/sdk/v1/matrixcore-pixel.js.
//
// Pixelen er en IIFE som kjøres i nettleseren med jsdom-simulert window.
// Vi laster scriptet rått fra disk og evaluerer det per test for å
// nullstille buffer/consent/identity-state. Hver test installerer egne
// mocks på window.fetch / navigator.sendBeacon før IIFE-en kjøres.

/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

const PIXEL_SRC = readFileSync(
  path.resolve(__dirname, "../../../public/sdk/v1/matrixcore-pixel.js"),
  "utf8",
);

// Pixelen monkey-patcher history.pushState/replaceState. Vi snapper de
// originale referansene EN gang og restorerer dem mellom tester for å
// unngå at gamle IIFE-closure-er fortsetter å fyre autoPageView.
const ORIGINAL_PUSH_STATE = history.pushState.bind(history);
const ORIGINAL_REPLACE_STATE = history.replaceState.bind(history);
const ORIGINAL_SEND_BEACON = (navigator as any).sendBeacon;

interface PostedEvent {
  url: string;
  body: any;
  via: "beacon" | "fetch";
}

interface LoadOptions {
  front?: string;
  apiBase?: string;
  config?: any;
  configStatus?: number;
  beaconReturns?: boolean | "throw";
}

interface LoadResult {
  posted: PostedEvent[];
  fetchCalls: string[];
  beaconCalls: number;
  configResolved: Promise<void>;
}

function freshDom(): void {
  // Restorer history-funksjonene FØR vi nuker MatrixCORE — ellers blir
  // history.replaceState(...) under fortsatt en monkey-patched versjon
  // som fyrer autoPageView fra forrige test sin IIFE-closure.
  history.pushState = ORIGINAL_PUSH_STATE;
  history.replaceState = ORIGINAL_REPLACE_STATE;
  if (ORIGINAL_SEND_BEACON === undefined) {
    delete (navigator as any).sendBeacon;
  } else {
    (navigator as any).sendBeacon = ORIGINAL_SEND_BEACON;
  }
  document.head.innerHTML = "";
  document.body.innerHTML = "";
  delete (window as any).MatrixCORE;
  delete (window as any).dataLayer;
  delete (window as any).gtag;
  window.localStorage.clear();
  history.replaceState(null, "", "/");
}

async function loadPixel(opts: LoadOptions = {}): Promise<LoadResult> {
  freshDom();

  const script = document.createElement("script");
  script.setAttribute("data-front", opts.front ?? "royal-tan");
  script.setAttribute("data-api-base", opts.apiBase ?? "https://admin.example.no");
  document.head.appendChild(script);

  const posted: PostedEvent[] = [];
  const fetchCalls: string[] = [];
  let beaconCalls = 0;
  let resolveConfig: () => void;
  const configResolved = new Promise<void>((r) => { resolveConfig = r; });

  const cfg = opts.config ?? {
    frontSlug: opts.front ?? "royal-tan",
    trackingMode: "server_only",
    ingestEndpoint: "/api/storefront/v1/tracking/event-ingest",
    anonymousIdCookie: "mc_aid",
    consentPurposes: ["tracking"],
  };

  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : (input as any).url;
    fetchCalls.push(url);
    if (url.includes("/api/storefront/v1/tracking/config")) {
      const status = opts.configStatus ?? 200;
      const body = status === 200 ? JSON.stringify(cfg) : "";
      // Resolve etter at .then(...) på Response har rukket å kjøre.
      queueMicrotask(() => queueMicrotask(() => queueMicrotask(() => resolveConfig())));
      return new Response(body, { status });
    }
    posted.push({ url, body: init?.body ? JSON.parse(String(init.body)) : null, via: "fetch" });
    return new Response(null, { status: 204 });
  });
  (window as any).fetch = fetchMock;
  (globalThis as any).fetch = fetchMock;

  // Default = false slik at events ruter via fetch og kan asserteres synkront.
  // Tester som vil verifisere beacon-stien overrider `beaconReturns`.
  Object.defineProperty(navigator, "sendBeacon", {
    configurable: true,
    writable: true,
    value: vi.fn((_url: string, _blob: Blob) => {
      beaconCalls++;
      if (opts.beaconReturns === "throw") throw new Error("beacon failed");
      return opts.beaconReturns === true ? true : false;
    }),
  });

  // Eval IIFE i window-context. new Function(...) bryter strict-modus
  // isolert, men pixelen har sin egen 'use strict'.
  new Function(PIXEL_SRC).call(window);

  return { posted, fetchCalls, beaconCalls, configResolved };
}

// Vent en mikrotask-/timer-runde slik at fetch().then(...).then(...) i
// pixelen rekker å assigne config og dren-e køen før vi asserter.
async function flush(): Promise<void> {
  await new Promise((r) => setTimeout(r, 0));
  await new Promise((r) => setTimeout(r, 0));
}

beforeEach(() => {
  vi.useRealTimers();
});

afterEach(() => {
  freshDom();
});

describe("matrixcore-pixel — Consent Mode v2 default DENIED", () => {
  it("skriver default-denied til dataLayer før config er hentet", async () => {
    await loadPixel();
    expect(window.dataLayer).toBeDefined();
    const consentCall = (window.dataLayer as any[]).find(
      (args) => args && args[0] === "consent" && args[1] === "default",
    );
    expect(consentCall).toBeDefined();
    expect(consentCall[2]).toMatchObject({
      ad_storage: "denied",
      ad_user_data: "denied",
      ad_personalization: "denied",
      analytics_storage: "denied",
    });
  });

  it("buffrer track-events før consent og forkaster dem ikke", async () => {
    const r = await loadPixel();
    (window as any).MatrixCORE.track("add_to_cart", { sku: "x" });
    await r.configResolved;
    await flush();
    // Selv etter config er hentet skal vi ikke ha sendt — tracking-consent mangler.
    const nonConfigPosts = r.posted.filter((p) => !p.url.includes("/config"));
    expect(nonConfigPosts.length).toBe(0);
  });
});

describe("matrixcore-pixel — drenering ved consent grant", () => {
  it("dren-er bufrede events når consent settes til tracking=true etter config", async () => {
    const r = await loadPixel();
    (window as any).MatrixCORE.track("add_to_cart", { sku: "x" });
    (window as any).MatrixCORE.track("checkout_started", { value: 100 });
    await r.configResolved;
    await flush();
    expect(r.posted.filter((p) => !p.url.includes("/config")).length).toBe(0);

    (window as any).MatrixCORE.consent({ tracking: true });
    await flush();

    const events = r.posted.filter((p) => !p.url.includes("/config"));
    const names = events.map((e) => e.body?.eventName);
    expect(names).toEqual(expect.arrayContaining(["add_to_cart", "checkout_started"]));
    // Drenering skal også ha lagt inn page_view (auto + history-patch) etter config.
    // Vi krever bare at add_to_cart og checkout_started faktisk gikk ut.
  });

  it("oppdaterer dataLayer-consent ved consent()-kall", async () => {
    await loadPixel();
    (window as any).MatrixCORE.consent({ marketing: true, tracking: true, personalization: false });
    const updateCalls = (window.dataLayer as any[]).filter(
      (args) => args && args[0] === "consent" && args[1] === "update",
    );
    expect(updateCalls.length).toBeGreaterThan(0);
    const last = updateCalls[updateCalls.length - 1];
    expect(last[2].ad_storage).toBe("granted");
    expect(last[2].analytics_storage).toBe("granted");
    expect(last[2].ad_personalization).toBe("denied");
  });
});

describe("matrixcore-pixel — tracking-modus", () => {
  it("dual: sender events til server-relay når consent er gitt", async () => {
    const r = await loadPixel({
      config: {
        frontSlug: "royal-tan",
        trackingMode: "dual",
        ingestEndpoint: "/api/storefront/v1/tracking/event-ingest",
        anonymousIdCookie: "mc_aid",
        consentPurposes: ["tracking"],
      },
    });
    await r.configResolved;
    await flush();
    (window as any).MatrixCORE.consent({ tracking: true });
    (window as any).MatrixCORE.track("product_view", { sku: "y" });
    await flush();
    const ev = r.posted.find((p) => p.body?.eventName === "product_view");
    expect(ev).toBeDefined();
    expect(ev!.url).toContain("/api/storefront/v1/tracking/event-ingest");
    expect(ev!.url).toContain("front=royal-tan");
  });

  it("server_only: posts even uten klient-pixels", async () => {
    const r = await loadPixel({
      config: {
        frontSlug: "royal-tan",
        trackingMode: "server_only",
        ingestEndpoint: "/api/storefront/v1/tracking/event-ingest",
        anonymousIdCookie: "mc_aid",
        consentPurposes: ["tracking"],
      },
    });
    await r.configResolved;
    (window as any).MatrixCORE.consent({ tracking: true });
    (window as any).MatrixCORE.track("page_view", { path: "/" });
    await flush();
    const pv = r.posted.filter((p) => p.body?.eventName === "page_view");
    expect(pv.length).toBeGreaterThanOrEqual(1);
  });

  it("legacy: dropper events selv etter consent — server-relay skal ikke kalles", async () => {
    const r = await loadPixel({
      config: {
        frontSlug: "royal-tan",
        trackingMode: "legacy",
        ingestEndpoint: "/api/storefront/v1/tracking/event-ingest",
        anonymousIdCookie: "mc_aid",
        consentPurposes: ["tracking"],
      },
    });
    await r.configResolved;
    await flush();
    (window as any).MatrixCORE.consent({ tracking: true, marketing: true, personalization: true });
    (window as any).MatrixCORE.track("purchase", { value: 99 });
    await flush();
    const relayed = r.posted.filter((p) => !p.url.includes("/config"));
    expect(relayed.length).toBe(0);
  });
});

describe("matrixcore-pixel — sendBeacon fallback", () => {
  it("faller tilbake til fetch når sendBeacon returnerer false", async () => {
    const r = await loadPixel({ beaconReturns: false });
    await flush();
    (window as any).MatrixCORE.consent({ tracking: true });
    (window as any).MatrixCORE.track("add_to_cart", { sku: "z" });
    await flush();
    const ev = r.posted.find((p) => p.body?.eventName === "add_to_cart");
    expect(ev).toBeDefined();
    // Selve fallback-stien: hvis beacon hadde returnert true ville
    // payloaden ikke nådd fetch-mocken i det hele tatt.
    expect(ev!.via).toBe("fetch");
  });

  it("faller tilbake til fetch når sendBeacon kaster", async () => {
    const r = await loadPixel({ beaconReturns: "throw" });
    await flush();
    (window as any).MatrixCORE.consent({ tracking: true });
    (window as any).MatrixCORE.track("add_to_cart", { sku: "z2" });
    await flush();
    const ev = r.posted.find((p) => p.body?.eventName === "add_to_cart");
    expect(ev).toBeDefined();
    expect(ev!.via).toBe("fetch");
  });
});

describe("matrixcore-pixel — identify-mapping", () => {
  it("flytter customerId/email/phone inn i påfølgende event-payload", async () => {
    const r = await loadPixel();
    await r.configResolved;
    (window as any).MatrixCORE.identify({
      customerId: "cust-1",
      email: "kunde@example.no",
      phone: "+4798765432",
    });
    (window as any).MatrixCORE.consent({ tracking: true });
    (window as any).MatrixCORE.track("page_view", { path: "/x" });
    await flush();
    const ev = r.posted.find((p) => p.body?.eventName === "page_view");
    expect(ev).toBeDefined();
    expect(ev!.body.customerId).toBe("cust-1");
    expect(ev!.body.payload.email).toBe("kunde@example.no");
    expect(ev!.body.payload.phone).toBe("+4798765432");
    expect(typeof ev!.body.payload.anonymousId).toBe("string");
    expect(ev!.body.payload.anonymousId.length).toBeGreaterThan(0);
  });

  it("ignorerer ikke-objekt input til identify uten å kaste", async () => {
    const r = await loadPixel();
    await r.configResolved;
    expect(() => (window as any).MatrixCORE.identify(null)).not.toThrow();
    expect(() => (window as any).MatrixCORE.identify("hei")).not.toThrow();
    (window as any).MatrixCORE.consent({ tracking: true });
    (window as any).MatrixCORE.track("page_view", {});
    await flush();
    const ev = r.posted.find((p) => p.body?.eventName === "page_view");
    expect(ev!.body.customerId).toBeNull();
  });

  it("CustomEvent matrixcore:track rutes inn i samme pipeline", async () => {
    const r = await loadPixel();
    await r.configResolved;
    (window as any).MatrixCORE.consent({ tracking: true });
    document.dispatchEvent(new CustomEvent("matrixcore:track", {
      detail: { name: "review_submitted", payload: { score: 5 } },
    }));
    await flush();
    const ev = r.posted.find((p) => p.body?.eventName === "review_submitted");
    expect(ev).toBeDefined();
    expect(ev!.body.payload.score).toBe(5);
  });
});
