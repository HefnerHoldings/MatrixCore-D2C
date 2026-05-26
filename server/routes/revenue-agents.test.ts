// Task #3169 — API integrasjonstester for Agent Control Tower-endepunkter.
//
// GET /api/admin/revenue/agents/kpis   → returnerer array med 3 entries
// GET /api/admin/revenue/agents/runs   → returnerer { runs, total }
//
// Bruker samme mønster som admin-pm-agent-toggle-authz.test.ts:
// booter en isolert Express-app og gjør HTTP-kall via node:http.
import { describe, it, before } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import type { NextFunction, Request, Response } from "express";

import { registerRevenueActionRoutes } from "./revenue-actions";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over integrasjonstester";

function makeApp(): express.Express {
  const app = express();
  app.use(express.json());
  app.use((req: Request, _res: Response, next: NextFunction) => {
    (req as Request & { session?: Record<string, unknown> }).session = {
      isAdmin: true,
      isSuperAdmin: true,
      userId: "test-superadmin",
      role: "superadmin",
      frontId: null,
    };
    next();
  });
  registerRevenueActionRoutes(app);
  return app;
}

async function callJson(
  app: express.Express,
  method: "GET" | "POST" | "PATCH",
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
            try {
              resolve({ status: res.statusCode ?? 0, body: buf ? JSON.parse(buf) : null });
            } catch {
              resolve({ status: res.statusCode ?? 0, body: buf });
            }
          });
        },
      );
      if (data) req.write(data);
      req.end();
    });
  });
}

describe("GET /api/admin/revenue/agents/kpis", { skip: SKIP }, () => {
  let app: express.Express;

  before(() => {
    app = makeApp();
  });

  it("returnerer et array med nøyaktig 3 agenttyper", async () => {
    const { status, body } = await callJson(app, "GET", "/api/admin/revenue/agents/kpis");
    assert.equal(status, 200, `Forventet 200, fikk ${status}: ${JSON.stringify(body)}`);
    assert.ok(Array.isArray(body), "Responsen skal være et JSON-array");
    const arr = body as Array<{ agentType: string }>;
    assert.equal(arr.length, 3, `Forventet 3 agenttyper, fikk ${arr.length}: ${arr.map((a) => a.agentType).join(", ")}`);
  });

  it("inneholder dunning_intelligence, cancellation_save og trial_conversion", async () => {
    const { body } = await callJson(app, "GET", "/api/admin/revenue/agents/kpis");
    const arr = body as Array<{ agentType: string }>;
    const types = arr.map((a) => a.agentType);
    assert.ok(types.includes("dunning_intelligence"), `Mangler dunning_intelligence i ${types}`);
    assert.ok(types.includes("cancellation_save"), `Mangler cancellation_save i ${types}`);
    assert.ok(types.includes("trial_conversion"), `Mangler trial_conversion i ${types}`);
  });

  it("hvert KPI-objekt har forventede felter", async () => {
    const { body } = await callJson(app, "GET", "/api/admin/revenue/agents/kpis");
    const arr = body as Array<Record<string, unknown>>;
    for (const kpi of arr) {
      assert.ok("agentType" in kpi, "Mangler agentType");
      assert.ok("totalRuns" in kpi, "Mangler totalRuns");
      assert.ok("successRate" in kpi, "Mangler successRate");
      assert.ok("savedMrrOre" in kpi, "Mangler savedMrrOre");
      assert.ok("enabled" in kpi, "Mangler enabled");
      assert.equal(typeof kpi.totalRuns, "number", "totalRuns skal være number");
      assert.equal(typeof kpi.enabled, "boolean", "enabled skal være boolean");
    }
  });
});

describe("GET /api/admin/revenue/agents/runs", { skip: SKIP }, () => {
  let app: express.Express;

  before(() => {
    app = makeApp();
  });

  it("returnerer objekt med { runs, total }", async () => {
    const { status, body } = await callJson(app, "GET", "/api/admin/revenue/agents/runs");
    assert.equal(status, 200, `Forventet 200, fikk ${status}: ${JSON.stringify(body)}`);
    assert.ok(body !== null && typeof body === "object", "Responsen skal være et objekt");
    const obj = body as Record<string, unknown>;
    assert.ok("runs" in obj, "Mangler 'runs'-felt");
    assert.ok("total" in obj, "Mangler 'total'-felt");
    assert.ok(Array.isArray(obj.runs), "'runs' skal være et array");
    assert.equal(typeof obj.total, "number", "'total' skal være number");
  });

  it("respekterer limit-query-param", async () => {
    const { status, body } = await callJson(app, "GET", "/api/admin/revenue/agents/runs?limit=5");
    assert.equal(status, 200, `Forventet 200, fikk ${status}`);
    const obj = body as { runs: unknown[]; total: number };
    assert.ok(obj.runs.length <= 5, `Forventet maks 5 kjøringer, fikk ${obj.runs.length}`);
  });

  it("respekterer agentType-filter", async () => {
    const { status, body } = await callJson(
      app,
      "GET",
      "/api/admin/revenue/agents/runs?agentType=dunning_intelligence",
    );
    assert.equal(status, 200, `Forventet 200, fikk ${status}`);
    const obj = body as { runs: Array<{ agentType: string }> };
    for (const run of obj.runs) {
      assert.equal(
        run.agentType,
        "dunning_intelligence",
        `Forventet agentType=dunning_intelligence, fikk ${run.agentType}`,
      );
    }
  });
});
