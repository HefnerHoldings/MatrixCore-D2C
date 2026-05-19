// Tracking-modul. Wrappet, lett-vekt tracking-API som sender events til
// MatrixCORE-CDP. Bruker sendBeacon når mulig, fallback til fetch
// keepalive. Lytter på cart/checkout/recommendations-events fra
// event-bussen og auto-emitter standardiserte tracking-events slik at
// fragmenterte tracking-snutter ikke trengs.

import type { ModuleContext } from "../core/module-loader";

export interface TrackInput {
  /** Spesifikk kind, f.eks. `pageview`, `view_item`, `add_to_cart`, `begin_checkout`, `purchase_pixel`, `purchase_capi`. */
  kind: string;
  /** Frittstående payload. */
  props?: Record<string, unknown>;
}

export interface TrackingApi {
  track(input: TrackInput | string, props?: Record<string, unknown>): void;
  identify(traits: { email?: string; phone?: string; customerId?: string } & Record<string, unknown>): void;
  pageview(path?: string): void;
}

export function install(ctx: ModuleContext): TrackingApi {
  function send(kind: string, props: Record<string, unknown> = {}): void {
    const body = {
      kind,
      tenantId: ctx.config.tenantId,
      frontId: ctx.config.frontId,
      sdkVersion: ctx.config.version,
      occurredAt: new Date().toISOString(),
      page: typeof location !== "undefined" ? { url: location.href, path: location.pathname, ref: document.referrer } : undefined,
      props,
    };
    if (ctx.transport.beacon("/api/storefront/v1/tracking/events", body)) return;
    ctx.transport.post("/api/storefront/v1/tracking/events", body, { keepalive: true } as RequestInit).catch(() => {/* fail-open */});
  }

  function track(input: TrackInput | string, props?: Record<string, unknown>): void {
    if (typeof input === "string") send(input, props ?? {});
    else send(input.kind, input.props ?? {});
  }

  function identify(traits: Record<string, unknown>): void {
    ctx.transport.post("/api/storefront/v1/tracking/identify", { traits }).catch(() => {/* fail-open */});
  }

  function pageview(path?: string): void {
    send("pageview", { path: path ?? (typeof location !== "undefined" ? location.pathname : null) });
  }

  // Auto-emit standardiserte events fra cross-modul-bussen — fjerner
  // behovet for fragmenterte tracking-snutter på siden.
  ctx.bus.on("cart:item-added", (payload) => send("add_to_cart", payload as Record<string, unknown>));
  ctx.bus.on("cart:item-removed", (payload) => send("remove_from_cart", payload as Record<string, unknown>));
  ctx.bus.on("checkout:start", (payload) => send("begin_checkout", payload as Record<string, unknown>));
  ctx.bus.on("recommendations:rendered", (payload) => send("view_promotion", payload as Record<string, unknown>));
  ctx.bus.on("recommendations:add-to-cart", (payload) => send("select_promotion", payload as Record<string, unknown>));

  // Auto-pageview ved boot — kunden kan slå av via data-attributt.
  if (typeof document === "undefined" || !document.documentElement.hasAttribute("data-matrixcore-no-auto-pageview")) {
    pageview();
  }

  return { track, identify, pageview };
}
