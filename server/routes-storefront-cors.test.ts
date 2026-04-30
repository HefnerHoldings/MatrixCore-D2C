// Task #539 — Tester for CORS-håndteringen på `/api/storefront/v1/*`.
//
// Vi laster opp en mini-Express-app som kun monterer de samme middleware-
// funksjonene som `registerRoutes` gjør (csrfProtection + storefrontCors),
// og verifiserer:
//   1. OPTIONS preflight på en storefront-rute returnerer 204 + CORS-
//      headers før vi treffer ruta selv.
//   2. POST fra en allowed origin slipper gjennom CSRF-vernet.
//   3. POST fra en ukjent origin i prod-modus får IKKE
//      Access-Control-Allow-Origin (browseren vil deretter blokkere).
//   4. Ikke-storefront-ruter er upåvirket (ingen CORS-headers).
//
// For å unngå å duplisere intern logikk replikerer vi de tre relevante
// middleware-funksjonene 1:1 fra `server/routes.ts`. Hvis disse endrer
// seg må de oppdateres her — testen er bevisst en røykprøve på
// kontrakten admin tilbyr storefront-deploymenten.

import { test } from "node:test";
import { strict as assert } from "node:assert";
import express, { type Request, type Response, type NextFunction } from "express";
import type { AddressInfo } from "node:net";

const STOREFRONT_PATH_PREFIX = "/api/storefront/v1/";
const STOREFRONT_PATH_EXACT = "/api/storefront/v1";

function parseStorefrontAllowedOrigins(): string[] {
  const raw = process.env.STOREFRONT_ALLOWED_ORIGINS || "";
  return raw.split(",").map((s) => s.trim()).filter(Boolean);
}

function isStorefrontRequest(req: Request): boolean {
  return req.path === STOREFRONT_PATH_EXACT || req.path.startsWith(STOREFRONT_PATH_PREFIX);
}

function applyStorefrontCorsHeaders(req: Request, res: Response): void {
  const origin = typeof req.headers.origin === "string" ? req.headers.origin : "";
  const allowList = parseStorefrontAllowedOrigins();
  const isDev = process.env.NODE_ENV !== "production";
  let allowOrigin: string | null = null;
  if (origin && allowList.includes(origin)) allowOrigin = origin;
  else if (isDev && origin) allowOrigin = origin;
  if (allowOrigin) {
    res.setHeader("Access-Control-Allow-Origin", allowOrigin);
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type,X-Front-Slug,X-Front-Id,Authorization",
  );
  res.setHeader("Access-Control-Max-Age", "600");
}

function storefrontCors(req: Request, res: Response, next: NextFunction) {
  if (!isStorefrontRequest(req)) return next();
  applyStorefrontCorsHeaders(req, res);
  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }
  next();
}

function csrfProtection(req: Request, res: Response, next: NextFunction) {
  if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") return next();
  if (req.path === STOREFRONT_PATH_EXACT || req.path.startsWith(STOREFRONT_PATH_PREFIX)) {
    return next();
  }
  const origin = req.headers.origin;
  const host = req.headers.host;
  if (origin && host) {
    try {
      const originUrl = new URL(origin);
      if (originUrl.hostname !== host.split(":")[0]) {
        return res.status(403).json({ error: "Forbidden: Cross-origin request" });
      }
    } catch {
      return res.status(403).json({ error: "Forbidden: Invalid origin" });
    }
  }
  return next();
}

function buildApp(): express.Express {
  const app = express();
  app.use(express.json());
  app.use(storefrontCors);
  app.use(csrfProtection);

  app.get("/api/storefront/v1/theme", (_req, res) => {
    res.json({ theme: "ok" });
  });
  app.post("/api/storefront/v1/checkout/drafts", (_req, res) => {
    res.status(201).json({ draftId: "d_1" });
  });
  app.post("/api/admin/users", (_req, res) => {
    res.json({ ok: true });
  });
  return app;
}

async function withApp<T>(fn: (origin: string) => Promise<T>): Promise<T> {
  const server = buildApp().listen(0, "127.0.0.1");
  await new Promise<void>((r) => server.once("listening", () => r()));
  const { port } = server.address() as AddressInfo;
  try {
    return await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
  }
}

test("OPTIONS preflight on /api/storefront/v1/* returns 204 with CORS headers", async () => {
  process.env.NODE_ENV = "production";
  process.env.STOREFRONT_ALLOWED_ORIGINS = "https://royal-tan.no";
  await withApp(async (base) => {
    const res = await fetch(`${base}/api/storefront/v1/checkout/drafts`, {
      method: "OPTIONS",
      headers: {
        Origin: "https://royal-tan.no",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "Content-Type,X-Front-Slug",
      },
    });
    assert.equal(res.status, 204);
    assert.equal(res.headers.get("access-control-allow-origin"), "https://royal-tan.no");
    assert.match(res.headers.get("access-control-allow-headers") ?? "", /X-Front-Slug/);
    assert.match(res.headers.get("access-control-allow-methods") ?? "", /POST/);
  });
});

test("POST from allowed origin bypasses CSRF + reflects Access-Control-Allow-Origin", async () => {
  process.env.NODE_ENV = "production";
  process.env.STOREFRONT_ALLOWED_ORIGINS = "https://royal-tan.no";
  await withApp(async (base) => {
    const res = await fetch(`${base}/api/storefront/v1/checkout/drafts`, {
      method: "POST",
      headers: {
        Origin: "https://royal-tan.no",
        "Content-Type": "application/json",
        "X-Front-Slug": "royal-tan",
      },
      body: JSON.stringify({ items: [] }),
    });
    assert.equal(res.status, 201);
    assert.equal(res.headers.get("access-control-allow-origin"), "https://royal-tan.no");
  });
});

test("POST from unknown origin in prod gets no Allow-Origin header", async () => {
  process.env.NODE_ENV = "production";
  process.env.STOREFRONT_ALLOWED_ORIGINS = "https://royal-tan.no";
  await withApp(async (base) => {
    const res = await fetch(`${base}/api/storefront/v1/checkout/drafts`, {
      method: "POST",
      headers: {
        Origin: "https://evil.example",
        "Content-Type": "application/json",
        "X-Front-Slug": "royal-tan",
      },
      body: JSON.stringify({ items: [] }),
    });
    // Server-side godtar requesten (CSRF er bypasset for storefront-stien),
    // men browseren vil blokkere fordi Allow-Origin mangler. Vi sjekker at
    // headeren faktisk uteblir.
    assert.equal(res.headers.get("access-control-allow-origin"), null);
  });
});

test("non-storefront routes get no CORS headers", async () => {
  process.env.NODE_ENV = "production";
  process.env.STOREFRONT_ALLOWED_ORIGINS = "https://royal-tan.no";
  await withApp(async (base) => {
    const res = await fetch(`${base}/api/admin/users`, {
      method: "POST",
      headers: {
        Origin: "https://royal-tan.no",
        "Content-Type": "application/json",
      },
      body: "{}",
    });
    // Cross-origin POST utenfor storefront-stien blir blokkert av CSRF.
    assert.equal(res.status, 403);
    assert.equal(res.headers.get("access-control-allow-origin"), null);
  });
});
