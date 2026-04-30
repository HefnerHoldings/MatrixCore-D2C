// Express-middleware som setter `req.front` på alle innkommende requester.
// Strategi:
//   1. `x-front-id` header — for server-til-server / interne kall.
//   2. `x-front-slug` header — for utvikling og test.
//   3. Host-header → fronts.domain / fronts.host_aliases.
//   4. Subdomene-prefix (`butikk.example.com` → slug=`butikk`).
//   5. Fallback til default-front (system_settings).
// Dersom ingen front finnes (helt friskt installasjon før setup), settes
// `req.front` til null og downstream handlers må håndtere det grasiøst.
import type { Request, Response, NextFunction } from "express";
import { resolveFrontFromRequest, type FrontContext } from "../services/front-resolver";
import { logger } from "../logger";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      front?: FrontContext | null;
    }
  }
}

const SKIP_PREFIXES = ["/assets/", "/static/", "/favicon", "/robots.txt"];

function extractSubdomain(host: string | undefined): string | null {
  if (!host) return null;
  const hostname = host.split(":")[0];
  const parts = hostname.split(".");
  if (parts.length < 3) return null;
  // Hopp over typiske bare-nettsted-subdomener.
  const candidate = parts[0];
  if (["www", "admin", "api"].includes(candidate)) return null;
  return candidate;
}

export async function frontMiddleware(req: Request, _res: Response, next: NextFunction): Promise<void> {
  // Hopp over statiske assets — ingen vits i å treffe DB.
  if (SKIP_PREFIXES.some((p) => req.path.startsWith(p))) {
    return next();
  }
  try {
    const host = req.headers.host ?? null;
    const subdomain = extractSubdomain(host ?? undefined);
    // Task #480 — admin-brukerens valgte aktive front (site-switcher) får
    // forrang over default-fallback, men ikke over eksplisitte
    // header-/host-hint fra kunde-vendte fronter.
    const sessionFrontId = req.session?.frontId ?? null;
    // Admin-kontekst (admin-shell + /api/admin/*): la session-valget fra
    // site-switcher overstyre host-mapping. Dette er nødvendig for at
    // /api/admin/* skal endre `req.front` etter POST /api/admin/me/active-front
    // selv når admin-domenet mapper til en bestemt front.
    const adminContext =
      req.path.startsWith("/api/admin/") || req.path.startsWith("/admin");

    // Sikkerhet (Task #480 code-review): `x-front-id`/`x-front-slug`-headerne
    // er ment for server-til-server-kall. På admin-trafikk må vi IKKE la en
    // vanlig admin overstyre konteksten via egendefinerte headere — kun
    // super-admin (som uansett har global tilgang) får bruke dem.
    // Dette er defense-in-depth: per-front-access-control sjekkes også på
    // rute-nivå, men her stenger vi bruddflaten i selve resolveren.
    const userRole = (req.user as { role?: string } | undefined)?.role;
    const allowHeaderOverride = !adminContext || userRole === "superadmin";
    const headerFrontId = allowHeaderOverride
      ? ((req.headers["x-front-id"] as string | undefined) ?? null)
      : null;
    const headerFrontSlug = allowHeaderOverride
      ? ((req.headers["x-front-slug"] as string | undefined) ?? null)
      : null;

    const ctx = await resolveFrontFromRequest({
      host,
      subdomain,
      headerFrontId,
      headerFrontSlug,
      sessionFrontId,
      adminContext,
    });
    req.front = ctx;
  } catch (err) {
    // Setup-pipelinen må ikke krasje hele requesten.
    logger.warn("FrontMiddleware", "Failed to resolve front", {
      error: err instanceof Error ? err.message : String(err),
      path: req.path,
    });
    req.front = null;
  }
  next();
}
