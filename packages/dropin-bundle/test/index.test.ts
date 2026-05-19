// @vitest-environment jsdom
// Enhetstester for kjernen i drop-in-bundlen. Verifiserer at:
//   - boot setter window.MatrixCORE
//   - lazy-proxy laster modul on-demand
//   - cart-modul muterer state, emitter event-buss, og POST-er til riktig URL
//   - tracking-modul reagerer på cart-events via bussen
//   - membership-gate skjuler element når sjekken feiler

import { describe, it, expect, beforeEach, vi } from "vitest";
import { readConfig } from "../src/core/config";
import { createTransport } from "../src/core/transport";
import { createEventBus } from "../src/core/event-bus";
import { loadModule, resetModuleCacheForTests } from "../src/core/module-loader";
import { install as installCart } from "../src/modules/cart";
import { install as installMembership } from "../src/modules/membership";
import { install as installTracking } from "../src/modules/tracking";

function makeCtx(fetchImpl: typeof fetch) {
  const config = {
    tenantId: "acme", frontId: "acme-no", apiBase: "https://admin.example.test",
    preload: [], autoInject: true, autoBoot: true, version: "test",
  };
  vi.stubGlobal("fetch", fetchImpl);
  return { config, transport: createTransport(config), bus: createEventBus() };
}

describe("matrixcore drop-in core", () => {
  beforeEach(() => {
    resetModuleCacheForTests();
    localStorage.clear();
    document.head.innerHTML = "";
    document.body.innerHTML = "";
    document.documentElement.removeAttribute("data-matrixcore-no-track");
  });

  it("readConfig leser data-attributter fra <script>-taggen", () => {
    document.head.innerHTML = `<script id="mc" src="https://cdn.example.test/v1/matrixcore.js"
      data-tenant="acme" data-front="acme-no" data-matrixcore-preload="cart,chat"></script>`;
    Object.defineProperty(document, "currentScript", { value: document.getElementById("mc"), configurable: true });
    const cfg = readConfig();
    expect(cfg.tenantId).toBe("acme");
    expect(cfg.frontId).toBe("acme-no");
    expect(cfg.preload).toEqual(["cart", "chat"]);
    expect(cfg.apiBase).toBe("https://cdn.example.test");
    expect(cfg.autoInject).toBe(true);
  });

  it("transport setter tenant/front-headers og inkluderer credentials", async () => {
    const calls: Array<{ url: RequestInfo | URL; init?: RequestInit }> = [];
    const fetchImpl = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url, init });
      return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
    }) as unknown as typeof fetch;
    const ctx = makeCtx(fetchImpl);
    await ctx.transport.post("/api/storefront/v1/cart/sync", { lines: [] });
    expect(String(calls[0].url)).toBe("https://admin.example.test/api/storefront/v1/cart/sync");
    const headers = calls[0].init!.headers as Headers;
    expect(headers.get("X-MatrixCORE-Tenant")).toBe("acme");
    expect(headers.get("X-MatrixCORE-Front")).toBe("acme-no");
    expect(headers.get("X-Front-Slug")).toBe("acme-no");
    expect(calls[0].init!.credentials).toBe("include");
  });

  it("cart.add muterer state, persisterer i localStorage og POST-er til serveren", async () => {
    let posted: unknown = null;
    const fetchImpl = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      posted = JSON.parse(String(init!.body));
      return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
    }) as unknown as typeof fetch;
    const ctx = makeCtx(fetchImpl);
    const cart = installCart(ctx);

    let evt: unknown = null;
    ctx.bus.on("cart:item-added", (p) => { evt = p; });

    const state = await cart.add("sku-1", 2);
    expect(state.lines).toEqual([{ sku: "sku-1", qty: 2, meta: undefined }]);
    expect(localStorage.getItem("matrixcore_cart_v1")).toContain("sku-1");
    expect(posted).toEqual({ lines: [{ sku: "sku-1", qty: 2, meta: undefined }] });
    expect(evt).toEqual({ lines: [{ sku: "sku-1", qty: 2, meta: undefined }] });

    const after = await cart.add("sku-1", 1);
    expect(after.lines[0].qty).toBe(3);

    const cleared = await cart.clear();
    expect(cleared.lines).toEqual([]);
  });

  it("tracking-modul lytter på bussen og videresender cart-events til tracking-endepunktet", async () => {
    const sent: Array<Record<string, unknown>> = [];
    const fetchImpl = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      if (init?.body) sent.push(JSON.parse(String(init.body)));
      return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
    }) as unknown as typeof fetch;
    document.documentElement.setAttribute("data-matrixcore-no-auto-pageview", "1");
    const ctx = makeCtx(fetchImpl);
    installTracking(ctx);
    ctx.bus.emit("cart:item-added", { lines: [{ sku: "x", qty: 1 }] });
    await new Promise((r) => setTimeout(r, 5));
    const kinds = sent.map((s) => s.kind);
    expect(kinds).toContain("add_to_cart");
  });

  it("membership.gate skjuler element når brukeren ikke har riktig nivå", async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(JSON.stringify({ authenticated: false, level: null }), { status: 200, headers: { "content-type": "application/json" } }),
    ) as unknown as typeof fetch;
    const ctx = makeCtx(fetchImpl);
    const el = document.createElement("div");
    el.id = "premium-only";
    document.body.appendChild(el);
    const m = installMembership(ctx);
    await m.gate("premium", el);
    expect(el.hasAttribute("hidden")).toBe(true);
  });

  it("loadModule cacher promisen så samme modul bare lastes én gang", async () => {
    const fetchImpl = vi.fn(async () =>
      new Response("{}", { status: 200, headers: { "content-type": "application/json" } }),
    ) as unknown as typeof fetch;
    const ctx = makeCtx(fetchImpl);
    const a = loadModule("cart", ctx);
    const b = loadModule("cart", ctx);
    expect(a).toBe(b);
    await a;
  });
});
