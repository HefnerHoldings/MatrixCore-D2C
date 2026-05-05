// Task #902 — Tester for admin-API-et som styrer hvilken admin-URL
// storefront-fronten faktisk prater med.
//
// Vi dekker tre scenarioer som ikke fanges av storefront-server-suiten:
//
//   1. PUT /api/admin/storefront-deploy lagrer ny config, setter
//      `restartPending=true` og skriver en `storefront_deploy.update`-
//      audit-rad. Dette er den faktiske "endre admin-URL"-knappen.
//
//   2. POST /api/admin/storefront-deploy/test sin SSRF-guard avviser
//      loopback- og private IP-adresser før noen fetch sendes ut.
//      Hvis denne ryker kan en kompromittert admin probe interne
//      tjenester via vår server.
//
//   3. GET /api/storefront/deploy-config (public bootstrap) returnerer
//      riktig JSON-form (`baseUrl`, `frontSlug`, `distDir`) UTEN auth,
//      slik at storefront-prosessen kan hente verdien ved oppstart.
//
// Krever DATABASE_URL — vi bruker den ekte system_settings-tabellen og
// audit-loggen (som tilsvarer hvordan andre admin-route-tester jobber)
// og rydder etter oss i `after`. Hopper over hvis ingen DB.

import { describe, it, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import { eq, desc } from "drizzle-orm";

import { db } from "../db";
import {
  systemSettings,
  auditLogs,
  SYSTEM_SETTING_KEYS,
} from "@shared/schema";
import {
  registerAdminStorefrontDeployRoutes,
  registerStorefrontDeployBootstrapRoute,
} from "./admin-storefront-deploy";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

const AUDIT_ENTITY = "storefront_deploy_config";
const SETTING_KEY = SYSTEM_SETTING_KEYS.STOREFRONT_DEPLOY_CONFIG;

// Bygger en minimal Express-app som forhåndssetter en admin-session før
// admin-routene mountes. Dette speiler `admin-connectors-audit.test.ts`
// — vi tester selve route-handler-logikken isolert fra `requireAdmin`.
function makeAdminApp(): express.Express {
  const app = express();
  app.use(express.json());
  app.use((req: Request, _res: Response, next: NextFunction) => {
    (req as Request & { session?: Record<string, unknown> }).session = {
      isAdmin: true,
      userId: "test-admin",
      role: "superadmin",
      frontId: null,
    };
    (req as Request & { user?: { id?: string; username?: string } }).user = {
      id: "test-admin",
      username: "test-admin",
    };
    next();
  });
  registerAdminStorefrontDeployRoutes(app);
  registerStorefrontDeployBootstrapRoute(app);
  return app;
}

// Public-only app — verifiserer at bootstrap-ruten ikke krever auth
// (dvs. INGEN session-middleware). Hvis ruten plutselig krever
// requireAdmin må denne testen feile, slik at storefront-prosessen
// fortsatt kan boote uten cookie.
function makePublicApp(): express.Express {
  const app = express();
  app.use(express.json());
  registerStorefrontDeployBootstrapRoute(app);
  return app;
}

interface JsonResponse {
  status: number;
  body: unknown;
  headers: http.IncomingHttpHeaders;
}

function request(
  app: express.Express,
  method: "GET" | "PUT" | "POST",
  path: string,
  body?: unknown,
): Promise<JsonResponse> {
  return new Promise((resolve, reject) => {
    const server = app.listen(0, () => {
      const port = (server.address() as { port: number }).port;
      const data = body === undefined ? null : JSON.stringify(body);
      const headers: Record<string, string | number> = { Accept: "application/json" };
      if (data !== null) {
        headers["Content-Type"] = "application/json";
        headers["Content-Length"] = Buffer.byteLength(data);
      }
      const req = http.request(
        { host: "127.0.0.1", port, path, method, headers },
        (res) => {
          let buf = "";
          res.on("data", (c: Buffer) => (buf += c.toString("utf8")));
          res.on("end", () => {
            server.close();
            const out: JsonResponse = {
              status: res.statusCode ?? 0,
              body: buf,
              headers: res.headers,
            };
            try {
              out.body = buf ? JSON.parse(buf) : null;
            } catch {
              // behold som raw string
            }
            resolve(out);
          });
        },
      );
      req.on("error", (err) => {
        server.close();
        reject(err);
      });
      if (data !== null) req.write(data);
      req.end();
    });
  });
}

async function cleanupStorefrontRows(): Promise<void> {
  await db.delete(auditLogs).where(eq(auditLogs.entityType, AUDIT_ENTITY));
  await db.delete(systemSettings).where(eq(systemSettings.key, SETTING_KEY));
}

describe("admin-storefront-deploy: PUT lagrer ny URL og krever restart", { skip: SKIP }, () => {
  before(async () => {
    await cleanupStorefrontRows();
  });

  after(async () => {
    await cleanupStorefrontRows();
  });

  beforeEach(async () => {
    await cleanupStorefrontRows();
  });

  it("PUT lagrer ny adminBaseUrl, setter restartPending=true og audit-logger", async () => {
    const app = makeAdminApp();
    const res = await request(app, "PUT", "/api/admin/storefront-deploy", {
      adminBaseUrl: "https://new-admin.example/",
      frontSlug: "royal-tan",
      distDir: "/srv/royal-tan",
    });
    assert.equal(res.status, 200);
    const body = res.body as { config: Record<string, unknown> };
    assert.equal(body.config.adminBaseUrl, "https://new-admin.example", "trailing slash skal trimmes");
    assert.equal(body.config.frontSlug, "royal-tan");
    assert.equal(body.config.distDir, "/srv/royal-tan");
    assert.equal(body.config.restartPending, true, "lagring må flagge at restart trengs");
    assert.equal(body.config.updatedBy, "test-admin");
    assert.ok(typeof body.config.updatedAt === "string", "updatedAt skal være timestamp");

    // 1) Persistert i system_settings
    const [row] = await db
      .select()
      .from(systemSettings)
      .where(eq(systemSettings.key, SETTING_KEY));
    assert.ok(row, "system_settings-rad skal være skrevet");
    const persisted = row.value as Record<string, unknown>;
    assert.equal(persisted.adminBaseUrl, "https://new-admin.example");
    assert.equal(persisted.restartPending, true);

    // 2) Audit-rad skrevet med korrekt action
    const audits = await db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.entityType, AUDIT_ENTITY))
      .orderBy(desc(auditLogs.createdAt));
    const updateAudits = audits.filter((a) => a.action === "storefront_deploy.update");
    assert.equal(updateAudits.length, 1, "nøyaktig én update-audit skal skrives");
    const last = updateAudits[0]!;
    assert.equal(last.adminUser, "test-admin");
    assert.equal(last.entityId, "royal-tan");
    const details = (last.details as Record<string, unknown>) ?? {};
    const to = (details.to as Record<string, unknown>) ?? {};
    assert.equal(to.adminBaseUrl, "https://new-admin.example");
    assert.equal(to.frontSlug, "royal-tan");
  });

  it("PUT avviser unsafe URL (loopback) før noe lagres — SSRF-guard", async () => {
    const app = makeAdminApp();
    const res = await request(app, "PUT", "/api/admin/storefront-deploy", {
      adminBaseUrl: "https://127.0.0.1/admin",
      frontSlug: "royal-tan",
      distDir: "",
    });
    assert.equal(res.status, 400);
    const body = res.body as { error: string; message?: string };
    assert.equal(body.error, "unsafe_url");
    assert.match(body.message ?? "", /intern IP|localhost/i);

    // Ingen rad skal være persistert siden lagringen ble avvist før
    // setSystemSetting-kallet.
    const rows = await db
      .select()
      .from(systemSettings)
      .where(eq(systemSettings.key, SETTING_KEY));
    assert.equal(rows.length, 0, "ingen rad skal lagres ved unsafe_url");

    const audits = await db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.entityType, AUDIT_ENTITY));
    assert.equal(audits.length, 0, "ingen audit ved validation-failure");
  });

  it("PUT avviser ugyldig payload (manglende adminBaseUrl)", async () => {
    const app = makeAdminApp();
    const res = await request(app, "PUT", "/api/admin/storefront-deploy", {
      frontSlug: "royal-tan",
    });
    assert.equal(res.status, 400);
    const body = res.body as { error: string };
    assert.equal(body.error, "invalid_payload");
  });
});

describe("admin-storefront-deploy: SSRF-guard på POST /test", { skip: SKIP }, () => {
  before(async () => {
    await cleanupStorefrontRows();
    delete process.env.STOREFRONT_DEPLOY_ALLOW_INSECURE;
  });

  after(async () => {
    await cleanupStorefrontRows();
  });

  // Sniffer ut alle utgående HTTPS-kall som testen lager — hvis
  // SSRF-guarden lekker skal vi se en uventet fetch til loopback/privat IP.
  function withFetchSpy<T>(fn: () => Promise<T>): Promise<{ result: T; calls: string[] }> {
    return (async () => {
      const original = globalThis.fetch;
      const calls: string[] = [];
      globalThis.fetch = (async (input: unknown, init?: unknown) => {
        const url =
          typeof input === "string"
            ? input
            : input instanceof URL
              ? input.toString()
              : (input as { url?: string })?.url ?? String(input);
        calls.push(url);
        return await (original as typeof fetch)(input as RequestInfo, init as RequestInit);
      }) as unknown as typeof fetch;
      try {
        const result = await fn();
        return { result, calls };
      } finally {
        globalThis.fetch = original;
      }
    })();
  }

  it("loopback (127.0.0.1) avvises med tydelig feilmelding", async () => {
    const app = makeAdminApp();
    const { result, calls } = await withFetchSpy(() =>
      request(app, "POST", "/api/admin/storefront-deploy/test", {
        adminBaseUrl: "https://127.0.0.1:9000",
        frontSlug: "royal-tan",
      }),
    );
    assert.equal(result.status, 200);
    const body = result.body as { ok: boolean; error: string | null };
    assert.equal(body.ok, false, "loopback skal aldri rapporteres som ok");
    assert.match(body.error ?? "", /intern IP|localhost/i);
    // Verifiser at vi ALDRI åpnet noen tilkobling — guarden skal stoppe
    // før fetch sendes ut.
    assert.equal(calls.length, 0, "ingen fetch skal skje når guarden tar URL-en");
  });

  it("private IPv4 (10.x) avvises", async () => {
    const app = makeAdminApp();
    const { result, calls } = await withFetchSpy(() =>
      request(app, "POST", "/api/admin/storefront-deploy/test", {
        adminBaseUrl: "https://10.0.0.5",
        frontSlug: "royal-tan",
      }),
    );
    assert.equal(result.status, 200);
    const body = result.body as { ok: boolean; error: string | null };
    assert.equal(body.ok, false);
    assert.match(body.error ?? "", /intern IP/i);
    assert.equal(calls.length, 0);
  });

  it("private IPv4 (192.168.x.x) avvises", async () => {
    const app = makeAdminApp();
    const { result, calls } = await withFetchSpy(() =>
      request(app, "POST", "/api/admin/storefront-deploy/test", {
        adminBaseUrl: "https://192.168.1.10",
        frontSlug: "royal-tan",
      }),
    );
    assert.equal(result.status, 200);
    const body = result.body as { ok: boolean; error: string | null };
    assert.equal(body.ok, false);
    assert.match(body.error ?? "", /intern IP/i);
    assert.equal(calls.length, 0);
  });

  it("link-local (169.254.x.x — AWS metadata) avvises", async () => {
    const app = makeAdminApp();
    const { result, calls } = await withFetchSpy(() =>
      request(app, "POST", "/api/admin/storefront-deploy/test", {
        adminBaseUrl: "https://169.254.169.254/latest/meta-data/",
        frontSlug: "royal-tan",
      }),
    );
    assert.equal(result.status, 200);
    const body = result.body as { ok: boolean; error: string | null };
    assert.equal(body.ok, false);
    assert.match(body.error ?? "", /intern IP/i);
    assert.equal(calls.length, 0);
  });

  it("`localhost` avvises", async () => {
    const app = makeAdminApp();
    const { result, calls } = await withFetchSpy(() =>
      request(app, "POST", "/api/admin/storefront-deploy/test", {
        adminBaseUrl: "https://localhost:5000",
        frontSlug: "royal-tan",
      }),
    );
    assert.equal(result.status, 200);
    const body = result.body as { ok: boolean; error: string | null };
    assert.equal(body.ok, false);
    assert.match(body.error ?? "", /localhost/i);
    assert.equal(calls.length, 0);
  });

  it("`.internal`-suffiks avvises", async () => {
    const app = makeAdminApp();
    const { result, calls } = await withFetchSpy(() =>
      request(app, "POST", "/api/admin/storefront-deploy/test", {
        adminBaseUrl: "https://orchestrator.internal",
        frontSlug: "royal-tan",
      }),
    );
    assert.equal(result.status, 200);
    const body = result.body as { ok: boolean; error: string | null };
    assert.equal(body.ok, false);
    assert.match(body.error ?? "", /interne domener/i);
    assert.equal(calls.length, 0);
  });

  it("http:// avvises (krever https)", async () => {
    const app = makeAdminApp();
    const { result } = await withFetchSpy(() =>
      request(app, "POST", "/api/admin/storefront-deploy/test", {
        adminBaseUrl: "http://admin.example.com",
        frontSlug: "royal-tan",
      }),
    );
    assert.equal(result.status, 200);
    const body = result.body as { ok: boolean; error: string | null };
    assert.equal(body.ok, false);
    assert.match(body.error ?? "", /https/i);
  });
});

describe("admin-storefront-deploy: GET /api/admin/storefront-deploy restart-historikk", { skip: SKIP }, () => {
  before(async () => {
    await cleanupStorefrontRows();
  });

  after(async () => {
    await cleanupStorefrontRows();
  });

  beforeEach(async () => {
    await cleanupStorefrontRows();
  });

  // Task #913 — `lastVerifiedRestartAt` skal speile siste RESTART_COMPLETED
  // GLOBALT — ikke bare innenfor de 10 nyeste restart-eventene. Hvis vi
  // har 12 RESTART_FAILED på rad etter en (eldre) RESTART_COMPLETED, må
  // KPI-en fortsatt finne den faktiske siste-verifiserte timestampen.
  it("`lastVerifiedRestartAt` finner ekte siste verifiserte restart selv når den ligger utenfor de 10 nyeste eventene", async () => {
    // 1) Eldste event: én RESTART_COMPLETED for 2 timer siden.
    const verifiedAt = new Date(Date.now() - 2 * 60 * 60 * 1000);
    await db.insert(auditLogs).values({
      adminUser: "test-admin",
      action: "storefront_deploy.restart_completed",
      entityType: AUDIT_ENTITY,
      entityId: "royal-tan",
      details: {},
      createdAt: verifiedAt,
    });

    // 2) 12 nyere RESTART_FAILED-events (fyller hele "topp 10"-vinduet).
    for (let i = 0; i < 12; i += 1) {
      await db.insert(auditLogs).values({
        adminUser: "test-admin",
        action: "storefront_deploy.restart_failed",
        entityType: AUDIT_ENTITY,
        entityId: "royal-tan",
        details: { attempt: i + 1 },
        createdAt: new Date(Date.now() - (10 - i) * 60 * 1000),
      });
    }

    const app = makeAdminApp();
    const res = await request(app, "GET", "/api/admin/storefront-deploy");
    assert.equal(res.status, 200);
    const body = res.body as {
      restartEvents: Array<{ action: string }>;
      lastVerifiedRestartAt: string | null;
    };
    // Tidslinjen er capped til 10 og skal IKKE inneholde COMPLETED-eventet
    // siden 12 nyere FAILED-events fyller vinduet.
    assert.equal(body.restartEvents.length, 10);
    assert.ok(
      body.restartEvents.every((e) => e.action === "storefront_deploy.restart_failed"),
      "topp 10 skal nå være kun feilede forsøk",
    );
    // KPI-en må likevel finne den ekte sist-verifiserte timestampen.
    assert.ok(body.lastVerifiedRestartAt, "lastVerifiedRestartAt skal ikke være null");
    assert.equal(
      new Date(body.lastVerifiedRestartAt!).getTime(),
      verifiedAt.getTime(),
      "lastVerifiedRestartAt skal peke til den eldste RESTART_COMPLETED",
    );
  });

  it("`lastVerifiedRestartAt` er null når ingen RESTART_COMPLETED finnes", async () => {
    const app = makeAdminApp();
    const res = await request(app, "GET", "/api/admin/storefront-deploy");
    assert.equal(res.status, 200);
    const body = res.body as { lastVerifiedRestartAt: string | null };
    assert.equal(body.lastVerifiedRestartAt, null);
  });
});

describe("storefront bootstrap: GET /api/storefront/deploy-config (public)", { skip: SKIP }, () => {
  before(async () => {
    await cleanupStorefrontRows();
  });

  after(async () => {
    await cleanupStorefrontRows();
  });

  it("svarer 200 uten auth med default JSON-form når ingenting er lagret", async () => {
    const app = makePublicApp();
    const res = await request(app, "GET", "/api/storefront/deploy-config");
    assert.equal(res.status, 200, "bootstrap-ruten skal IKKE kreve admin-cookie");
    const body = res.body as Record<string, unknown>;
    // Default-config: tom adminBaseUrl ⇒ baseUrl=null, slug=royal-tan,
    // distDir="" ⇒ distDir=null.
    assert.deepEqual(body, {
      baseUrl: null,
      frontSlug: "royal-tan",
      distDir: null,
    });
    const cache = res.headers["cache-control"] ?? "";
    assert.match(String(cache), /no-cache/);
  });

  it("speiler verdien som admin nettopp lagret via PUT", async () => {
    // Lagre via admin-API-et og hent ut igjen via public bootstrap-ruten
    // — det er den faktiske flyten storefront-prosessen bruker.
    const adminApp = makeAdminApp();
    const putRes = await request(adminApp, "PUT", "/api/admin/storefront-deploy", {
      adminBaseUrl: "https://new-admin.example",
      frontSlug: "royal-tan",
      distDir: "/srv/royal-tan/dist",
    });
    assert.equal(putRes.status, 200);

    const publicApp = makePublicApp();
    const getRes = await request(publicApp, "GET", "/api/storefront/deploy-config");
    assert.equal(getRes.status, 200);
    const body = getRes.body as Record<string, unknown>;
    assert.equal(body.baseUrl, "https://new-admin.example");
    assert.equal(body.frontSlug, "royal-tan");
    assert.equal(body.distDir, "/srv/royal-tan/dist");
  });

  it("returnerer kun bootstrap-feltene — ingen restartPending/updatedBy lekker", async () => {
    const adminApp = makeAdminApp();
    await request(adminApp, "PUT", "/api/admin/storefront-deploy", {
      adminBaseUrl: "https://leak-test.example",
      frontSlug: "royal-tan",
      distDir: "",
    });

    const publicApp = makePublicApp();
    const res = await request(publicApp, "GET", "/api/storefront/deploy-config");
    const body = res.body as Record<string, unknown>;
    // Kontrakten er stabil — storefront-prosessen forventer bare disse 3
    // feltene. Hvis vi senere legger til flere må vi versjonere endpointet.
    assert.deepEqual(Object.keys(body).sort(), ["baseUrl", "distDir", "frontSlug"]);
    assert.ok(!("restartPending" in body), "interne admin-felter skal ikke eksponeres");
    assert.ok(!("updatedBy" in body));
    assert.ok(!("health" in body));
  });
});
