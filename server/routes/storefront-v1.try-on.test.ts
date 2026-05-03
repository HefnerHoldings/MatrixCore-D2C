// Integrasjonstester for try-on-rutene i storefront-v1.
//
// Vi mounter `registerStorefrontV1Routes` mot en minimal Express-app
// med samme JSON-konfig som server/index.ts (10 MB limit, trust proxy
// 1) og verifiserer to ting som ikke dekkes av service-testene:
//
//   1. Body-parseren godtar realistiske try-on-payloader (5 MB).
//      Round-2-review fant at default 100 KB-limiten i den globale
//      `express.json()` ga 413 før requesten nådde handleren — selv
//      om route-spesifikk parser var satt til 8 MB. Denne testen
//      vokter mot regresjon ved å sende >100 KB og forvente *ikke*
//      413.
//
//   2. `requireFrontFeature("try_on")` gates ruten og returnerer
//      404 `feature_disabled` når flagget er av (default).
//
// Vi *unngår* å stubbe service-modulen selv (ESM-eksporter er
// skrivebeskyttet i Node-loaderen tsx bruker). Happy-path og
// error-mappings testes uttømmende av `try-on-service.test.ts`.
// Her bruker vi i stedet at en payload som passerer parser+gate
// men feiler Zod-validering returnerer 400 — det beviser at
// requesten faktisk nådde handleren uten 413.

import { describe, it, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import type { NextFunction, Request, Response } from "express";

import { registerStorefrontV1Routes } from "./storefront-v1";
import { db } from "../db";
import { invalidateFrontFeatureCache } from "../services/front-features";
import { STOREFRONT_API_BASE } from "@shared/contracts/storefront-v1";

const TEST_FRONT = {
  id: "front-test-uuid-tryon",
  slug: "test-tryon-front",
  name: "Test TryOn Front",
  isDefault: true,
  isActive: true,
};

// --- DB-stub for front_features --------------------------------------
//
// Speiler mønsteret i `storefront-v1.stubs.test.ts`: vi stubber kun
// `db.select` til en chainable som leverer en konfigurerbar liste rader.
// Det er nok til å styre `requireFrontFeature("try_on")` mellom
// av/på, og lar oss slippe å boote hele DB-stacken.

type Row = Record<string, unknown>;

interface SelectChain extends PromiseLike<Row[]> {
  where: (..._args: unknown[]) => SelectChain;
  orderBy: (..._args: unknown[]) => SelectChain;
  limit: (..._args: unknown[]) => SelectChain;
  offset: (..._args: unknown[]) => SelectChain;
  innerJoin: (..._args: unknown[]) => SelectChain;
  leftJoin: (..._args: unknown[]) => SelectChain;
  groupBy: (..._args: unknown[]) => SelectChain;
  having: (..._args: unknown[]) => SelectChain;
  for: (..._args: unknown[]) => SelectChain;
  catch: <U>(reject?: (reason: unknown) => U | PromiseLike<U>) => Promise<Row[] | U>;
  finally: (cb?: () => void) => Promise<Row[]>;
  execute: () => Promise<Row[]>;
}

function makeChain(rows: Row[]): SelectChain {
  const settled = Promise.resolve(rows);
  const c: SelectChain = {
    where: () => makeChain(rows),
    orderBy: () => makeChain(rows),
    limit: () => makeChain(rows),
    offset: () => makeChain(rows),
    innerJoin: () => makeChain(rows),
    leftJoin: () => makeChain(rows),
    groupBy: () => makeChain(rows),
    having: () => makeChain(rows),
    for: () => makeChain(rows),
    then: <T1 = Row[], T2 = never>(
      onfulfilled?: ((value: Row[]) => T1 | PromiseLike<T1>) | null,
      onrejected?: ((reason: unknown) => T2 | PromiseLike<T2>) | null,
    ): Promise<T1 | T2> => settled.then(onfulfilled, onrejected),
    catch: <U>(reject?: (reason: unknown) => U | PromiseLike<U>) =>
      settled.catch(reject ?? ((e) => { throw e; })),
    finally: (cb?: () => void) => settled.finally(cb),
    execute: () => settled,
  };
  return c;
}

let savedSelect: typeof db.select | undefined;
let nextSelectRows: Row[] = [];

function stubDb(): void {
  savedSelect = db.select;
  (db as unknown as { select: () => { from: (t: unknown) => SelectChain } }).select = () => ({
    from: () => makeChain(nextSelectRows),
  });
}
function restoreDb(): void {
  if (savedSelect) db.select = savedSelect;
}

// --- App factory -----------------------------------------------------

function makeApp(): express.Express {
  const app = express();
  // Speil server/index.ts: 10 MB JSON-limit + trust proxy 1.
  // Hvis den globale grensen reduseres til <~7 MB vil try-on-flowen
  // bryte i prod, og denne testen vil fange det.
  app.use(express.json({ limit: "10mb" }));
  app.set("trust proxy", 1);
  app.use((req: Request, _res: Response, next: NextFunction) => {
    (req as Request & { front?: unknown }).front = { front: TEST_FRONT, source: "test" };
    next();
  });
  registerStorefrontV1Routes(app);
  return app;
}

interface JsonResponse { status: number; body: unknown; rawBody: string }

function post(app: express.Express, path: string, body: unknown): Promise<JsonResponse> {
  const payload = Buffer.from(JSON.stringify(body));
  return new Promise((resolve, reject) => {
    const server = app.listen(0, () => {
      const port = (server.address() as { port: number }).port;
      const req = http.request(
        {
          host: "127.0.0.1",
          port,
          path,
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Content-Length": String(payload.length),
            "X-Forwarded-For": "10.9.9.9",
          },
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (c: Buffer) => chunks.push(c));
          res.on("end", () => {
            server.close();
            const text = Buffer.concat(chunks).toString("utf8");
            let parsed: unknown = text;
            try { parsed = JSON.parse(text); } catch { /* keep as text */ }
            resolve({ status: res.statusCode ?? 0, body: parsed, rawBody: text });
          });
          res.on("error", (err) => { server.close(); reject(err); });
        },
      );
      req.on("error", (err) => { server.close(); reject(err); });
      req.write(payload);
      req.end();
    });
  });
}

// --- Tester ----------------------------------------------------------

describe("storefront-v1 try-on routes", () => {
  before(() => stubDb());
  after(() => restoreDb());

  describe("POST /try-on/session — body-parser limit", () => {
    beforeEach(() => {
      // `loadFrontFlags` cacher per front-id i 30 s. Vi nuller cachen
      // mellom tester slik at hver test får friskt resultat fra db-stub.
      invalidateFrontFeatureCache();
      // try_on-flagget enabled så requesten faktisk når Zod-laget.
      nextSelectRows = [{
        id: "ff-1",
        frontId: TEST_FRONT.id,
        featureKey: "try_on",
        isEnabled: true,
        disabledMessage: null,
      }];
    });

    it("godtar en >100 KB JSON-payload uten å returnere 413", async () => {
      // 200 KB ren payload — godt over Express' default 100 KB-limit.
      // Vi sender ugyldig schema bevisst: hvis vi får 400 (Zod) i
      // stedet for 413 (PayloadTooLarge), beviser det at body-parseren
      // er konfigurert med ≥10 MB og at requesten nådde handleren.
      const big = "A".repeat(200 * 1024);
      const app = makeApp();
      const res = await post(app, `${STOREFRONT_API_BASE}/try-on/session`, {
        productId: "prod-1",
        colorHex: "not-a-color",
        imageBase64: big,
        imageMime: "image/png",
        consent: true,
      });
      assert.notEqual(res.status, 413, "Body-parser kastet 413 — global json-limit er for lav");
      assert.equal(res.status, 400, `Forventet 400 (Zod-feil), fikk ${res.status}: ${res.rawBody.slice(0, 200)}`);
    });

    it("godtar en realistisk ~5 MB payload uten 413", async () => {
      // 5 MB base64 ≈ 3,75 MB raw bilde — typisk øvre kant for et
      // mobiltatt selfie. Dette er kjernen av round-2-fixen.
      const fiveMb = "A".repeat(5 * 1024 * 1024);
      const app = makeApp();
      const res = await post(app, `${STOREFRONT_API_BASE}/try-on/session`, {
        productId: "prod-1",
        colorHex: "not-a-color",
        imageBase64: fiveMb,
        imageMime: "image/png",
        consent: true,
      });
      assert.notEqual(res.status, 413, "5 MB payload kastet 413 — try-on-flowen er ødelagt");
      assert.equal(res.status, 400, `Forventet 400 (Zod-feil), fikk ${res.status}: ${res.rawBody.slice(0, 200)}`);
    });

    it("returnerer 400 ved manglende felt (Zod-validering)", async () => {
      const app = makeApp();
      const res = await post(app, `${STOREFRONT_API_BASE}/try-on/session`, {
        productId: "prod-1",
        // mangler imageBase64, imageMime, colorHex, consent
      });
      assert.equal(res.status, 400);
    });
  });

  describe("POST /try-on/session — feature gate", () => {
    it("returnerer 404 feature_disabled når try_on-flagget er av", async () => {
      invalidateFrontFeatureCache();
      nextSelectRows = []; // ingen flag-rader → faller på defaultEnabled=false
      const app = makeApp();
      const res = await post(app, `${STOREFRONT_API_BASE}/try-on/session`, {
        productId: "prod-1",
        colorHex: "#C68A5B",
        imageBase64: "AAAA",
        imageMime: "image/png",
        consent: true,
      });
      assert.equal(res.status, 404);
      const body = res.body as { error?: string };
      assert.equal(body.error, "feature_disabled");
    });
  });
});
