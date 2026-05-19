// Task #2533 — Web Vitals-rapportør for storefronts.
//
// Lazy-importerer `web-vitals` og rapporterer LCP/CLS/INP/FCP/TTFB til
// `/api/storefront/v1/perf`. Bruker `navigator.sendBeacon` når mulig,
// faller tilbake til `fetch({ keepalive: true })`. Alle feil svelges
// stille — performance-rapportering må ALDRI bryte storefront-en.
//
// Brukes fra `main.tsx` i begge storefronts:
//   void installWebVitalsReporter({ baseUrl, frontSlug });

const ENDPOINT = "/api/storefront/v1/perf";

// Metric-navnene fra `web-vitals` er store bokstaver (LCP, CLS, INP,
// FCP, TTFB). Server-kontrakten (`shared/schema/observability.ts`)
// bruker små bokstaver. CLS er allerede unitless; resten er ms og
// rapporteres som-er.
const METRIC_MAP: Record<string, "lcp" | "cls" | "inp" | "fcp" | "ttfb"> = {
  LCP: "lcp",
  CLS: "cls",
  INP: "inp",
  FCP: "fcp",
  TTFB: "ttfb",
};

export interface WebVitalsReporterOptions {
  /** Origin der admin-API-et lever (samme som SDK-en). */
  baseUrl: string;
  /** Frontens slug — sendes som `X-Front-Slug`-header. */
  frontSlug: string;
  /** Override for tester / SSR. */
  fetchImpl?: typeof fetch;
}

interface WebVitalsMetric {
  name: string;
  value: number;
}

interface WebVitalsModule {
  onLCP?: (cb: (m: WebVitalsMetric) => void) => void;
  onCLS?: (cb: (m: WebVitalsMetric) => void) => void;
  onINP?: (cb: (m: WebVitalsMetric) => void) => void;
  onFCP?: (cb: (m: WebVitalsMetric) => void) => void;
  onTTFB?: (cb: (m: WebVitalsMetric) => void) => void;
}

function buildUrl(baseUrl: string): string {
  const trimmed = baseUrl.replace(/\/$/, "");
  return `${trimmed}${ENDPOINT}`;
}

export function sendPerfReport(
  opts: WebVitalsReporterOptions,
  payload: { metric: string; value: number; pageUrl?: string },
): void {
  try {
    const url = buildUrl(opts.baseUrl);
    const body = JSON.stringify(payload);
    const nav =
      typeof navigator !== "undefined"
        ? (navigator as Navigator & {
            sendBeacon?: (u: string, b: BodyInit) => boolean;
          })
        : undefined;
    // sendBeacon støtter ikke custom headers, så front-slug må også
    // resolveres fra Host / `frontId`-i-body på serveren. Vi sender
    // derfor body med `frontId` IKKE satt — front-resolveren vil
    // matche på Host-header. Men siden storefront-template ofte kjører
    // på samme origin som admin (eller via STOREFRONT_PUBLIC_URL),
    // bruker vi heller `fetch` med headers så vi kan sette
    // `X-Front-Slug` deterministisk.
    if (nav?.sendBeacon && url.startsWith(window.location.origin)) {
      // Samme origin ⇒ Host-header matcher allerede, beacon er trygt.
      const blob = new Blob([body], { type: "application/json" });
      const ok = nav.sendBeacon(url, blob);
      if (ok) return;
    }
    const fetcher = opts.fetchImpl ?? (typeof fetch !== "undefined" ? fetch : null);
    if (!fetcher) return;
    void fetcher(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Front-Slug": opts.frontSlug,
      },
      body,
      keepalive: true,
      credentials: "include",
    }).catch(() => {
      /* fail-open */
    });
  } catch {
    /* fail-open */
  }
}

let installed = false;

/**
 * Installerer Web Vitals-rapportering for fronten. Trygt å kalle flere
 * ganger — registrerer bare callbacks én gang per page-load. Returnerer
 * en Promise som resolver når web-vitals er lastet og callbacks er
 * registrert (nyttig for tester).
 */
export async function installWebVitalsReporter(
  opts: WebVitalsReporterOptions,
): Promise<void> {
  if (installed) return;
  if (typeof window === "undefined") return;
  installed = true;

  let mod: WebVitalsModule;
  try {
    mod = (await import(/* @vite-ignore */ "web-vitals")) as WebVitalsModule;
  } catch {
    // Pakke ikke installert / nettleser-feature mangler. Stille fall-back.
    return;
  }

  const handle = (m: WebVitalsMetric): void => {
    const metric = METRIC_MAP[m.name];
    if (!metric) return;
    if (!Number.isFinite(m.value) || m.value < 0) return;
    const pageUrl =
      typeof window !== "undefined" && window.location
        ? window.location.pathname + window.location.search
        : undefined;
    sendPerfReport(opts, { metric, value: m.value, pageUrl });
  };

  mod.onLCP?.(handle);
  mod.onCLS?.(handle);
  mod.onINP?.(handle);
  mod.onFCP?.(handle);
  mod.onTTFB?.(handle);
}

/** Test-only: nullstill installasjons-flagget mellom enhetstester. */
export function __resetWebVitalsReporterForTests(): void {
  installed = false;
}
