// Task #481 — Regresjonstest: PATCH /api/admin/connectors/:id må aldri lagre
// rå config-verdier (eller verdier for felter merket isSecret) i klartekst,
// hverken i `connectors_installed.config` eller i `connector_audit_log.details`.
//
// Vi tester den faktiske admin-routen ved å bygge en minimal Express-app
// uten requireAdmin (vi mocker den til pass-through), kalle PATCH-endepunktet
// med en payload som inneholder både vanlige og hemmelige felter, og
// verifisere at:
//   1) hemmelige verdier ikke havner i raden
//   2) rå verdier ikke havner i audit-log-detaljene
//
// Krever DATABASE_URL.

import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { eq, desc } from "drizzle-orm";
import express from "express";
import type { NextFunction, Request, Response } from "express";

import { db } from "../db";
import { connectorsInstalled, connectorAuditLog } from "@shared/schema/connectors";
import { registerConnector, clearRegistryForTests } from "../services/connectors/registry";
import { _resetCachedKeyForTests } from "../services/connectors/secret-store";
import { registerAdminConnectorRoutes } from "./admin-connectors";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

// Vi må overstyre requireAdmin før admin-route-registrering. Jukser
// med modul-cachen er fragilt; enklere er å bygge appen og late som om
// admin-tokenet er tilstede — men require-middleware er hentet fra
// '../auth'. Vi løser det med en wrapper-app som setter req.user før
// routeren håndterer ting, og monterer admin-routes etter en mock som
// "godkjenner" alt:
function makeApp(): express.Express {
  const app = express();
  app.use(express.json());
  app.use((req: Request, _res: Response, next: NextFunction) => {
    // requireAdmin sjekker req.session.isAdmin — vi mocker en session
    // her slik at vi kan teste route-handler-logikken isolert.
    (req as Request & { session?: Record<string, unknown> }).session = {
      isAdmin: true,
      userId: "test-admin",
      role: "superadmin",
      frontId: null,
    };
    (req as Request & { user?: { id?: string } }).user = { id: "test-admin" };
    next();
  });
  registerAdminConnectorRoutes(app);
  return app;
}

async function postJson(
  app: express.Express,
  method: "PATCH" | "POST",
  path: string,
  body: unknown,
): Promise<{ status: number; body: unknown }> {
  return new Promise((resolve) => {
    const server = app.listen(0, () => {
      const port = (server.address() as { port: number }).port;
      const data = JSON.stringify(body);
      const req = http.request(
        { host: "127.0.0.1", port, path, method, headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(data) } },
        (res: import("http").IncomingMessage) => {
          let buf = "";
          res.on("data", (c: Buffer) => (buf += c.toString("utf8")));
          res.on("end", () => {
            server.close();
            try { resolve({ status: res.statusCode ?? 0, body: JSON.parse(buf) }); }
            catch { resolve({ status: res.statusCode ?? 0, body: buf }); }
          });
        },
      );
      req.write(data);
      req.end();
    });
  });
}

describe("admin-connectors PATCH: audit-log lekker ikke hemmeligheter", { skip: SKIP }, () => {
  let connectorId = "";

  before(async () => {
    delete process.env.CONNECTOR_MASTER_KEY;
    if (process.env.NODE_ENV === "production") process.env.NODE_ENV = "test";
    _resetCachedKeyForTests();

    clearRegistryForTests();
    registerConnector({
      kind: "data",
      provider: "audit-test-stub",
      displayName: "Audit-test-stub",
      description: "Stub for audit-test",
      requiredConfigFields: [
        { key: "endpoint", label: "Endpoint", type: "text", required: true },
        { key: "api_key", label: "API key", type: "secret", required: true, isSecret: true },
      ],
      supportsWebhooks: false,
      supportsTest: false,
      async testConnection() { return { ok: true }; },
    });

    const [row] = await db.insert(connectorsInstalled).values({
      kind: "data",
      provider: "audit-test-stub",
      displayName: "Audit-test-installasjon",
      status: "inactive",
      config: {},
    }).returning();
    connectorId = row.id;
  });

  after(async () => {
    if (!connectorId) return;
    await db.delete(connectorAuditLog).where(eq(connectorAuditLog.connectorId, connectorId));
    await db.delete(connectorsInstalled).where(eq(connectorsInstalled.id, connectorId));
  });

  it("hemmelige felter strippes fra config OG nevnes ikke med verdi i audit", async () => {
    const app = makeApp();
    const SECRET_VALUE = "supersecret-skal-aldri-lagres-i-klartekst-1234567890";
    const ENDPOINT_VALUE = "https://api.example.com/v1";

    const res = await postJson(app, "PATCH", `/api/admin/connectors/${connectorId}`, {
      displayName: "Endret navn",
      config: {
        endpoint: ENDPOINT_VALUE,
        api_key: SECRET_VALUE, // ← skal strippes
      },
    });
    assert.equal(res.status, 200);

    // 1) Verifiser at api_key ikke ble lagret i config
    const [updated] = await db.select().from(connectorsInstalled).where(eq(connectorsInstalled.id, connectorId));
    const cfg = (updated.config as Record<string, unknown>) ?? {};
    assert.equal(cfg.endpoint, ENDPOINT_VALUE, "endpoint skal være lagret");
    assert.ok(!("api_key" in cfg), "api_key skal være strippet fra config");

    // 2) Verifiser at audit-log ikke inneholder selve secret-verdien
    const audits = await db
      .select()
      .from(connectorAuditLog)
      .where(eq(connectorAuditLog.connectorId, connectorId))
      .orderBy(desc(connectorAuditLog.createdAt));
    assert.ok(audits.length > 0, "audit-rad skal være skrevet");
    const last = audits[0];
    const detailsStr = JSON.stringify(last.details ?? {});
    assert.ok(!detailsStr.includes(SECRET_VALUE), "secret-verdien skal ALDRI havne i audit-detaljene");
    assert.ok(!detailsStr.includes(ENDPOINT_VALUE), "rå config-verdier skal ikke logges");
    // Vi forventer kun sanitisert metadata: changedConfigKeys + strippedSecretKeys
    const details = (last.details as Record<string, unknown>) ?? {};
    assert.deepEqual(details.changedConfigKeys, ["endpoint"], "kun ikke-hemmelige nøkler listes");
    assert.deepEqual(details.strippedSecretKeys, ["api_key"], "strippet hemmelig nøkkel logges");
  });

  it("install: hemmelige felter i config strippes ved POST /install", async () => {
    // Regresjonstest: install-ruten må anvende samme isSecret-stripping
    // som PATCH-ruten. Hvis en klient forsøker å installere en
    // connector med hemmelige config-verdier, må de fjernes før de
    // skrives til connectors_installed.config — og audit-loggen må
    // ikke inneholde rå-verdiene.
    const app = makeApp();
    const SECRET_VALUE = "install-secret-skal-aldri-lagres-9876543210";
    const ENDPOINT_VALUE = "https://install.example.com/api";
    const installRes = await postJson(app, "POST", "/api/admin/connectors/install", {
      kind: "data",
      provider: "audit-test-stub",
      displayName: "Install-test",
      status: "inactive",
      config: {
        endpoint: ENDPOINT_VALUE,
        api_key: SECRET_VALUE, // ← skal strippes
      },
    });
    assert.equal(installRes.status, 201);
    const installedRow = (installRes.body as { connector: { id: string; config: Record<string, unknown> } }).connector;
    assert.ok(installedRow.id, "install skal returnere en rad");
    try {
      // 1) api_key skal IKKE finnes i config etter install
      assert.equal(installedRow.config.endpoint, ENDPOINT_VALUE);
      assert.ok(!("api_key" in installedRow.config), "api_key skal være strippet ved install");
      // 2) Audit-rad for install skal ikke inneholde rå secret-verdi
      const audits = await db.select().from(connectorAuditLog)
        .where(eq(connectorAuditLog.connectorId, installedRow.id))
        .orderBy(desc(connectorAuditLog.createdAt));
      assert.ok(audits.length > 0);
      const detailsStr = JSON.stringify(audits[0].details ?? {});
      assert.ok(!detailsStr.includes(SECRET_VALUE), "secret-verdien skal ALDRI havne i install-audit");
      const details = (audits[0].details as Record<string, unknown>) ?? {};
      assert.deepEqual(details.strippedSecretKeys, ["api_key"], "strippet nøkkel logges i install-audit");
    } finally {
      await db.delete(connectorAuditLog).where(eq(connectorAuditLog.connectorId, installedRow.id));
      await db.delete(connectorsInstalled).where(eq(connectorsInstalled.id, installedRow.id));
    }
  });
});
