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
import { connectorsInstalled, connectorAuditLog, connectorSecrets } from "@shared/schema/connectors";
import { accountingConnectors } from "@shared/schema/accounting";
import { registerConnector, clearRegistryForTests } from "../services/connectors/registry";
import { _resetCachedKeyForTests, setSecret, getSecret } from "../services/connectors/secret-store";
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

// =====================================================================
// Task #506 — GET /installed har `vault`-status og POST /:id/migrate-secrets
// trigger migrering med audit-spor.
// =====================================================================
async function getJson(app: express.Express, path: string): Promise<{ status: number; body: unknown }> {
  return new Promise((resolve) => {
    const server = app.listen(0, () => {
      const port = (server.address() as { port: number }).port;
      const req = http.request(
        { host: "127.0.0.1", port, path, method: "GET" },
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
      req.end();
    });
  });
}

describe("admin-connectors vault-status og per-rad migrering (Task #506)", { skip: SKIP }, () => {
  let installedId = "";

  before(async () => {
    delete process.env.CONNECTOR_MASTER_KEY;
    if (process.env.NODE_ENV === "production") process.env.NODE_ENV = "test";
    _resetCachedKeyForTests();
    clearRegistryForTests();
    // Stub-connector med to påkrevde secret-felter.
    registerConnector({
      kind: "data",
      provider: "vault-status-stub",
      displayName: "Vault-status-stub",
      description: "Stub for vault-status-test",
      requiredConfigFields: [
        { key: "endpoint", label: "Endpoint", type: "text", required: true },
        { key: "api_key", label: "API key", type: "secret", required: true, isSecret: true },
        { key: "shared_secret", label: "Shared secret", type: "secret", required: true, isSecret: true },
      ],
      supportsWebhooks: false,
      supportsTest: false,
      async testConnection() { return { ok: true }; },
    });
    const [row] = await db.insert(connectorsInstalled).values({
      kind: "data",
      provider: "vault-status-stub",
      displayName: "Vault-status-installasjon",
      status: "inactive",
      config: { endpoint: "https://example.test" },
    }).returning();
    installedId = row.id;
  });

  after(async () => {
    if (!installedId) return;
    await db.delete(connectorSecrets).where(eq(connectorSecrets.connectorId, installedId));
    await db.delete(connectorAuditLog).where(eq(connectorAuditLog.connectorId, installedId));
    await db.delete(connectorsInstalled).where(eq(connectorsInstalled.id, installedId));
  });

  it("GET /installed: rapporterer allInVault=false når secrets mangler, =true når begge er satt", async () => {
    const app = makeApp();
    // Ingen secrets i hvelvet ennå — allInVault skal være false.
    const r1 = await getJson(app, "/api/admin/connectors/installed");
    assert.equal(r1.status, 200);
    const list1 = (r1.body as { installed: Array<{ id: string; vault: { allInVault: boolean; missingKeys: string[]; vaultedKeys: string[] } }> }).installed;
    const our1 = list1.find((i) => i.id === installedId);
    assert.ok(our1, "vår test-rad skal være med i listen");
    assert.equal(our1!.vault.allInVault, false, "ingen secrets ennå → allInVault=false");
    assert.deepEqual(our1!.vault.missingKeys.sort(), ["api_key", "shared_secret"]);
    assert.deepEqual(our1!.vault.vaultedKeys, []);

    // Legg én secret — fortsatt ikke alle.
    await setSecret(installedId, "api_key", "sk_test_abc");
    const r2 = await getJson(app, "/api/admin/connectors/installed");
    const list2 = (r2.body as { installed: Array<{ id: string; vault: { allInVault: boolean; missingKeys: string[]; vaultedKeys: string[] } }> }).installed;
    const our2 = list2.find((i) => i.id === installedId)!;
    assert.equal(our2.vault.allInVault, false);
    assert.deepEqual(our2.vault.vaultedKeys, ["api_key"]);
    assert.deepEqual(our2.vault.missingKeys, ["shared_secret"]);

    // Legg den siste — nå skal alle ligge i hvelvet.
    await setSecret(installedId, "shared_secret", "shsec_xyz");
    const r3 = await getJson(app, "/api/admin/connectors/installed");
    const list3 = (r3.body as { installed: Array<{ id: string; vault: { allInVault: boolean; missingKeys: string[]; vaultedKeys: string[] } }> }).installed;
    const our3 = list3.find((i) => i.id === installedId)!;
    assert.equal(our3.vault.allInVault, true);
    assert.deepEqual(our3.vault.missingKeys, []);
  });

  it("POST /:id/migrate-secrets: skriver audit-rad med actorUserId selv uten legacy-data", async () => {
    const app = makeApp();
    // Slett audit-rader fra forrige test først.
    await db.delete(connectorAuditLog).where(eq(connectorAuditLog.connectorId, installedId));

    const res = await postJson(app, "POST", `/api/admin/connectors/${installedId}/migrate-secrets`, {});
    assert.equal(res.status, 200);
    const body = res.body as { ok: boolean; report: { scannedRows: number; failedFields: number } };
    assert.equal(body.ok, true);
    assert.equal(body.report.scannedRows, 0, "ingen legacy-rader for denne id-en");
    assert.equal(body.report.failedFields, 0);

    const audits = await db.select().from(connectorAuditLog)
      .where(eq(connectorAuditLog.connectorId, installedId))
      .orderBy(desc(connectorAuditLog.createdAt));
    const last = audits[0];
    assert.equal(last.action, "secrets_migrated", "audit-action skal være secrets_migrated");
    assert.equal(last.actorUserId, "test-admin", "actorUserId fra session skal være lagret");
    const details = (last.details as Record<string, unknown>) ?? {};
    assert.equal(details.scannedRows, 0);
  });

  it("POST /:id/migrate-secrets: migrerer faktisk legacy accounting-rad inn i hvelvet", async () => {
    // For å teste happy-path: sett opp en legacy accounting-rad og kjør
    // migrate-secrets mot den id-en. Vi gjenbruker tripletex-connectoren
    // siden den er registrert i prod-registry-en.
    const [legacy] = await db.insert(accountingConnectors).values({
      connectorId: "tripletex",
      displayName: "Test Tripletex (route-test)",
      config: {
        consumerToken: "ct_route_test_001",
        employeeToken: "et_route_test_001",
        companyId: "999",
      },
    }).returning();

    try {
      const app = makeApp();
      const res = await postJson(app, "POST", `/api/admin/connectors/${legacy.id}/migrate-secrets`, {});
      assert.equal(res.status, 200);
      const body = res.body as { ok: boolean; report: { scannedRows: number; migratedFields: number } };
      assert.equal(body.ok, true);
      assert.ok(body.report.scannedRows >= 1);
      assert.ok(body.report.migratedFields >= 1, "minst én secret skal være migrert");

      // Secret er flyttet inn i hvelvet — vi kan lese den ut igjen.
      const ct = await getSecret(legacy.id, "consumerToken");
      assert.equal(ct, "ct_route_test_001");

      // Audit-rad er skrevet med actorUserId=test-admin.
      const audits = await db.select().from(connectorAuditLog)
        .where(eq(connectorAuditLog.connectorId, legacy.id))
        .orderBy(desc(connectorAuditLog.createdAt));
      const migratedAudit = audits.find((a) => a.action === "secrets_migrated");
      assert.ok(migratedAudit, "secrets_migrated audit-rad skal eksistere");
      assert.equal(migratedAudit!.actorUserId, "test-admin");
    } finally {
      await db.delete(connectorSecrets).where(eq(connectorSecrets.connectorId, legacy.id));
      await db.delete(connectorAuditLog).where(eq(connectorAuditLog.connectorId, legacy.id));
      await db.delete(accountingConnectors).where(eq(accountingConnectors.id, legacy.id));
    }
  });
});

// =====================================================================
// Task #521 — GET /api/admin/connectors/:id/audit-log returnerer
// paginert tidslinje (50 rader pr. side) som UI-en bruker for å vise
// hvem som migrerte hemmeligheter og når.
// =====================================================================
describe("admin-connectors GET /:id/audit-log paginert (Task #521)", { skip: SKIP }, () => {
  let installedId = "";

  before(async () => {
    delete process.env.CONNECTOR_MASTER_KEY;
    if (process.env.NODE_ENV === "production") process.env.NODE_ENV = "test";
    _resetCachedKeyForTests();
    clearRegistryForTests();
    registerConnector({
      kind: "data",
      provider: "audit-log-pagination-stub",
      displayName: "Audit-log-pagination-stub",
      description: "Stub for pagination-test",
      requiredConfigFields: [
        { key: "endpoint", label: "Endpoint", type: "text", required: true },
      ],
      supportsWebhooks: false,
      supportsTest: false,
      async testConnection() { return { ok: true }; },
    });
    const [row] = await db.insert(connectorsInstalled).values({
      kind: "data",
      provider: "audit-log-pagination-stub",
      displayName: "Audit-log-pagination-installasjon",
      status: "inactive",
      config: {},
    }).returning();
    installedId = row.id;
  });

  after(async () => {
    if (!installedId) return;
    await db.delete(connectorAuditLog).where(eq(connectorAuditLog.connectorId, installedId));
    await db.delete(connectorsInstalled).where(eq(connectorsInstalled.id, installedId));
  });

  it("returnerer maks 50 pr. side, riktig hasMore/total og blar med ?page=", async () => {
    // Sett opp 60 audit-rader så vi får 2 sider. Vi bruker spread av
    // sekunder slik at desc(createdAt)-sorteringen er deterministisk.
    const baseTime = Date.now() - 60 * 60 * 1000;
    const rows = Array.from({ length: 60 }, (_, i) => ({
      connectorId: installedId,
      action: "secrets_migrated" as const,
      actorUserId: `actor-${i.toString().padStart(2, "0")}`,
      details: { migrated: i },
      createdAt: new Date(baseTime + i * 1000),
    }));
    await db.insert(connectorAuditLog).values(rows);

    const app = makeApp();

    // Side 1: 50 rader, hasMore=true, total=60
    const r1 = await getJson(app, `/api/admin/connectors/${installedId}/audit-log`);
    assert.equal(r1.status, 200);
    const body1 = r1.body as { items: Array<{ id: string; actorUserId: string | null; action: string }>; page: number; pageSize: number; hasMore: boolean; total: number };
    assert.equal(body1.page, 1);
    assert.equal(body1.pageSize, 50);
    assert.equal(body1.total, 60);
    assert.equal(body1.hasMore, true);
    assert.equal(body1.items.length, 50);
    // Den nyeste skal komme først (desc createdAt) → actor-59.
    assert.equal(body1.items[0].actorUserId, "actor-59");
    assert.equal(body1.items[0].action, "secrets_migrated");

    // Side 2: 10 rader, hasMore=false
    const r2 = await getJson(app, `/api/admin/connectors/${installedId}/audit-log?page=2`);
    assert.equal(r2.status, 200);
    const body2 = r2.body as { items: Array<{ id: string; actorUserId: string | null }>; page: number; hasMore: boolean; total: number };
    assert.equal(body2.page, 2);
    assert.equal(body2.total, 60);
    assert.equal(body2.hasMore, false);
    assert.equal(body2.items.length, 10);
    // På side 2 skal de 10 eldste komme — først actor-09, deretter ned til actor-00.
    assert.equal(body2.items[0].actorUserId, "actor-09");
    assert.equal(body2.items[body2.items.length - 1].actorUserId, "actor-00");

    // Side 3: tom side
    const r3 = await getJson(app, `/api/admin/connectors/${installedId}/audit-log?page=3`);
    assert.equal(r3.status, 200);
    const body3 = r3.body as { items: unknown[]; hasMore: boolean; total: number };
    assert.equal(body3.items.length, 0);
    assert.equal(body3.hasMore, false);
    assert.equal(body3.total, 60);
  });

  it("ugyldig ?page= kollapser til side 1 (defensiv parsing)", async () => {
    const app = makeApp();
    const res = await getJson(app, `/api/admin/connectors/${installedId}/audit-log?page=abc`);
    assert.equal(res.status, 200);
    const body = res.body as { page: number };
    assert.equal(body.page, 1);
  });
});
