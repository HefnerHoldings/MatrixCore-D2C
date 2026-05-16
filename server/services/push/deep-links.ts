// Task #2491 — Deep-link / universal-link-bygger.
//
// Genererer URL-er som åpnes i den native appen hvis installert,
// ellers faller tilbake til storefront-web. Brukes av:
//   - Order-bekreftelse-e-post (sporings-side i app)
//   - Kampanje-kjøring (push-link til kampanje-detaljer)
//   - Min-side-deeplink (kunde-portal)

export interface DeepLinkContext {
  // Storefront-base, f.eks. "https://royaltan.no".
  publicUrl: string;
  // App-scheme, f.eks. "royaltan://". Valgfritt — hvis satt brukes
  // også custom-scheme i tillegg til universal link.
  appScheme?: string;
}

export type DeepLinkKind =
  | { type: "order"; orderId: string }
  | { type: "campaign"; campaignId: string }
  | { type: "product"; productId: string }
  | { type: "min-side" }
  | { type: "membership"; tierId: string };

function pathFor(kind: DeepLinkKind): string {
  switch (kind.type) {
    case "order":      return `/min-side/ordrer/${encodeURIComponent(kind.orderId)}`;
    case "campaign":   return `/kampanje/${encodeURIComponent(kind.campaignId)}`;
    case "product":    return `/produkt/${encodeURIComponent(kind.productId)}`;
    case "min-side":   return `/min-side`;
    case "membership": return `/medlemskap/${encodeURIComponent(kind.tierId)}`;
  }
}

export function buildDeepLink(ctx: DeepLinkContext, kind: DeepLinkKind): {
  universalLink: string;
  appLink: string | null;
} {
  const path = pathFor(kind);
  const universalLink = `${ctx.publicUrl.replace(/\/+$/, "")}${path}`;
  const appLink = ctx.appScheme
    ? `${ctx.appScheme.replace(/:\/+$/, "")}://${path.replace(/^\/+/, "")}`
    : null;
  return { universalLink, appLink };
}

// ---------------------------------------------------------------------
// Universal-links well-known-payloads.
// ---------------------------------------------------------------------
// `apple-app-site-association` (AASA) — Apple universal links.
// `assetlinks.json` — Android app links (Digital Asset Links).
// Begge må serveres på samme domene som matchet, uten redirect, med
// Content-Type application/json.

export interface AppLinkConfig {
  // Apple: "TEAMID.com.bundle.id" pr app som skal kunne åpne lenker.
  appleAppIds: string[];
  // Android: { packageName, sha256_cert_fingerprints: ["AB:CD:..."] }.
  androidApps: Array<{ packageName: string; sha256Fingerprints: string[] }>;
  // Hvilke paths som skal åpnes i app. Default = [/* alle relevante */].
  paths?: string[];
}

const DEFAULT_PATHS = [
  "/min-side/*",
  "/kampanje/*",
  "/produkt/*",
  "/medlemskap/*",
  "/ordre/*",
];

export function buildAppleAppSiteAssociation(cfg: AppLinkConfig): unknown {
  const paths = cfg.paths ?? DEFAULT_PATHS;
  return {
    applinks: {
      apps: [],
      details: cfg.appleAppIds.map((appId) => ({
        appID: appId,
        paths,
      })),
    },
    // `webcredentials` aktiverer Password Autofill mellom web og app.
    webcredentials: { apps: cfg.appleAppIds },
  };
}

export function buildAssetLinks(cfg: AppLinkConfig): unknown {
  return cfg.androidApps.map((app) => ({
    relation: ["delegate_permission/common.handle_all_urls"],
    target: {
      namespace: "android_app",
      package_name: app.packageName,
      sha256_cert_fingerprints: app.sha256Fingerprints,
    },
  }));
}
