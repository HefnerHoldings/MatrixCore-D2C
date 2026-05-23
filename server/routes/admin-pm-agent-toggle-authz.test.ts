// Task #3102 — Regresjonstest for tenant-isolasjon på pause/aktiver-
// endepunktet for agent_capabilities. Bekrefter at:
//   1) En tenant-admin IKKE muterer den globale capability-raden
//      (tenant_id IS NULL) ved toggle — i stedet opprettes en
//      tenant-spesifikk override-rad.
//   2) Toggle fra tenant A påvirker ikke tenant B sin opplevelse av
//      capability-en (B ser fortsatt den globale verdien).
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import { and, eq, isNull } from "drizzle-orm";

import { db } from "../db";
import { agentCapabilities } from "@shared/schema";
import { registerAdminPmAgentRoutes } from "./admin-pm-agent";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

const TENANT_A = "aaaaaaaa-1111-4111-aaaa-aaaaaaaaaaaa";
const TENANT_B = "bbbbbbbb-2222-4222-bbbb-bbbbbbbbbbbb";
const SLUG = "test-toggle-authz-cap";

function makeApp(tenantId: string): express.Express {
  const app = express();
  app.use(express.json());
  app.use((req: Request, _res: Response, next: NextFunction) => {
    (req as Request & { session?: Record<string, unknown> }).session = {
      isAdmin: true, userId: "test-admin", role: "admin", frontId: null,
    };
    (req as Request & { tenantContext?: unknown }).tenantContext = {
      tenantId, userId: "test-admin",
    };
    next();
  });
  registerAdminPmAgentRoutes(app);
  return app;
}

async function call(
  app: express.Express,
  method: "GET" | "PATCH",
  path: string,
  body?: unknown,
): Promise<{ status: number; body: any }> {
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

describe("admin-pm-agent toggle tenant-isolation", { skip: SKIP }, () => {
  before(async () => {
    await db.delete(agentCapabilities).where(eq(agentCapabilities.slug, SLUG));
    await db.insert(agentCapabilities).values({
      tenantId: null,
      slug: SLUG,
      name: "Test capability",
      description: "Regresjonstest",
      category: "test",
      inputSchema: {},
      outputSchema: {},
      enabled: true,
    });
  });
  after(async () => {
    await db.delete(agentCapabilities).where(eq(agentCapabilities.slug, SLUG));
  });

  it("PATCH fra tenant A muterer ikke den globale raden", async () => {
    const app = makeApp(TENANT_A);
    const res = await call(app, "PATCH", `/api/admin/pm-agent/agents/${SLUG}`, { enabled: false });
    assert.equal(res.status, 200);
    assert.equal(res.body.agent.tenantId, TENANT_A);
    assert.equal(res.body.agent.enabled, false);

    const [globalRow] = await db
      .select()
      .from(agentCapabilities)
      .where(and(eq(agentCapabilities.slug, SLUG), isNull(agentCapabilities.tenantId)))
      .limit(1);
    assert.ok(globalRow, "global rad må fortsatt eksistere");
    assert.equal(globalRow.enabled, true, "global enabled må være uendret");
  });

  it("Toggle fra tenant A påvirker ikke tenant B sin lese-tilstand", async () => {
    const appB = makeApp(TENANT_B);
    const listRes = await call(appB, "GET", "/api/admin/pm-agent/agents");
    assert.equal(listRes.status, 200);
    const found = (listRes.body.agents as Array<{ slug: string; enabled: boolean }>).find(
      (a) => a.slug === SLUG,
    );
    assert.ok(found, "tenant B må fortsatt se capability");
    assert.equal(found!.enabled, true, "tenant B ser globalt enabled=true");
  });
});
