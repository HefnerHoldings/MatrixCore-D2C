// Task #527 — Deprecation-warning forwarders for legacy public endpoints.
// Task #542 — Konkret sunset-dato + 410 Gone etter sunset.
//
// Legacy storefront-data endepunkter (`/api/articles`, `/api/categories`,
// `/api/cookie-banner`, `/api/order/create`, `/api/reviews`) er fortsatt aktive
// fordi enkelte klient-stier (legacy landing pages, storefront-template, og
// noen admin-skjermer) fortsatt kaller dem direkte. Ditt Produkt-fronten i
// `artifacts/storefront-royal-tan/` er verifisert migrert til
// `@matrixcore/storefront-sdk` og treffer kun `/api/storefront/v1/*` —
// derfor kan vi nå sette en konkret sunset-dato.
//
// Strategi:
//  1. Før sunset: sett RFC 8594 `Deprecation: true` + `Link: <ny rute>; rel="successor-version"`
//     + `Sunset` på responsen og logg en throttlet warning. Handler kjører
//     videre — vi BRYTER ingenting.
//  2. Etter sunset: returner 410 Gone med konsistent JSON-body
//     (`{ error: "endpoint_sunset", successor, sunset }`) + samme
//     RFC 8594-headere. Handler kjører IKKE.
//
// Sunset-datoen er satt til 2027-06-30T23:59:59Z. Det gir ~14 måneders
// runway fra dagens dato (april 2026) til:
//   - `client/src/components/landing/OrderSection.tsx` migrerer bort fra
//     POST /api/order/create
//   - `client/src/components/ReviewSection.tsx` migrerer bort fra POST /api/reviews
//   - `artifacts/storefront-template/src/pages/Checkout.tsx` migrerer
//     submit-stien
//   - Admin-skjermer som leser via GET /api/articles og /api/categories
//     (AdminDataContext, ContentPipeline m.fl.) flyttes til /api/admin/*
//     eller storefront-v1.

import type { Request, Response, NextFunction } from "express";
import { logger } from "../logger";
import { recordLegacySunsetHit } from "../services/legacy-sunset-telemetry";

export interface DeprecationOptions {
  // Hvilken v1-rute klienten skal bruke i stedet (logges + Link-header).
  successor: string;
  // Hvilke HTTP-metoder dette gjelder. Default: kun GET (read-paths er
  // det fronter typisk treffer; skrive-stier under samme prefix er ofte
  // admin-tools som ikke skal merkes).
  methods?: string[];
  // ISO-dato (RFC 7231 IMF-fixdate via toUTCString) for når legacy-
  // endepunktet planlegges fjernet. Etter denne datoen svarer ruten 410 Gone.
  sunset?: Date;
}

// Konkret sunset-dato besluttet i Task #542. Endre KUN her hvis cutoffen
// må flyttes — alle legacy-ruter arver datoen via deprecationWarning().
export const SUNSET_DATE = new Date("2027-06-30T23:59:59Z");

// Dedup-cache: nøkkel = `${path}|${ip}`, value = sist logget timestamp.
// Vi logger maks én warning per kombinasjon per time. Cache pruner seg
// selv når den passerer ~1000 entries så hukommelsen ikke vokser ubundet.
const lastLoggedAt = new Map<string, number>();
const LOG_THROTTLE_MS = 60 * 60 * 1000;

function maybeLogWarn(req: Request, successor: string, sunset: boolean): void {
  const ip = (req.headers["x-forwarded-for"] as string | undefined)?.split(",")[0]?.trim()
    || req.ip
    || "unknown";
  const key = `${req.method} ${req.path}|${ip}|${sunset ? "gone" : "warn"}`;
  const now = Date.now();
  const last = lastLoggedAt.get(key);
  if (last && now - last < LOG_THROTTLE_MS) return;
  lastLoggedAt.set(key, now);
  if (lastLoggedAt.size > 1000) {
    // Enkleste pruning: dropp halvparten av de eldste entries.
    const cutoff = now - LOG_THROTTLE_MS;
    for (const [k, ts] of lastLoggedAt) {
      if (ts < cutoff) lastLoggedAt.delete(k);
    }
  }
  if (sunset) {
    logger.warn("StorefrontSunset", `${req.method} ${req.originalUrl} er fjernet (410 Gone); bruk ${successor}`, {
      legacy: `${req.method} ${req.path}`,
      successor,
      ip,
      userAgent: (req.headers["user-agent"] as string | undefined)?.slice(0, 200),
    });
  } else {
    logger.warn("StorefrontDeprecation", `${req.method} ${req.originalUrl} er deprecated; bruk ${successor}`, {
      legacy: `${req.method} ${req.path}`,
      successor,
      ip,
      userAgent: (req.headers["user-agent"] as string | undefined)?.slice(0, 200),
    });
  }
}

// Task #570 — Hard 410 Gone for legacy paths som er fjernet NÅ (uavhengig
// av SUNSET_DATE). Brukes for endepunkt der den eneste klienten (Ditt Produkt
// fronten) er migrert til SDK + /api/storefront/v1/*, og v1-handler-en er
// flyttet ut av legacy-stien (ingen callLegacy-proxy lenger).
//
// Forskjell fra `deprecationWarning`:
//  - Returnerer ALLTID 410 (ikke gradvis sunset).
//  - Setter samme RFC 8594-headere (`Deprecation: true`, `Sunset`, `Link`)
//    så klienter kan hente successor uten å parse body-en.
//  - Logger throttlet warning per (ip, path) som "gone".
export interface LegacyGoneOptions {
  successor: string;
  methods?: string[];
}

export function legacyGone(opts: LegacyGoneOptions) {
  const methods = (opts.methods ?? ["POST"]).map((m) => m.toUpperCase());
  const sunsetHeader = SUNSET_DATE.toUTCString();
  return function legacyGoneMiddleware(req: Request, res: Response, next: NextFunction): void {
    if (!methods.includes(req.method.toUpperCase())) {
      return next();
    }
    res.setHeader("Deprecation", "true");
    res.setHeader("Sunset", sunsetHeader);
    res.setHeader("Link", `<${opts.successor}>; rel="successor-version"`);
    res.setHeader("Cache-Control", "no-store");
    maybeLogWarn(req, opts.successor, true);
    recordLegacySunsetHit(req.path);
    res.status(410).json({
      error: "endpoint_gone",
      message: `Dette endepunktet er fjernet. Bruk ${opts.successor} i stedet.`,
      successor: opts.successor,
    });
  };
}

export function deprecationWarning(opts: DeprecationOptions) {
  const methods = (opts.methods ?? ["GET"]).map((m) => m.toUpperCase());
  const sunsetDate = opts.sunset ?? SUNSET_DATE;
  const sunsetHeader = sunsetDate.toUTCString();
  return function deprecationMiddleware(req: Request, res: Response, next: NextFunction): void {
    if (!methods.includes(req.method.toUpperCase())) {
      return next();
    }
    res.setHeader("Deprecation", "true");
    res.setHeader("Sunset", sunsetHeader);
    res.setHeader("Link", `<${opts.successor}>; rel="successor-version"`);

    // Etter sunset: 410 Gone + konsistent JSON-body. Vi setter også
    // `Cache-Control: no-store` så CDN-er ikke kan servere cachet
    // 200-respons fra før sunset.
    if (Date.now() >= sunsetDate.getTime()) {
      maybeLogWarn(req, opts.successor, true);
      recordLegacySunsetHit(req.path);
      res.setHeader("Cache-Control", "no-store");
      res.status(410).json({
        error: "endpoint_sunset",
        message: `Dette endepunktet er fjernet. Bruk ${opts.successor} i stedet.`,
        successor: opts.successor,
        sunset: sunsetDate.toISOString(),
      });
      return;
    }

    maybeLogWarn(req, opts.successor, false);
    next();
  };
}
