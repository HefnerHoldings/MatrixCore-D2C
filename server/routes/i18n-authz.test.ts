// Task #821 — Authz/IDOR-vern for /api/admin/i18n/* endepunktene.
//
// Verifiserer at:
//   1. front-bundet admin får 403 når de prøver å lese/skrive en annen
//      front sin locale-konfig.
//   2. globale strenger (frontId='global') krever superadmin uten
//      egen frontId.
//   3. POST /api/admin/i18n/rates og /sync krever superadmin (kursene
//      er globale).
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import { registerI18nRoutes } from "./i18n";

const FRONT_A = "11111111-aaaa-4aaa-aaaa-111111111111";
const FRONT_B = "22222222-bbbb-4bbb-bbbb-222222222222";

interface SessionShape {
  isAdmin: boolean;
  userId: string;
  role: "admin" | "superadmin";
  frontId: string | null;
}

function makeApp(session: SessionShape): express.Express {
  const app = express();
  app.use(express.json());
  app.use((req: Request, _res: Response, next: NextFunction) => {
    (req as Request & { session: SessionShape }).session = session;
    next();
  });
  registerI18nRoutes(app);
  return app;
}

async function call(
  app: express.Express,
  method: "GET" | "POST" | "PUT" | "DELETE",
  path: string,
  body?: unknown,
): Promise<{ status: number; body: unknown }> {
  return new Promise((resolve) => {
    const server = app.listen(0, () => {
      const port = (server.address() as { port: number }).port;
      const data = body ? JSON.stringify(body) : "";
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (data) headers["Content-Length"] = String(Buffer.byteLength(data));
      const req = http.request(
        { host: "127.0.0.1", port, path, method, headers },
        (res) => {
          let buf = "";
          res.on("data", (c: Buffer) => (buf += c.toString("utf8")));
          res.on("end", () => {
            server.close();
            try { resolve({ status: res.statusCode ?? 0, body: buf ? JSON.parse(buf) : null }); }
            catch { resolve({ status: res.statusCode ?? 0, body: buf }); }
          });
        },
      );
      if (data) req.write(data);
      req.end();
    });
  });
}

describe("i18n routes — front-scope authz", () => {
  it("front-bundet admin får 403 når den leser annen fronts config", async () => {
    const app = makeApp({ isAdmin: true, userId: "u1", role: "admin", frontId: FRONT_A });
    const r = await call(app, "GET", `/api/admin/i18n/fronts/${FRONT_B}/config`);
    assert.equal(r.status, 403);
  });

  it("front-bundet admin får 403 når den prøver PUT på annen front", async () => {
    const app = makeApp({ isAdmin: true, userId: "u1", role: "admin", frontId: FRONT_A });
    const r = await call(app, "PUT", `/api/admin/i18n/fronts/${FRONT_B}/config`, {
      baseCurrency: "NOK",
      supportedCurrencies: ["NOK"],
      defaultLocale: "nb-NO",
      supportedLocales: ["nb-NO"],
      rateMode: "manual",
      manualRates: {},
      priceSuffix: {},
    });
    assert.equal(r.status, 403);
  });

  it("'global' strings-scope krever superadmin uten egen frontId", async () => {
    const adminApp = makeApp({ isAdmin: true, userId: "u1", role: "admin", frontId: FRONT_A });
    const r1 = await call(adminApp, "GET", `/api/admin/i18n/fronts/global/strings`);
    assert.equal(r1.status, 403);

    const scopedSuperApp = makeApp({ isAdmin: true, userId: "s1", role: "superadmin", frontId: FRONT_A });
    const r2 = await call(scopedSuperApp, "GET", `/api/admin/i18n/fronts/global/strings`);
    assert.equal(r2.status, 403);
  });

  it("manuell kurs-skriving krever superadmin", async () => {
    const adminApp = makeApp({ isAdmin: true, userId: "u1", role: "admin", frontId: null });
    const r = await call(adminApp, "POST", `/api/admin/i18n/rates`, {
      baseCurrency: "NOK",
      quoteCurrency: "EUR",
      rate: "0.085",
    });
    assert.equal(r.status, 403);
  });

  it("ECB-sync krever superadmin", async () => {
    const adminApp = makeApp({ isAdmin: true, userId: "u1", role: "admin", frontId: null });
    const r = await call(adminApp, "POST", `/api/admin/i18n/rates/sync`, {});
    assert.equal(r.status, 403);
  });
});
