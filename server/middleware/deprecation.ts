// Task #527 — Deprecation-warning forwarders for legacy public endpoints.
//
// Legacy storefront-data endepunkter (`/api/articles`, `/api/categories`,
// `/api/cookie-banner`, `/api/order/create` …) er fortsatt aktive fordi
// Royal Tan-fronten kaller dem direkte. Når storefront-kontrakt v1 nå
// dekker det samme, vil vi gi klienter et tydelig varsel om å migrere
// uten å bryte dem.
//
// Strategi:
//  1. Sett RFC 8594 `Deprecation: true` + `Link: <ny rute>; rel="successor-version"`
//     + `Sunset` på responsen. Klient kan logge dette automatisk.
//  2. Logg en `logger.warn("StorefrontDeprecation", …)` per (ip, path),
//     throttlet til én melding per time per nøkkel for ikke å sprenge
//     loggen.
//  3. La handler-en kjøre videre slik at fronten fortsatt får data —
//     vi bryter INGENTING, vi bare merker rutene.
//
// Når Royal Tan er flyttet ut av admin og bruker SDK-en, bytter vi
// `Sunset` til en konkret fjern-dato og setter til slutt 410 Gone.

import type { Request, Response, NextFunction } from "express";
import { logger } from "../logger";

export interface DeprecationOptions {
  // Hvilken v1-rute klienten skal bruke i stedet (logges + Link-header).
  successor: string;
  // Hvilke HTTP-metoder dette gjelder. Default: kun GET (read-paths er
  // det fronter typisk treffer; skrive-stier under samme prefix er ofte
  // admin-tools som ikke skal merkes).
  methods?: string[];
  // ISO-dato (RFC 7231 IMF-fixdate via toUTCString) for når legacy-
  // endepunktet planlegges fjernet. Vi defaulter til "godt i framtiden"
  // for å unngå falske alarmer hos klient-biblioteker som krasjer på
  // utløpt Sunset.
  sunset?: Date;
}

const DEFAULT_SUNSET = new Date("2026-12-31T23:59:59Z");

// Dedup-cache: nøkkel = `${path}|${ip}`, value = sist logget timestamp.
// Vi logger maks én warning per kombinasjon per time. Cache pruner seg
// selv når den passerer ~1000 entries så hukommelsen ikke vokser ubundet.
const lastLoggedAt = new Map<string, number>();
const LOG_THROTTLE_MS = 60 * 60 * 1000;

function maybeLogWarn(req: Request, successor: string): void {
  const ip = (req.headers["x-forwarded-for"] as string | undefined)?.split(",")[0]?.trim()
    || req.ip
    || "unknown";
  const key = `${req.method} ${req.path}|${ip}`;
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
  logger.warn("StorefrontDeprecation", `${req.method} ${req.originalUrl} er deprecated; bruk ${successor}`, {
    legacy: `${req.method} ${req.path}`,
    successor,
    ip,
    userAgent: (req.headers["user-agent"] as string | undefined)?.slice(0, 200),
  });
}

export function deprecationWarning(opts: DeprecationOptions) {
  const methods = (opts.methods ?? ["GET"]).map((m) => m.toUpperCase());
  const sunset = (opts.sunset ?? DEFAULT_SUNSET).toUTCString();
  return function deprecationMiddleware(req: Request, res: Response, next: NextFunction): void {
    if (!methods.includes(req.method.toUpperCase())) {
      return next();
    }
    res.setHeader("Deprecation", "true");
    res.setHeader("Sunset", sunset);
    res.setHeader("Link", `<${opts.successor}>; rel="successor-version"`);
    maybeLogWarn(req, opts.successor);
    next();
  };
}
