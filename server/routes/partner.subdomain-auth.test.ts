// Task #954 — Regresjonsvern for partner-portalens cookie- og CORS-oppsett
// på egen subdomene. Tester deler `registerPartnerMiddleware` og
// `partnerCookieConfig` med produksjons-wiringen, så fjerning eller
// omdøping (f.eks. `__Secure-psid` → `__Host-psid`) brytes her.

import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import bcrypt from "bcryptjs";
import { eq, sql } from "drizzle-orm";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

const TEST_ALLOWED_ORIGIN = "https://partner.test.matrixcore.no";
const TEST_BLOCKED_ORIGIN = "https://evil.example.com";
const TEST_COOKIE_DOMAIN = ".test.matrixcore.no";

const PREV = {
  allowed: process.env.PARTNER_ALLOWED_ORIGINS,
  domain: process.env.PARTNER_COOKIE_DOMAIN,
  nodeEnv: process.env.NODE_ENV,
};

process.env.PARTNER_ALLOWED_ORIGINS = TEST_ALLOWED_ORIGIN;
process.env.PARTNER_COOKIE_DOMAIN = TEST_COOKIE_DOMAIN;
if (process.env.NODE_ENV !== "production") process.env.NODE_ENV = "development";

const { registerPartnerMiddleware, csrfProtection } = await import("../routes");
const { partnerCookieConfig } = await import("../auth");
const { registerPartnerRoutes } = await import("./partner");
const { db } = await import("../db");
const { partners } = await import("@shared/schema");

interface RawResponse {
  status: number;
  headers: import("http").IncomingHttpHeaders;
  body: string;
}

function buildApp(): express.Express {
  const app = express();
  // Bruk produksjons-wiringen for partner-middleware. Hvis
  // `registerPartnerMiddleware` slutter å mounte `partnerCors`, vil
  // OPTIONS-testen feile.
  registerPartnerMiddleware(app);
  app.use(csrfProtection);
  app.use(express.json());
  registerPartnerRoutes(app);
  return app;
}

async function request(
  app: express.Express,
  method: string,
  path: string,
  opts: { origin?: string; body?: unknown } = {},
): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    const server = app.listen(0, () => {
      const port = (server.address() as { port: number }).port;
      const data = opts.body !== undefined ? JSON.stringify(opts.body) : undefined;
      const headers: Record<string, string> = { host: "admin.test.matrixcore.no" };
      if (opts.origin) headers["Origin"] = opts.origin;
      if (data) {
        headers["Content-Type"] = "application/json";
        headers["Content-Length"] = String(Buffer.byteLength(data));
      }
      const req = http.request(
        { host: "127.0.0.1", port, path, method, headers },
        (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (c: Buffer) => chunks.push(c));
          res.on("end", () => {
            server.close();
            resolve({
              status: res.statusCode ?? 0,
              headers: res.headers,
              body: Buffer.concat(chunks).toString("utf8"),
            });
          });
        },
      );
      req.on("error", (err) => { server.close(); reject(err); });
      if (data) req.write(data);
      req.end();
    });
  });
}

function findSessionCookie(setCookie: string[]): string | undefined {
  return setCookie.find((c) =>
    /^(?:__Secure-)?psid=/.test(c.split(";")[0]?.trim() ?? ""),
  );
}

function getSetCookies(headers: import("http").IncomingHttpHeaders): string[] {
  const raw = headers["set-cookie"];
  if (Array.isArray(raw)) return raw;
  return raw ? [String(raw)] : [];
}

describe("partner-cookie + CORS på egen subdomene (integrasjon)", { skip: SKIP }, () => {
  let app: express.Express;
  const TEST_EMAIL = `task954-partner-${Date.now()}@example.com`;
  const TEST_PASSWORD = "test-password-task954";

  before(async () => {
    if (!HAS_DB) return;
    // connect-pg-simple bruker en hardkodet PK-constraint-navn
    // (`session_pkey`) som kolliderer med eksisterende `session`-tabell.
    // Pre-create tabellen med eget PK-navn slik at ensure-steget hopper over.
    await db.execute(sql.raw(`
      CREATE TABLE IF NOT EXISTS "partner_session" (
        "sid" varchar NOT NULL,
        "sess" json NOT NULL,
        "expire" timestamp(6) NOT NULL,
        CONSTRAINT "partner_session_pkey" PRIMARY KEY ("sid")
      );
      CREATE INDEX IF NOT EXISTS "IDX_partner_session_expire" ON "partner_session" ("expire");
    `));
    app = buildApp();
    await db.delete(partners).where(eq(partners.email, TEST_EMAIL));
    const passwordHash = await bcrypt.hash(TEST_PASSWORD, 4);
    await db.insert(partners).values({
      name: "Task 954 Test Partner",
      email: TEST_EMAIL,
      passwordHash,
      utmSources: ["task954"],
      isActive: true,
    });
  });

  after(async () => {
    if (HAS_DB) {
      await db.delete(partners).where(eq(partners.email, TEST_EMAIL));
    }
    if (PREV.allowed === undefined) delete process.env.PARTNER_ALLOWED_ORIGINS;
    else process.env.PARTNER_ALLOWED_ORIGINS = PREV.allowed;
    if (PREV.domain === undefined) delete process.env.PARTNER_COOKIE_DOMAIN;
    else process.env.PARTNER_COOKIE_DOMAIN = PREV.domain;
    if (PREV.nodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = PREV.nodeEnv;
  });

  it("OPTIONS /api/partner/login fra allow-listet Origin → 204 + Allow-Credentials", async () => {
    const res = await request(app, "OPTIONS", "/api/partner/login", {
      origin: TEST_ALLOWED_ORIGIN,
    });
    assert.equal(res.status, 204);
    assert.equal(res.headers["access-control-allow-origin"], TEST_ALLOWED_ORIGIN);
    assert.equal(res.headers["access-control-allow-credentials"], "true");
    assert.match(String(res.headers["access-control-allow-methods"] ?? ""), /POST/);
  });

  it("POST /api/partner/login med rett passord setter cookie med riktig navn + Domain", async () => {
    const res = await request(app, "POST", "/api/partner/login", {
      origin: TEST_ALLOWED_ORIGIN,
      body: { email: TEST_EMAIL, password: TEST_PASSWORD },
    });
    assert.equal(res.status, 200, res.body);
    const sessionCookie = findSessionCookie(getSetCookies(res.headers));
    assert.ok(sessionCookie, "login må emitte psid/__Secure-psid cookie");
    assert.ok(
      !/^__Host-/.test(sessionCookie!.split("=")[0] ?? ""),
      "cookien må IKKE ha __Host- prefiks (forbyr Domain= og bryter subdomene-deling)",
    );
    const attrs = sessionCookie!.split(";").map((p) => p.trim());
    const domainAttr = attrs.find((p) => /^domain=/i.test(p));
    assert.ok(domainAttr, `Set-Cookie må sette Domain= når PARTNER_COOKIE_DOMAIN er satt: ${sessionCookie}`);
    assert.equal(domainAttr!.split("=")[1]?.toLowerCase(), TEST_COOKIE_DOMAIN.toLowerCase());
    const pathAttr = attrs.find((p) => /^path=/i.test(p));
    assert.equal(pathAttr?.split("=")[1], "/api/partner");
  });

  it("POST /api/partner/login fra ikke-allow-listet cross-origin → 403", async () => {
    const res = await request(app, "POST", "/api/partner/login", {
      origin: TEST_BLOCKED_ORIGIN,
      body: { email: TEST_EMAIL, password: TEST_PASSWORD },
    });
    assert.equal(res.status, 403);
    const leaked = findSessionCookie(getSetCookies(res.headers));
    assert.equal(leaked, undefined, "blokkert request skal ikke emittere partner-sesjons-cookie");
  });
});

// Test cookie-config-grenen direkte mot `partnerCookieConfig` (samme
// funksjon som `setupPartnerPortalSession` bruker i prod). Dette dekker
// `__Secure-psid`-grenen uten å kreve en TLS-server.
describe("partnerCookieConfig: navnekonvensjon for både dev og prod", () => {
  it("dev: name=psid, secure=false, Domain= speiler PARTNER_COOKIE_DOMAIN", () => {
    const cfg = partnerCookieConfig({
      NODE_ENV: "development",
      PARTNER_COOKIE_DOMAIN: ".vitapura.no",
    } as NodeJS.ProcessEnv);
    assert.equal(cfg.name, "psid");
    assert.equal(cfg.cookie.secure, false);
    assert.equal(cfg.cookie.path, "/api/partner");
    assert.equal(cfg.cookie.domain, ".vitapura.no");
    assert.ok(!cfg.name.startsWith("__Host-"));
  });

  it("prod: name=__Secure-psid, secure=true, Domain= bevart (ikke __Host-)", () => {
    const cfg = partnerCookieConfig({
      NODE_ENV: "production",
      PARTNER_COOKIE_DOMAIN: ".vitapura.no",
    } as NodeJS.ProcessEnv);
    assert.equal(cfg.name, "__Secure-psid");
    assert.equal(cfg.cookie.secure, true);
    assert.equal(cfg.cookie.domain, ".vitapura.no");
    assert.ok(
      !cfg.name.startsWith("__Host-"),
      "prod-navnet må ikke ha __Host- prefiks (forbyr Domain= og bryter subdomene-deling)",
    );
    assert.ok(cfg.name.startsWith("__Secure-"));
  });

  it("uten PARTNER_COOKIE_DOMAIN: ingen Domain-attributt", () => {
    const cfg = partnerCookieConfig({ NODE_ENV: "production" } as NodeJS.ProcessEnv);
    assert.equal(cfg.cookie.domain, undefined);
  });
});

// Task #1559 — Den ordinære integrasjonstesten over kjører med
// NODE_ENV=development fordi `__Secure-`-cookien krever HTTPS for at
// nettleseren (og express-session) skal akseptere/emittere den over
// plain HTTP. For å fange en regresjon hvor noen ved et uhell setter
// `secure: false` eller bytter cookie-navn _kun_ i prod-grenen,
// monterer vi her hele partner-stacken med NODE_ENV=production og lar
// express-session emittere cookien via `trust proxy` +
// `X-Forwarded-Proto: https` (uten å måtte boote en TLS-server).
describe("partner-cookie i prod-modus (integrasjon)", { skip: SKIP }, () => {
  const TEST_EMAIL = `task1559-partner-${Date.now()}@example.com`;
  const TEST_PASSWORD = "test-password-task1559";
  let prodApp: express.Express;
  const PROD_NODE_ENV = process.env.NODE_ENV;
  const PROD_PREV_ALLOWED = process.env.PARTNER_ALLOWED_ORIGINS;
  const PROD_PREV_DOMAIN = process.env.PARTNER_COOKIE_DOMAIN;

  before(async () => {
    if (!HAS_DB) return;
    // Dev-suitens `after` restaurerer (og kan slette) disse env-varene
    // før prod-suiten kjører — sett dem på nytt så partner-CORS-allow-
    // listen og cookie-Domain er på plass.
    process.env.PARTNER_ALLOWED_ORIGINS = TEST_ALLOWED_ORIGIN;
    process.env.PARTNER_COOKIE_DOMAIN = TEST_COOKIE_DOMAIN;
    process.env.NODE_ENV = "production";
    prodApp = express();
    // express-session honorerer `req.secure`, som settes av
    // `app.set('trust proxy', true)` + `X-Forwarded-Proto: https`. Uten
    // dette vil cookie.secure=true forhindre at cookien emittes over
    // testens plain-HTTP-loopback.
    prodApp.set("trust proxy", true);
    registerPartnerMiddleware(prodApp);
    prodApp.use(csrfProtection);
    prodApp.use(express.json());
    registerPartnerRoutes(prodApp);

    await db.delete(partners).where(eq(partners.email, TEST_EMAIL));
    const passwordHash = await bcrypt.hash(TEST_PASSWORD, 4);
    await db.insert(partners).values({
      name: "Task 1559 Test Partner",
      email: TEST_EMAIL,
      passwordHash,
      utmSources: ["task1559"],
      isActive: true,
    });
  });

  after(async () => {
    if (HAS_DB) {
      await db.delete(partners).where(eq(partners.email, TEST_EMAIL));
    }
    if (PROD_NODE_ENV === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = PROD_NODE_ENV;
    if (PROD_PREV_ALLOWED === undefined) delete process.env.PARTNER_ALLOWED_ORIGINS;
    else process.env.PARTNER_ALLOWED_ORIGINS = PROD_PREV_ALLOWED;
    if (PROD_PREV_DOMAIN === undefined) delete process.env.PARTNER_COOKIE_DOMAIN;
    else process.env.PARTNER_COOKIE_DOMAIN = PROD_PREV_DOMAIN;
  });

  it("POST /api/partner/login i prod-modus emitter __Secure-psid med Secure-attributt", async () => {
    const res = await new Promise<RawResponse>((resolve, reject) => {
      const server = prodApp.listen(0, () => {
        const port = (server.address() as { port: number }).port;
        const data = JSON.stringify({ email: TEST_EMAIL, password: TEST_PASSWORD });
        const req = http.request(
          {
            host: "127.0.0.1",
            port,
            path: "/api/partner/login",
            method: "POST",
            headers: {
              host: "admin.test.matrixcore.no",
              Origin: TEST_ALLOWED_ORIGIN,
              "X-Forwarded-Proto": "https",
              "Content-Type": "application/json",
              "Content-Length": String(Buffer.byteLength(data)),
            },
          },
          (response) => {
            const chunks: Buffer[] = [];
            response.on("data", (c: Buffer) => chunks.push(c));
            response.on("end", () => {
              server.close();
              resolve({
                status: response.statusCode ?? 0,
                headers: response.headers,
                body: Buffer.concat(chunks).toString("utf8"),
              });
            });
          },
        );
        req.on("error", (err) => { server.close(); reject(err); });
        req.write(data);
        req.end();
      });
    });

    assert.equal(res.status, 200, res.body);
    const cookies = getSetCookies(res.headers);
    const sessionCookie = cookies.find((c) =>
      /^__Secure-psid=/.test(c.split(";")[0]?.trim() ?? ""),
    );
    assert.ok(
      sessionCookie,
      `prod-login må emitte __Secure-psid cookie, fikk: ${cookies.join(" || ")}`,
    );
    const attrs = sessionCookie!.split(";").map((p) => p.trim());
    assert.ok(
      attrs.some((a) => /^secure$/i.test(a)),
      `__Secure-psid må ha Secure-attributtet i prod: ${sessionCookie}`,
    );
    // Sanity: Domain bevart (cross-subdomene), riktig Path, og cookien
    // har ikke ved et uhell fått __Host- prefiks (som ville forbudt
    // Domain= og brutt subdomene-deling).
    const domainAttr = attrs.find((a) => /^domain=/i.test(a));
    assert.equal(domainAttr?.split("=")[1]?.toLowerCase(), TEST_COOKIE_DOMAIN.toLowerCase());
    const pathAttr = attrs.find((a) => /^path=/i.test(a));
    assert.equal(pathAttr?.split("=")[1], "/api/partner");
    assert.ok(!/^__Host-/.test(sessionCookie!.split("=")[0] ?? ""));
  });
});
