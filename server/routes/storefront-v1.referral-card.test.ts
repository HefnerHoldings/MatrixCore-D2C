// Task #787 — Tester for verve-bilde-kort-endepunktene.

import { describe, it, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import type { NextFunction, Request, Response } from "express";

import { registerStorefrontV1Routes } from "./storefront-v1";
import {
  STOREFRONT_API_BASE,
  referralSharePayloadResponse,
} from "@shared/contracts/storefront-v1";
import {
  buildSvg,
  computeEtag,
  renderReferralCard,
  _resetReferralCardCacheForTests,
} from "../services/referral-card-renderer";

const FRONT_A = {
  id: "front-uuid-a",
  slug: "royal-tan",
  name: "Ditt Produkt",
  isDefault: true,
  isActive: true,
};
const FRONT_B = {
  id: "front-uuid-b",
  slug: "vita-pura",
  name: "Ditt Selskap",
  isDefault: false,
  isActive: true,
};

function makeApp(front: typeof FRONT_A): express.Express {
  const app = express();
  app.use(express.json());
  app.set("trust proxy", true);
  app.use((req: Request, _res: Response, next: NextFunction) => {
    (req as Request & { front?: unknown }).front = { front, source: "test" };
    next();
  });
  registerStorefrontV1Routes(app);
  return app;
}

interface RawResponse {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: Buffer;
}

async function request(
  app: express.Express,
  path: string,
  headers: Record<string, string> = {},
): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    const server = app.listen(0, () => {
      const port = (server.address() as { port: number }).port;
      const req = http.request(
        {
          host: "127.0.0.1",
          port,
          path,
          method: "GET",
          headers: { host: "shop.example.com", ...headers },
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (c: Buffer) => chunks.push(c));
          res.on("end", () => {
            server.close();
            resolve({
              status: res.statusCode ?? 0,
              headers: res.headers,
              body: Buffer.concat(chunks),
            });
          });
          res.on("error", (err) => {
            server.close();
            reject(err);
          });
        },
      );
      req.on("error", (err) => {
        server.close();
        reject(err);
      });
      req.end();
    });
  });
}

describe("Verve-bilde-kort (Task #787)", () => {
  before(() => {
    _resetReferralCardCacheForTests();
  });
  after(() => {
    _resetReferralCardCacheForTests();
  });
  beforeEach(() => {
    _resetReferralCardCacheForTests();
  });

  it("renderer PNG-bilde med riktig magic bytes for gyldig kode", async () => {
    const card = await renderReferralCard({ code: "ABCD2345", firstName: "Kari" });
    assert.equal(card.contentType, "image/png");
    assert.ok(card.png.length > 100, "PNG burde være ikke-trivielt stor");
    // PNG magic: 89 50 4E 47 0D 0A 1A 0A
    assert.equal(card.png[0], 0x89);
    assert.equal(card.png[1], 0x50);
    assert.equal(card.png[2], 0x4e);
    assert.equal(card.png[3], 0x47);
    assert.match(card.etag, /^"[a-f0-9]{32}"$/);
  });

  it("returnerer 200 PNG, etag og cache-header på første kall", async () => {
    const app = makeApp(FRONT_A);
    const res = await request(app, `${STOREFRONT_API_BASE}/referral/card/ABCD2345.png?name=Kari`);
    assert.equal(res.status, 200);
    assert.equal(res.headers["content-type"], "image/png");
    assert.match(String(res.headers["etag"] ?? ""), /^"[a-f0-9]{32}"$/);
    assert.match(String(res.headers["cache-control"] ?? ""), /max-age=86400/);
    assert.equal(res.body[0], 0x89);
    assert.equal(res.body[3], 0x47);
  });

  it("returnerer 304 Not Modified når If-None-Match matcher etag", async () => {
    const app = makeApp(FRONT_A);
    const first = await request(app, `${STOREFRONT_API_BASE}/referral/card/ZXY99988.png`);
    const etag = String(first.headers["etag"]);
    assert.equal(first.status, 200);
    const second = await request(
      app,
      `${STOREFRONT_API_BASE}/referral/card/ZXY99988.png`,
      { "If-None-Match": etag },
    );
    assert.equal(second.status, 304);
    assert.equal(second.body.length, 0);
  });

  it("returnerer 400 for ugyldig verve-kode (spesialtegn / for lang)", async () => {
    const app = makeApp(FRONT_A);
    const res1 = await request(app, `${STOREFRONT_API_BASE}/referral/card/abc$$.png`);
    assert.equal(res1.status, 400);
    const res2 = await request(
      app,
      `${STOREFRONT_API_BASE}/referral/card/${"A".repeat(40)}.png`,
    );
    assert.equal(res2.status, 400);
  });

  it("share-payload returnerer kontrakt-gyldig respons med absolute URL og imageUrl", async () => {
    const app = makeApp(FRONT_A);
    const res = await request(
      app,
      `${STOREFRONT_API_BASE}/referral/share-payload?code=KODE2345&name=Kari`,
    );
    assert.equal(res.status, 200);
    const body = JSON.parse(res.body.toString("utf8"));
    const parsed = referralSharePayloadResponse.safeParse(body);
    assert.ok(parsed.success, `Brøt kontrakt: ${parsed.success ? "" : JSON.stringify(parsed.error.issues)}`);
    assert.equal(parsed.data.code, "KODE2345");
    assert.match(parsed.data.url, /shop\.example\.com/);
    assert.match(parsed.data.url, /ref=KODE2345/);
    assert.match(parsed.data.url, /utm_campaign=royal-tan/);
    assert.match(parsed.data.imageUrl, /\/referral\/card\/KODE2345\.png/);
    assert.match(parsed.data.title, /Kari/);
    assert.match(parsed.data.body, /Ditt Produkt/);
  });

  it("share-payload reflekterer aktiv front i brand-tekst og kampanje-utm", async () => {
    const appA = makeApp(FRONT_A);
    const appB = makeApp(FRONT_B);
    const a = JSON.parse((await request(appA, `${STOREFRONT_API_BASE}/referral/share-payload?code=KODE2345`)).body.toString("utf8"));
    const b = JSON.parse((await request(appB, `${STOREFRONT_API_BASE}/referral/share-payload?code=KODE2345`)).body.toString("utf8"));
    assert.match(a.body, /Ditt Produkt/);
    assert.match(b.body, /Ditt Selskap/);
    assert.match(a.url, /utm_campaign=royal-tan/);
    assert.match(b.url, /utm_campaign=vita-pura/);
  });

  it("buildSvg + computeEtag er deterministisk per (kode, navn, mal)", () => {
    const svg1 = buildSvg({ code: "DETERM23", firstName: "Per" });
    const svg2 = buildSvg({ code: "DETERM23", firstName: "Per" });
    const svg3 = buildSvg({ code: "DETERM23", firstName: "Lise" });
    assert.equal(computeEtag(svg1), computeEtag(svg2));
    assert.notEqual(computeEtag(svg1), computeEtag(svg3));
    assert.match(svg1, /DETERM23/);
    assert.match(svg1, /Per har en gave til deg/);
    assert.match(svg3, /Lise har en gave til deg/);
  });

  it("share-payload avviser kode med spesialtegn", async () => {
    const app = makeApp(FRONT_A);
    const res = await request(app, `${STOREFRONT_API_BASE}/referral/share-payload?code=bad%24code`);
    assert.equal(res.status, 400);
  });

  it("/referral/me krever signert token når orderId er gitt (IDOR-beskyttelse)", async () => {
    const app = makeApp(FRONT_A);
    // Uten token -> 403
    const noToken = await request(app, `${STOREFRONT_API_BASE}/referral/me?orderId=any-order-id`);
    assert.equal(noToken.status, 403, `Forventet 403 uten token, fikk ${noToken.status}`);
    // Med tilfeldig/ugyldig token -> 403
    const badToken = await request(app, `${STOREFRONT_API_BASE}/referral/me?orderId=any-order-id&token=tilfeldig-token-fra-angriper`);
    assert.equal(badToken.status, 403, `Forventet 403 med ugyldig token, fikk ${badToken.status}`);
  });

  it("share-payload faller tilbake til frontens kanoniske domene ved Host-injisering", async () => {
    // Front med eksplisitt domain — request fra ukjent host skal IKKE
    // brukes; URL-en må vise frontens registrerte domene.
    const frontWithDomain = { ...FRONT_A, domain: "shop.royaltan.no", hostAliases: [] as string[] };
    const app = makeApp(frontWithDomain);
    const res = await request(
      app,
      `${STOREFRONT_API_BASE}/referral/share-payload?code=KODE2345`,
      { host: "evil.attacker.example" },
    );
    assert.equal(res.status, 200);
    const body = JSON.parse(res.body.toString("utf8"));
    assert.match(body.url, /shop\.royaltan\.no/);
    assert.ok(!body.url.includes("evil.attacker"), `Forventet ingen evil-host i URL, fikk: ${body.url}`);
    assert.match(body.imageUrl, /shop\.royaltan\.no/);
  });
});
