// Task #2300 — CDP-klient + auto-instrumentering for storefronts.
//
// Tynt lag på toppen av `/api/v1/cdp/*`-endepunktene. Lagrer en
// `anonymousId` i localStorage så samme nettleser blir gjenkjent på
// tvers av sesjoner. Auto-track binder seg til vanlige storefront-
// hendelser (sidevisning + product-click + cart + ordre) når caller
// kaller `installAutoInstrumentation(client)`.
//
// Ingen UI-koblinger — fronten kontrollerer hvilke events den vil
// fyre via en runtime-bridge, eller via convenience-funksjonene under.

const ANON_KEY = "matrixcore_cdp_anon_id";

function uuid(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return (crypto as { randomUUID: () => string }).randomUUID();
  }
  // Fallback (RFC4122 v4 ish).
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function getOrCreateAnonymousId(): string {
  if (typeof window === "undefined") return uuid();
  try {
    const existing = window.localStorage.getItem(ANON_KEY);
    if (existing) return existing;
    const fresh = uuid();
    window.localStorage.setItem(ANON_KEY, fresh);
    return fresh;
  } catch {
    return uuid();
  }
}

export interface CdpClientOptions {
  baseUrl: string;
  frontSlug: string;
  fetchImpl?: typeof fetch;
}

export interface CdpTrackInput {
  eventName: string;
  properties?: Record<string, unknown>;
  context?: Record<string, unknown>;
  email?: string | null;
  phone?: string | null;
  customerId?: string | null;
}

export interface CdpIdentifyInput {
  email?: string | null;
  phone?: string | null;
  customerId?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  traits?: Record<string, unknown>;
}

export interface CdpClient {
  anonymousId: string;
  track: (input: CdpTrackInput) => Promise<void>;
  identify: (input: CdpIdentifyInput) => Promise<void>;
  page: (name?: string, properties?: Record<string, unknown>) => Promise<void>;
}

export function createCdpClient(opts: CdpClientOptions): CdpClient {
  const fetchImpl = opts.fetchImpl ?? (typeof fetch !== "undefined" ? fetch : null);
  const anonymousId = getOrCreateAnonymousId();

  const send = async (path: string, body: Record<string, unknown>): Promise<void> => {
    if (!fetchImpl) return;
    try {
      await fetchImpl(`${opts.baseUrl}${path}`, {
        method: "POST",
        credentials: "include",
        keepalive: true,
        headers: {
          "Content-Type": "application/json",
          "X-Front-Slug": opts.frontSlug,
        },
        body: JSON.stringify(body),
      });
    } catch {
      // CDP-events skal aldri kaste — silently swallow.
    }
  };

  const baseContext = (): Record<string, unknown> => {
    if (typeof window === "undefined") return {};
    return {
      page: {
        url: window.location?.href,
        path: window.location?.pathname,
        title: document?.title,
        referrer: document?.referrer || null,
      },
      library: { name: "matrixcore-storefront-sdk", version: "0.1.0" },
    };
  };

  return {
    anonymousId,
    async track(input) {
      await send("/api/v1/cdp/track", {
        type: "track",
        eventName: input.eventName,
        anonymousId,
        properties: input.properties ?? {},
        context: { ...baseContext(), ...(input.context ?? {}) },
        email: input.email ?? null,
        phone: input.phone ?? null,
        customerId: input.customerId ?? null,
      });
    },
    async identify(input) {
      await send("/api/v1/cdp/identify", {
        anonymousId,
        email: input.email ?? null,
        phone: input.phone ?? null,
        customerId: input.customerId ?? null,
        firstName: input.firstName ?? null,
        lastName: input.lastName ?? null,
        traits: input.traits ?? {},
      });
    },
    async page(name, properties) {
      await send("/api/v1/cdp/page", {
        type: "page",
        eventName: name ?? "page_viewed",
        anonymousId,
        properties: properties ?? {},
        context: baseContext(),
      });
    },
  };
}

/**
 * Auto-instrumentering — kobler standardiserte storefront-events til
 * `client.track`/`page` slik at storefront-koden bare trenger å
 * `dispatchEvent` på `window`. Lyttes på følgende `CustomEvent`-typer
 * (alle med `detail` som forwardes som event-properties):
 *
 *   matrixcore:product_viewed   → track("product_viewed")
 *   matrixcore:add_to_cart      → track("add_to_cart")
 *   matrixcore:remove_from_cart → track("remove_from_cart")
 *   matrixcore:order_placed     → track("order_placed")
 *   matrixcore:cdp:identify     → identify(detail)
 *
 * I tillegg fyrer den page_viewed automatisk på initial load og når
 * SPA-routing endres (history.pushState/replaceState/popstate).
 *
 * Returnerer en cleanup-funksjon. Kalles én gang fra storefront-
 * bootstrap.
 */
export function installAutoInstrumentation(client: CdpClient): () => void {
  if (typeof window === "undefined") return () => {};

  // ----- Page-views (history-bridge) ------------------------------
  void client.page();

  const origPush = history.pushState;
  const origReplace = history.replaceState;
  const firePage = () => { void client.page(); };

  history.pushState = function (this: History, ...args) {
    const ret = origPush.apply(this, args as Parameters<typeof origPush>);
    firePage();
    return ret;
  };
  history.replaceState = function (this: History, ...args) {
    const ret = origReplace.apply(this, args as Parameters<typeof origReplace>);
    firePage();
    return ret;
  };
  window.addEventListener("popstate", firePage);

  // ----- Custom-event bridge for produkt/kurv/ordre ---------------
  const trackBridge = (eventName: string) => (e: Event) => {
    const detail = (e as CustomEvent<Record<string, unknown> | undefined>).detail ?? {};
    void client.track({
      eventName,
      properties: detail,
      email: typeof detail.email === "string" ? detail.email : null,
      phone: typeof detail.phone === "string" ? detail.phone : null,
      customerId: typeof detail.customerId === "string" ? detail.customerId : null,
    });
  };

  const onIdentify = (e: Event) => {
    const detail = (e as CustomEvent<Record<string, unknown> | undefined>).detail ?? {};
    void client.identify({
      email: typeof detail.email === "string" ? detail.email : null,
      phone: typeof detail.phone === "string" ? detail.phone : null,
      customerId: typeof detail.customerId === "string" ? detail.customerId : null,
      firstName: typeof detail.firstName === "string" ? detail.firstName : null,
      lastName: typeof detail.lastName === "string" ? detail.lastName : null,
      traits: (detail.traits as Record<string, unknown>) ?? undefined,
    });
  };

  const handlers: Array<[string, EventListener]> = [
    ["matrixcore:product_viewed", trackBridge("product_viewed")],
    ["matrixcore:add_to_cart", trackBridge("add_to_cart")],
    ["matrixcore:remove_from_cart", trackBridge("remove_from_cart")],
    ["matrixcore:order_placed", trackBridge("order_placed")],
    ["matrixcore:cdp:identify", onIdentify],
  ];
  for (const [name, fn] of handlers) window.addEventListener(name, fn);

  return () => {
    history.pushState = origPush;
    history.replaceState = origReplace;
    window.removeEventListener("popstate", firePage);
    for (const [name, fn] of handlers) window.removeEventListener(name, fn);
  };
}
