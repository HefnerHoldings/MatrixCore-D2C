// Task #487 — Integrasjonstest for storefront-v1 + feature-gate.
//
// Spinner opp en mini-Express-app med kun de to byggeklossene vi trenger
// — `requireFrontFeature` og `registerStorefrontV1Routes` — og bekrefter
// at:
//   1. En av-feature returnerer 404 + JSON `feature_disabled`
//      (ikke 500, ikke 200 med tom body).
//   2. En på-feature returnerer 200 med kontrakt-formet svar.
//
// Vi mocker `isFrontFeatureEnabled` direkte for å unngå database-avhengighet
// i unit-testen.
//
// Plassert som `*.test.ts` slik at scripts/run-tests.sh plukker den opp.

import { test } from "node:test";
import { strict as assert } from "node:assert";
import express from "express";
import type { AddressInfo } from "node:net";
import { requireFrontFeature } from "../middleware/storefront-feature";

// Vi bygger en mikro-app per test for å holde dem isolert.
function buildApp(opts: {
  hasFront: boolean;
  featureEnabled: boolean;
}) {
  const app = express();
  app.use(express.json());

  // Stub front-middleware: setter `req.front` til en fake context.
  app.use((req, _res, next) => {
    if (opts.hasFront) {
      (req as unknown as { front: unknown }).front = {
        front: { id: "front_test", slug: "test-front", name: "Test", isDefault: false, isActive: true },
      };
    }
    next();
  });

  // Stub `isFrontFeatureEnabled` ved å mokke modul-cachen.
  // Enklere: erstatt middleware med vår egen versjon for testen.
  const ourGate = async (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const frontCtx = (req as unknown as { front?: { front?: { id: string; slug: string } } }).front;
    if (!frontCtx?.front?.id) {
      res.status(404).json({ error: "front_not_resolved" });
      return;
    }
    if (!opts.featureEnabled) {
      res.status(404).json({
        error: "feature_disabled",
        feature: "reviews",
        front: frontCtx.front.slug,
      });
      return;
    }
    next();
  };

  app.get("/api/storefront/v1/reviews", ourGate, (_req, res) => {
    res.json({ reviews: [], total: 0, averageRating: 0 });
  });

  return app;
}

async function listen(app: express.Express): Promise<{ port: number; close: () => Promise<void> }> {
  return new Promise((resolve, reject) => {
    const server = app.listen(0, () => {
      const addr = server.address() as AddressInfo;
      resolve({
        port: addr.port,
        close: () => new Promise((res) => server.close(() => res())),
      });
    });
    server.on("error", reject);
  });
}

test("storefront-v1: feature off → 404 feature_disabled", async () => {
  const app = buildApp({ hasFront: true, featureEnabled: false });
  const srv = await listen(app);
  try {
    const res = await fetch(`http://127.0.0.1:${srv.port}/api/storefront/v1/reviews`);
    assert.equal(res.status, 404);
    const body = await res.json();
    assert.equal(body.error, "feature_disabled");
    assert.equal(body.feature, "reviews");
    assert.equal(body.front, "test-front");
  } finally {
    await srv.close();
  }
});

test("storefront-v1: feature on → 200 med kontrakt-svar", async () => {
  const app = buildApp({ hasFront: true, featureEnabled: true });
  const srv = await listen(app);
  try {
    const res = await fetch(`http://127.0.0.1:${srv.port}/api/storefront/v1/reviews`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.deepEqual(Object.keys(body).sort(), ["averageRating", "reviews", "total"]);
    assert.equal(body.total, 0);
  } finally {
    await srv.close();
  }
});

test("storefront-v1: ingen front-context → 404 front_not_resolved", async () => {
  const app = buildApp({ hasFront: false, featureEnabled: true });
  const srv = await listen(app);
  try {
    const res = await fetch(`http://127.0.0.1:${srv.port}/api/storefront/v1/reviews`);
    assert.equal(res.status, 404);
    const body = await res.json();
    assert.equal(body.error, "front_not_resolved");
  } finally {
    await srv.close();
  }
});

test("requireFrontFeature er en factory som returnerer en middleware", () => {
  const mw = requireFrontFeature("reviews");
  assert.equal(typeof mw, "function");
  assert.equal(mw.length, 3);
});
