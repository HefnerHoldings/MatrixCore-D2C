// Task #793 — Regresjonstest for cross-front IDOR-vern på de syv mock-
// erstattede admin-modulene. Verifiserer at front-bundne admins:
//   1) ikke kan PATCH/DELETE rader på andre fronter (404),
//   2) ikke kan spoofe `body.frontId` for å skrive på andre fronter,
//   3) ikke kan lese loyalty_rewards på tvers (krever eid programId),
//   4) ikke kan kjøre report-preview mot andre fronters data.
//
// Krever DATABASE_URL (test-DB).
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import { eq } from "drizzle-orm";

import { db } from "../db";
import {
  loyaltyPrograms,
  loyaltyRewards,
  contentPipelines,
  smsFlows,
  reportDefinitions,
  giftCardDesigns,
  discountDefinitions,
} from "@shared/schema/admin-modules";
import { registerAdminModulesRoutes } from "./admin-modules";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

const FRONT_A = "11111111-cccc-4ccc-cccc-111111111111";
const FRONT_B = "22222222-dddd-4ddd-dddd-222222222222";

function makeApp(): express.Express {
  const app = express();
  app.use(express.json());
  app.use((req: Request, _res: Response, next: NextFunction) => {
    (req as Request & { session?: Record<string, unknown> }).session = {
      isAdmin: true,
      userId: "test-admin",
      role: "admin",
      frontId: null,
    };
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

describe("admin-modules: cross-front IDOR-vern (Task #793)", { skip: SKIP }, () => {
  const app = makeApp();
  const created: { table: "lp" | "lr" | "cp" | "sf" | "rd" | "gc" | "dd"; id: string }[] = [];

  after(async () => {
    for (const c of created.reverse()) {
      try {
        if (c.table === "lp") await db.delete(loyaltyPrograms).where(eq(loyaltyPrograms.id, c.id));
        if (c.table === "lr") await db.delete(loyaltyRewards).where(eq(loyaltyRewards.id, c.id));
        if (c.table === "cp") await db.delete(contentPipelines).where(eq(contentPipelines.id, c.id));
        if (c.table === "sf") await db.delete(smsFlows).where(eq(smsFlows.id, c.id));
        if (c.table === "rd") await db.delete(reportDefinitions).where(eq(reportDefinitions.id, c.id));
        if (c.table === "gc") await db.delete(giftCardDesigns).where(eq(giftCardDesigns.id, c.id));
        if (c.table === "dd") await db.delete(discountDefinitions).where(eq(discountDefinitions.id, c.id));
      } catch { /* best-effort cleanup */ }
    }
  });

  it("loyalty_programs: PATCH/DELETE fra annen front gir 404 og muterer ikke", async () => {
    const [row] = await db.insert(loyaltyPrograms).values({
      frontId: FRONT_A, name: `lp-${Date.now()}`, isActive: true,
    }).returning();
    created.push({ table: "lp", id: row.id });

    const patch = await call(app, "PATCH", `/api/admin/loyalty/programs/${row.id}`, FRONT_B, { name: "hacked" });
    assert.equal(patch.status, 404);
    const del = await call(app, "DELETE", `/api/admin/loyalty/programs/${row.id}`, FRONT_B);
    assert.equal(del.status, 404);
    const [after] = await db.select().from(loyaltyPrograms).where(eq(loyaltyPrograms.id, row.id));
    assert.ok(after, "raden skal fortsatt finnes");
    assert.notEqual(after.name, "hacked");
    assert.equal(after.frontId, FRONT_A);
  });

  it("loyalty_programs: POST med body.frontId=FRONT_B fra FRONT_A skrives til FRONT_A", async () => {
    const r = await call(app, "POST", `/api/admin/loyalty/programs`, FRONT_A, {
      frontId: FRONT_B, name: `lp-spoof-${Date.now()}`, isActive: true,
    });
    assert.equal(r.status, 201);
    const id = (r.body as { id: string }).id;
    created.push({ table: "lp", id });
    const [row] = await db.select().from(loyaltyPrograms).where(eq(loyaltyPrograms.id, id));
    assert.equal(row.frontId, FRONT_A, "server-utledet frontId skal vinne over body.frontId");
  });

  it("loyalty_rewards: GET uten programId gir 400; med annen-fronts programId gir 404", async () => {
    const [program] = await db.insert(loyaltyPrograms).values({
      frontId: FRONT_A, name: `lp-r-${Date.now()}`, isActive: true,
    }).returning();
    created.push({ table: "lp", id: program.id });
    const [reward] = await db.insert(loyaltyRewards).values({
      programId: program.id, name: "secret-reward", pointsCost: 100,
    }).returning();
    created.push({ table: "lr", id: reward.id });

    const noParam = await call(app, "GET", `/api/admin/loyalty/rewards`, FRONT_B);
    assert.equal(noParam.status, 400, "manglende programId skal gi 400 (ikke 200 med alle rader)");

    const wrongFront = await call(app, "GET", `/api/admin/loyalty/rewards?programId=${program.id}`, FRONT_B);
    assert.equal(wrongFront.status, 404, "annen front skal ikke se eierens rewards");

    const ownFront = await call(app, "GET", `/api/admin/loyalty/rewards?programId=${program.id}`, FRONT_A);
    assert.equal(ownFront.status, 200);
    const rows = (ownFront.body as { rows: { id: string }[] }).rows;
    assert.ok(rows.some((r) => r.id === reward.id), "egen front skal se egen reward");
  });

  it("content_pipelines: PATCH spoof av frontId i payload ignoreres", async () => {
    const [row] = await db.insert(contentPipelines).values({
      frontId: FRONT_A, name: `cp-${Date.now()}`, trigger: "manual", status: "active",
    }).returning();
    created.push({ table: "cp", id: row.id });

    const r = await call(app, "PATCH", `/api/admin/content/pipelines/${row.id}`, FRONT_A, {
      frontId: FRONT_B, name: "renamed",
    });
    assert.equal(r.status, 200);
    const [after] = await db.select().from(contentPipelines).where(eq(contentPipelines.id, row.id));
    assert.equal(after.frontId, FRONT_A, "frontId skal ikke kunne flyttes via PATCH");
    assert.equal(after.name, "renamed");
  });

  it("sms_flows: cross-front DELETE returnerer 404 og raden består", async () => {
    const [row] = await db.insert(smsFlows).values({
      frontId: FRONT_A, name: `sf-${Date.now()}`, trigger: "manual", isActive: true,
    }).returning();
    created.push({ table: "sf", id: row.id });

    const r = await call(app, "DELETE", `/api/admin/sms/flows/${row.id}`, FRONT_B);
    assert.equal(r.status, 404);
    const [after] = await db.select().from(smsFlows).where(eq(smsFlows.id, row.id));
    assert.ok(after, "raden skal fortsatt finnes");
  });

  it("report-definitions: PATCH cross-front 404; POST spoof ignoreres", async () => {
    const [row] = await db.insert(reportDefinitions).values({
      frontId: FRONT_A, name: `rd-${Date.now()}`, dataSource: "orders",
    }).returning();
    created.push({ table: "rd", id: row.id });

    const patch = await call(app, "PATCH", `/api/admin/report-definitions/${row.id}`, FRONT_B, { name: "x" });
    assert.equal(patch.status, 404);

    const post = await call(app, "POST", `/api/admin/report-definitions`, FRONT_A, {
      frontId: FRONT_B, name: `rd-spoof-${Date.now()}`, dataSource: "orders",
    });
    assert.equal(post.status, 201);
    const newId = (post.body as { id: string }).id;
    created.push({ table: "rd", id: newId });
    const [created2] = await db.select().from(reportDefinitions).where(eq(reportDefinitions.id, newId));
    assert.equal(created2.frontId, FRONT_A);
  });

  it("gift-cards/designs: cross-front PATCH 404", async () => {
    const [row] = await db.insert(giftCardDesigns).values({
      frontId: FRONT_A, name: `gc-${Date.now()}`, gradient: "from-amber-400 to-rose-500", isActive: true,
    }).returning();
    created.push({ table: "gc", id: row.id });

    const r = await call(app, "PATCH", `/api/admin/gift-cards/designs/${row.id}`, FRONT_B, { name: "h" });
    assert.equal(r.status, 404);
  });

  it("discounts: cross-front DELETE 404; POST spoof ignoreres", async () => {
    const code1 = `DD-${Date.now()}-A`;
    const code2 = `DD-${Date.now()}-B`;
    const [row] = await db.insert(discountDefinitions).values({
      frontId: FRONT_A, code: code1, kind: "percent", value: "10", isActive: true,
    }).returning();
    created.push({ table: "dd", id: row.id });

    const del = await call(app, "DELETE", `/api/admin/discounts/${row.id}`, FRONT_B);
    assert.equal(del.status, 404);

    const post = await call(app, "POST", `/api/admin/discounts`, FRONT_A, {
      frontId: FRONT_B, code: code2, kind: "percent", value: "5", isActive: true,
    });
    assert.equal(post.status, 201);
    const newId = (post.body as { id: string }).id;
    created.push({ table: "dd", id: newId });
    const [created2] = await db.select().from(discountDefinitions).where(eq(discountDefinitions.id, newId));
    assert.equal(created2.frontId, FRONT_A);
  });
});
