// Task #2937 — Unit-test for GET /api/admin/matrixcore/modules/health.
// Bruker test-double for `db` så vi slipper å gå mot Postgres. Verifiserer:
//   1) Responsen har riktig form (Record<moduleId, ModuleHealthEntry>)
//   2) Manglende env-vars gir envOk: false for relevante moduler
//   3) Platform-superadmin får svar (cross-tenant via sentinel-scope)
//   4) Fail-soft: tomme moduler hvis ingen tenant-kontekst
import { describe, it, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import type { Request, Response, NextFunction } from "express";

// Mock-DB FØR vi importerer aggregator/route — execute() returnerer en
// strukturert {rows} basert på SQL-strengen vi får.
type ExecCall = { sql: string };
const execCalls: ExecCall[] = [];
let nextAutomationRows: any[] = [];
let nextConnectorRows: any[] = [];
let nextFeatureToggleRows: any[] = [];
let throwOnAutomation = false;

const fakeTx = {
  execute: async (q: any) => {
    const sqlStr = String(q?.queryChunks?.map((c: any) => c?.value?.[0] ?? c?.value ?? "").join(" ") ?? "");
    execCalls.push({ sql: sqlStr });
    if (sqlStr.includes("automation_runs")) {
      if (throwOnAutomation) throw new Error("simulated automation_runs failure");
      return { rows: nextAutomationRows };
    }
    if (sqlStr.includes("connectors_installed")) {
      return { rows: nextConnectorRows };
    }
    if (sqlStr.includes("feature_toggles")) {
      return { rows: nextFeatureToggleRows };
    }
    return { rows: [] };
  },
};

// Stub db.transaction så withTenantScope() bare kjører callbacken med fakeTx.
const dbModule = await import("../db");
(dbModule.db as any).transaction = async (fn: any) => fn(fakeTx);

// Import EFTER db-stubben er montert.
const { registerAdminMatrixcoreModulesHealthRoutes } = await import("./admin-matrixcore-modules-health");
const { invalidateModulesHealthCache } = await import("../services/matrixcore/modules-health");

function makeApp(tenantContext: any, sessionRole = "admin"): express.Express {
  const app = express();
  app.use(express.json());
  app.use((req: Request, _res: Response, next: NextFunction) => {
    (req as any).session = {
      isAdmin: true,
      userId: "test-admin",
      role: sessionRole,
    };
    (req as any).tenantContext = tenantContext;
    next();
  });
  registerAdminMatrixcoreModulesHealthRoutes(app);
  return app;
}

function call(app: express.Express): Promise<{ status: number; body: any }> {
  return new Promise((resolve, reject) => {
    const server = app.listen(0, () => {
      const port = (server.address() as any).port;
      const req = http.request(
        { host: "127.0.0.1", port, path: "/api/admin/matrixcore/modules/health", method: "GET" },
        (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (c) => chunks.push(c));
          res.on("end", () => {
            server.close();
            const text = Buffer.concat(chunks).toString("utf8");
            try {
              resolve({ status: res.statusCode ?? 0, body: JSON.parse(text) });
            } catch {
              resolve({ status: res.statusCode ?? 0, body: text });
            }
          });
        },
      );
      req.on("error", (e) => {
        server.close();
        reject(e);
      });
      req.end();
    });
  });
}

describe("GET /api/admin/matrixcore/modules/health", () => {
  beforeEach(() => {
    execCalls.length = 0;
    nextAutomationRows = [];
    nextConnectorRows = [];
    nextFeatureToggleRows = [];
    throwOnAutomation = false;
    invalidateModulesHealthCache();
  });

  it("returnerer riktig form med envOk basert på process.env", async () => {
    const prev = process.env.TYPESENSE_HOST;
    const prev2 = process.env.TYPESENSE_API_KEY;
    delete process.env.TYPESENSE_HOST;
    delete process.env.TYPESENSE_API_KEY;
    try {
      const app = makeApp({ tenantId: "tenant-a", roles: ["tenant_owner"] });
      const { status, body } = await call(app);
      assert.equal(status, 200);
      assert.ok(body.modules, "modules-felt mangler");
      // sok-anbefalinger krever TYPESENSE_* — skal være envOk:false
      const sok = body.modules["sok-anbefalinger"];
      assert.ok(sok, "sok-anbefalinger mangler i respons");
      assert.equal(sok.envOk, false);
      assert.equal(sok.lastRunAt, null);
      assert.equal(sok.lastError, null);
      assert.equal(sok.perTenantEnabled, null);
      // baas krever POSTGRES_URL — hvis den er satt skal envOk være true
      const baas = body.modules.baas;
      assert.ok(baas);
      assert.equal(typeof baas.envOk, "boolean");
    } finally {
      if (prev !== undefined) process.env.TYPESENSE_HOST = prev;
      if (prev2 !== undefined) process.env.TYPESENSE_API_KEY = prev2;
    }
  });

  it("eksponerer lastRunAt og lastError fra automation_runs", async () => {
    const isoNow = new Date("2026-05-01T10:00:00Z").toISOString();
    nextAutomationRows = [
      { kind: "segment_recompute", started_at: isoNow, finished_at: isoNow, status: "completed", error_message: null },
      { kind: "audience_anomaly_detection", started_at: isoNow, finished_at: isoNow, status: "failed", error_message: "boom" },
    ];
    const app = makeApp({ tenantId: "tenant-a", roles: ["tenant_owner"] });
    const { status, body } = await call(app);
    assert.equal(status, 200);
    const cdp = body.modules.cdp;
    assert.ok(cdp);
    assert.equal(cdp.lastRunAt, isoNow);
    assert.equal(cdp.lastError, "boom");
  });

  it("platform-superadmin får svar via sentinel-scope", async () => {
    const app = makeApp({ tenantId: null, roles: ["platform_super_admin"] });
    const { status, body } = await call(app);
    assert.equal(status, 200);
    assert.ok(body.modules);
    assert.ok(Object.keys(body.modules).length > 0);
  });

  it("uten tenant-kontekst returneres tom moduler-map (fail-soft)", async () => {
    const app = makeApp(null);
    const { status, body } = await call(app);
    assert.equal(status, 200);
    assert.deepEqual(body, { modules: {} });
  });

  it("lastError følger den NYESTE run-en, ikke første feilet kind", async () => {
    // observability har kinds: daily_night_report, automation_flow, ai_pulse
    // Vi setter en gammel feilet rad og en nyere vellykket — lastError SKAL
    // være null, fordi siste run var ok.
    nextAutomationRows = [
      {
        kind: "daily_night_report",
        started_at: new Date("2026-04-01T10:00:00Z").toISOString(),
        status: "failed",
        error_message: "gammel feil",
      },
      {
        kind: "automation_flow",
        started_at: new Date("2026-05-01T10:00:00Z").toISOString(),
        status: "completed",
        error_message: null,
      },
    ];
    const app = makeApp({ tenantId: "tenant-a", roles: ["tenant_owner"] });
    const { status, body } = await call(app);
    assert.equal(status, 200);
    const obs = body.modules.observability;
    assert.ok(obs);
    assert.equal(obs.lastRunAt, new Date("2026-05-01T10:00:00Z").toISOString());
    assert.equal(obs.lastError, null);
  });

  it("feature_toggles-override styrer perTenantEnabled foran connector-status", async () => {
    nextConnectorRows = [
      // mobile har connectorKind=notification — markert som aktiv
      { kind: "notification", status: "active", front_id: null },
    ];
    // Men admin har eksplisitt slått av modulen via feature_toggles.
    nextFeatureToggleRows = [
      { key: "mobile", mode: "off" },
      { key: "cdp", mode: "on" },
    ];
    const app = makeApp({ tenantId: "tenant-a", roles: ["tenant_owner"] });
    const { status, body } = await call(app);
    assert.equal(status, 200);
    assert.equal(body.modules.mobile.perTenantEnabled, false);
    // cdp har ingen connectorKind men toggle 'on' skal tvinge true.
    assert.equal(body.modules.cdp.perTenantEnabled, true);
  });

  it("automation_runs-feil degraderer kun det feltet (ikke 500)", async () => {
    throwOnAutomation = true;
    const app = makeApp({ tenantId: "tenant-a", roles: ["tenant_owner"] });
    const { status, body } = await call(app);
    assert.equal(status, 200);
    assert.ok(body.modules);
    // Alle moduler skal ha lastRunAt=null, men envOk-flagget skal fortsatt være satt
    for (const id of Object.keys(body.modules)) {
      assert.equal(body.modules[id].lastRunAt, null);
      assert.equal(typeof body.modules[id].envOk, "boolean");
    }
  });

  it("superadmin uten aktiv org (tenantContext=null) får sentinel-scope", async () => {
    // Scenariet: superadmin er logget inn men har ikke valgt activeOrgId, så
    // tenantScopeMiddleware setter tenantContext=null. Endepunktet skal da
    // lese session.role="superadmin" og gi sentinel-scope i stedet for {}.
    const app = makeApp(null, "superadmin");
    const { status, body } = await call(app);
    assert.equal(status, 200);
    assert.ok(body.modules, "modules-felt mangler for superadmin uten org");
    assert.ok(Object.keys(body.modules).length > 0, "tom modules-map for superadmin — sentinel-scope virker ikke");
  });
});
