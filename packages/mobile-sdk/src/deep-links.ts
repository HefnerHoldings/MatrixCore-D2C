// Deep-link-router. Speiler server-side router i
// `server/services/push/deep-links.ts` slik at samme URL åpner samme
// skjerm i appen som lenken peker til på web.

export type DeepLinkScreen =
  | { name: "order"; params: { orderId: string } }
  | { name: "campaign"; params: { campaignId: string } }
  | { name: "product"; params: { productId: string } }
  | { name: "min-side"; params: Record<string, never> }
  | { name: "membership"; params: { tierId: string } };

export interface DeepLinkMatch {
  screen: DeepLinkScreen;
  /** Original URL — kan logges eller sendes til tracking. */
  rawUrl: string;
}

const ROUTES: Array<{ pattern: RegExp; build: (m: RegExpMatchArray) => DeepLinkScreen }> = [
  { pattern: /^\/?min-side\/ordrer\/([^/?#]+)/i, build: (m) => ({ name: "order", params: { orderId: decodeURIComponent(m[1]) } }) },
  { pattern: /^\/?ordre\/([^/?#]+)/i,            build: (m) => ({ name: "order", params: { orderId: decodeURIComponent(m[1]) } }) },
  { pattern: /^\/?kampanje\/([^/?#]+)/i,         build: (m) => ({ name: "campaign", params: { campaignId: decodeURIComponent(m[1]) } }) },
  { pattern: /^\/?produkt\/([^/?#]+)/i,          build: (m) => ({ name: "product", params: { productId: decodeURIComponent(m[1]) } }) },
  { pattern: /^\/?medlemskap\/([^/?#]+)/i,       build: (m) => ({ name: "membership", params: { tierId: decodeURIComponent(m[1]) } }) },
  { pattern: /^\/?min-side\/?$/i,                build: () => ({ name: "min-side", params: {} }) },
];

/** Tar både universal links (https://...) og custom-scheme (matrixcore://). */
export function parseDeepLink(rawUrl: string): DeepLinkMatch | null {
  // Trekk ut pathen — fungerer for både custom-scheme og https.
  let path = rawUrl;
  try {
    // Custom-scheme uten "//" parses ikke av URL — normaliser først.
    const normalized = rawUrl.replace(/^([a-z][a-z0-9+.-]*):\/?\/?/i, "$1://");
    const parsed = new URL(normalized);
    path = parsed.pathname || "/";
    if (path === "/" && parsed.host) {
      // matrixcore://order/123 → host=order, path=/123
      path = `/${parsed.host}${parsed.pathname}`;
    }
  } catch {
    // Ikke en gyldig URL — bruk rå-strengen som path.
  }
  for (const route of ROUTES) {
    const m = path.match(route.pattern);
    if (m) return { screen: route.build(m), rawUrl };
  }
  return null;
}

export interface DeepLinkBuildOptions {
  publicUrl: string;
  appScheme?: string;
}

export function buildDeepLink(opts: DeepLinkBuildOptions, screen: DeepLinkScreen): { universalLink: string; appLink: string | null } {
  const path = pathFor(screen);
  const universalLink = `${opts.publicUrl.replace(/\/+$/, "")}${path}`;
  const appLink = opts.appScheme
    ? `${opts.appScheme.replace(/:\/+$/, "")}://${path.replace(/^\/+/, "")}`
    : null;
  return { universalLink, appLink };
}

function pathFor(screen: DeepLinkScreen): string {
  switch (screen.name) {
    case "order":      return `/min-side/ordrer/${encodeURIComponent(screen.params.orderId)}`;
    case "campaign":   return `/kampanje/${encodeURIComponent(screen.params.campaignId)}`;
    case "product":    return `/produkt/${encodeURIComponent(screen.params.productId)}`;
    case "min-side":   return `/min-side`;
    case "membership": return `/medlemskap/${encodeURIComponent(screen.params.tierId)}`;
  }
}
