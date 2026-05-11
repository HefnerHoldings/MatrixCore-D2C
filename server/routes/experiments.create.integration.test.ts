// Task #2084 — Integrasjonstest for POST /api/admin/experiments fra
// modalen i AbTestOppsetter. Verifiserer at modal-payloaden valideres,
// returnerer 201 og at raden faktisk lander i `marketing_experiments`.
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import type { NextFunction, Request, Response } from "express";

import { db } from "../db";
import { sql, inArray } from "drizzle-orm";
import { marketingExperiments } from "@shared/schema";
import { registerExperimentRoutes } from "./experiments";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

function makeApp(): express.Express {
  const app = express();
  app.use(express.json());
  app.use((req: Request, _res: Response, next: NextFunction) => {
    (req as Request & { session?: Record<string, unknown> }).session = {
      isAdmin: true,
      userId: "test-admin-2084",
      role: "superadmin",
      frontId: null,
    };
    (req as Request & { user?: unknown }).user = { id: "test-admin-2084" };
    next();
  });
  registerExperimentRoutes(app);
  return app;
}

interface JsonResponse { status: number; body: any }

async function call(
  app: express.Express,
  method: "GET" | "POST",
  path: string,
  body?: unknown,
): Promise<JsonResponse> {
  return new Promise((resolve, reject) => {
    const server = app.listen(0, () => {
      const port = (server.address() as { port: number }).port;
      const data = body ? JSON.stringify(body) : "";
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (data) headers["Content-Length"] = String(Buffer.byteLength(data));
      const req = http.request(
        { host: "127.0.0.1", port, path, method, headers },
        (res) => {
          let buf = "";
          res.on("data", (c) => (buf += c.toString("utf8")));
          res.on("end", () => {
            server.close();
            try {
              resolve({ status: res.statusCode || 0, body: buf ? JSON.parse(buf) : {} });
            } catch (e) { reject(e); }
          });
        },
      );
      req.on("error", (e) => { server.close(); reject(e); });
      if (data) req.write(data);
      req.end();
    });
  });
}

describe("POST /api/admin/experiments (Task #2084)", { skip: SKIP }, () => {
  const createdIds: string[] = [];
  let app: express.Express;

  before(() => { app = makeApp(); });

  after(async () => {
    if (createdIds.length > 0) {
      await db.delete(marketingExperiments).where(inArray(marketingExperiments.id, createdIds));
    }
  });

  it("oppretter eksperiment fra modal-payload og persisterer til marketing_experiments", async () => {
    const payload = {
      name: `Test #2084 ${Date.now()}`,
      description: "Integration-test",
      goalDescription: "Hypotese: ny CTA øker CR",
      variantALabel: "Variant A",
      variantBLabel: "Variant B",
      trafficSplitA: 50,
      goalMetric: "conversion_rate",
      minSampleSize: 1200,
      runtimeDays: 14,
      significancePct: 95,
    };
    const res = await call(app, "POST", "/api/admin/experiments", payload);
    assert.equal(res.status, 201, `expected 201, got ${res.status}: ${JSON.stringify(res.body)}`);
    assert.ok(res.body.id, "should return id");
    createdIds.push(res.body.id);
    assert.equal(res.body.name, payload.name);
    assert.equal(res.body.variantALabel, "Variant A");
    assert.equal(res.body.variantBLabel, "Variant B");
    assert.equal(res.body.trafficSplitA, 50);
    assert.equal(res.body.goalMetric, "conversion_rate");
    assert.equal(res.body.minSampleSize, 1200);
    assert.equal(res.body.runtimeDays, 14);
    assert.equal(res.body.significancePct, 95);
    assert.equal(res.body.status, "planned");
    assert.ok(res.body.utmCampaign, "should auto-generate utm_campaign");

    const rows = await db.execute(sql`
      SELECT id, name, variant_a_label, variant_b_label, traffic_split_a,
             min_sample_size, runtime_days, significance_pct, goal_metric
      FROM marketing_experiments WHERE id = ${res.body.id}
    `);
    const row = ((rows as any).rows ?? rows)[0] as any;
    assert.ok(row, "row should exist in DB");
    assert.equal(row.variant_a_label, "Variant A");
    assert.equal(row.traffic_split_a, 50);
    assert.equal(row.runtime_days, 14);
    assert.equal(row.significance_pct, 95);
  });

  it("avviser ugyldig payload med 400 og Zod-feil", async () => {
    const res = await call(app, "POST", "/api/admin/experiments", {
      name: "x", // for kort
      variantALabel: "",
      variantBLabel: "B",
      trafficSplitA: 150,
      goalMetric: "ukjent",
      minSampleSize: 0,
      runtimeDays: 0,
      significancePct: 200,
    });
    assert.equal(res.status, 400);
    assert.equal(res.body.error, "Validation failed");
    assert.ok(Array.isArray(res.body.details), "should include Zod issues");
  });
});
