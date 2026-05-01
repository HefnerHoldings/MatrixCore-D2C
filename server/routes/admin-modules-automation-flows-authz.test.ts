// Task #636 — Regresjonstest for IDOR/cross-front-tilgangskontroll på
// admin-automation-flow-endepunktene som gjør write/execute (PATCH/
// DELETE/POST .../run). Et tidligere code-review fanget at disse
// endepunktene rute´t kun på `:id` uten å sjekke at flowet faktisk
// tilhørte requester-fronten — kjent UUID = full kontroll på tvers
// av fronter.
//
// Vi bygger en minimal Express-app med en mock-middleware som setter
// `req.session.isAdmin = true` (passerer requireAdmin) og injiserer en
// front-kontekst (req.front) basert på X-Test-Front-Id headeren. Så
// seeder vi et automation_flow under "front A" og verifiserer at
// PATCH/DELETE/POST-run fra "front B" returnerer 404 og IKKE muterer
// raden.
//
// Krever DATABASE_URL (test-DB).
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import { eq } from "drizzle-orm";

import { db } from "../db";
import { automationFlows } from "@shared/schema/admin-modules";
import { registerAdminModulesRoutes } from "./admin-modules";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

const FRONT_A = "11111111-aaaa-4aaa-aaaa-111111111111";
const FRONT_B = "22222222-bbbb-4bbb-bbbb-222222222222";

function makeApp(): express.Express {
  const app = express();
  app.use(express.json());
  app.use((req: Request, _res: Response, next: NextFunction) => {
    // Mock auth: alle requester er innloggede admins.
    (req as Request & { session?: Record<string, unknown> }).session = {
      isAdmin: true,
      userId: "test-admin",
      role: "admin",
      frontId: null,
    };
    // Mock req.front basert på header — gjør det enkelt å bytte front
    // per request uten å måtte snurre opp fronts-tabellen i testen.
    const fid = req.headers["x-test-front-id"] as string | undefined;
    if (fid) {
      (req as Request & { front?: unknown }).front = { front: { id: fid } } as unknown;
    } else {
      (req as Request & { front?: unknown }).front = null;
    }
    next();
  });
  registerAdminModulesRoutes(app);
  return app;
}

async function call(
  app: express.Express,
  method: "GET" | "POST" | "PATCH" | "DELETE",
  path: string,
  frontId: string | null,
  body?: unknown,
): Promise<{ status: number; body: unknown }> {
  return new Promise((resolve) => {
    const server = app.listen(0, () => {
      const port = (server.address() as { port: number }).port;
      const data = body ? JSON.stringify(body) : "";
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (data) headers["Content-Length"] = String(Buffer.byteLength(data));
      if (frontId) headers["x-test-front-id"] = frontId;
      const req = http.request(
        { host: "127.0.0.1", port, path, method, headers },
        (res: import("http").IncomingMessage) => {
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

describe("admin-automation-flows: cross-front IDOR-vern", { skip: SKIP }, () => {
  const app = makeApp();
  let flowId: string;
  const seededName = `authz-test-${Date.now()}`;

  before(async () => {
    // Seed: automation_flow eid av FRONT_A.
    const [row] = await db
      .insert(automationFlows)
      .values({ frontId: FRONT_A, name: seededName, trigger: "manual", isActive: true })
      .returning();
    flowId = row.id;
  });

  after(async () => {
    if (flowId) await db.delete(automationFlows).where(eq(automationFlows.id, flowId));
  });

  it("PATCH som FRONT_B får 404 og muterer ikke raden", async () => {
    const r = await call(app, "PATCH", `/api/admin/automation/flows/${flowId}`, FRONT_B, { name: "hacked" });
    assert.equal(r.status, 404, `forventet 404, fikk ${r.status}: ${JSON.stringify(r.body)}`);
    const [after] = await db.select().from(automationFlows).where(eq(automationFlows.id, flowId)).limit(1);
    assert.equal(after.name, seededName, "navn skal være uendret");
    assert.equal(after.frontId, FRONT_A, "frontId skal være uendret");
  });

  it("DELETE som FRONT_B får 404 og raden består", async () => {
    const r = await call(app, "DELETE", `/api/admin/automation/flows/${flowId}`, FRONT_B);
    assert.equal(r.status, 404, `forventet 404, fikk ${r.status}: ${JSON.stringify(r.body)}`);
    const [after] = await db.select().from(automationFlows).where(eq(automationFlows.id, flowId)).limit(1);
    assert.ok(after, "raden skal fortsatt finnes etter avvist DELETE");
  });

  it("POST .../run som FRONT_B får 404 og kjører ikke flowet", async () => {
    const [before] = await db.select().from(automationFlows).where(eq(automationFlows.id, flowId)).limit(1);
    const r = await call(app, "POST", `/api/admin/automation/flows/${flowId}/run`, FRONT_B);
    assert.equal(r.status, 404, `forventet 404, fikk ${r.status}: ${JSON.stringify(r.body)}`);
    const [after] = await db.select().from(automationFlows).where(eq(automationFlows.id, flowId)).limit(1);
    assert.equal(
      (after.lastRunAt?.toISOString?.() ?? null),
      (before.lastRunAt?.toISOString?.() ?? null),
      "lastRunAt skal være uendret etter avvist POST .../run",
    );
  });

  it("PATCH som FRONT_A får 200 og muterer raden", async () => {
    const r = await call(app, "PATCH", `/api/admin/automation/flows/${flowId}`, FRONT_A, { description: "ok-edit" });
    assert.equal(r.status, 200, `forventet 200, fikk ${r.status}: ${JSON.stringify(r.body)}`);
    const [after] = await db.select().from(automationFlows).where(eq(automationFlows.id, flowId)).limit(1);
    assert.equal(after.description, "ok-edit");
  });
});
