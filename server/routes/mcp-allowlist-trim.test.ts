// Task #1082 — Verifiserer at admin-loggen får én
// `mcp_client.allowlist_trimmed`-rad per berørt klient når
// `PUT /api/admin/mcp/fronts/:frontId/products` trimmer en
// klient sin allowlist fordi den ikke lenger er ⊆ frontens katalog.
//
// Setter opp en minimal Express-app, fakker en admin-session, og kaller
// endepunktet ekte mot databasen. Krever DATABASE_URL.
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import { and, desc, eq, inArray, sql } from "drizzle-orm";

import { db } from "../db";
import { auditLogs, products, fronts } from "@shared/schema";
import { mcpClients, frontProducts } from "@shared/schema/mcp";
import { registerMcpRoutes } from "./mcp";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

const TAG = `mcp1082-${process.pid}-${Date.now()}`;

function makeApp(): express.Express {
  const app = express();
  app.use(express.json());
  app.use((req: Request, _res: Response, next: NextFunction) => {
    (req as Request & { session?: Record<string, unknown> }).session = {
      isAdmin: true,
      userId: `test-admin-${TAG}`,
      role: "superadmin",
      frontId: null,
    };
    next();
  });
  return app;
}

async function call(
  app: express.Express,
  method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE",
  path: string,
  body?: unknown,
): Promise<{ status: number; body: unknown }> {
  return new Promise((resolve) => {
    const server = app.listen(0, () => {
      const port = (server.address() as { port: number }).port;
      const data = body !== undefined ? JSON.stringify(body) : "";
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (data) headers["Content-Length"] = String(Buffer.byteLength(data));
      const req = http.request({ host: "127.0.0.1", port, path, method, headers }, (res) => {
        let buf = "";
        res.on("data", (c: Buffer) => (buf += c.toString("utf8")));
        res.on("end", () => {
          server.close();
          const status = res.statusCode ?? 0;
          let parsed: unknown = buf || null;
          if (buf) {
            try { parsed = JSON.parse(buf); } catch { parsed = buf; }
          }
          resolve({ status, body: parsed });
        });
      });
      if (data) req.write(data);
      req.end();
    });
  });
}

describe("MCP allowlist-trim audit (Task #1082)", { skip: SKIP }, () => {
  let app: express.Express;
  let frontId = "";
  let productAId = "";
  let productBId = "";
  let clientId = "";

  before(async () => {
    app = makeApp();
    await registerMcpRoutes(app);

    const [front] = await db.insert(fronts).values({
      slug: `${TAG}-front`,
      name: `Test Front ${TAG}`,
      isActive: true,
    }).returning();
    frontId = front.id;

    const [pa] = await db.insert(products).values({
      name: `1082 Product A`, slug: `${TAG}-pa`, description: "", status: "active",
    }).returning();
    productAId = pa.id;
    const [pb] = await db.insert(products).values({
      name: `1082 Product B`, slug: `${TAG}-pb`, description: "", status: "active",
    }).returning();
    productBId = pb.id;

    await db.insert(frontProducts).values([
      { frontId, productId: productAId },
      { frontId, productId: productBId },
    ]);

    const [c] = await db.insert(mcpClients).values({
      frontId,
      displayName: `Test Client ${TAG}`,
      apiKeyHash: "d".repeat(64),
      apiKeyHint: "mcp_…dddd",
      scopes: ["catalog.read", "cart.write", "checkout.write"],
      rateLimitPerMin: 60,
      allowedProductIds: [productAId, productBId],
      isActive: true,
    }).returning();
    clientId = c.id;
  });

  after(async () => {
    if (clientId) {
      await db.delete(auditLogs).where(and(eq(auditLogs.entityType, "mcp_client"), eq(auditLogs.entityId, clientId)));
      await db.delete(mcpClients).where(eq(mcpClients.id, clientId));
    }
    if (frontId) {
      await db.delete(auditLogs).where(and(eq(auditLogs.entityType, "front"), eq(auditLogs.entityId, frontId)));
      await db.delete(frontProducts).where(eq(frontProducts.frontId, frontId));
      await db.delete(fronts).where(eq(fronts.id, frontId));
    }
    if (productAId || productBId) {
      await db.delete(products).where(inArray(products.id, [productAId, productBId].filter(Boolean)));
    }
  });

  it("PUT /api/admin/mcp/fronts/:frontId/products skriver allowlist_trimmed-audit per berørt klient", async () => {
    // Sett katalogen til kun [A] — klientens allowlist [A,B] skal trimmes til [A]
    const r = await call(app, "PUT", `/api/admin/mcp/fronts/${encodeURIComponent(frontId)}/products`, {
      productIds: [productAId],
    });
    assert.equal(r.status, 200, `forventet 200, fikk ${r.status}: ${JSON.stringify(r.body)}`);

    // Klientens allowlist er trimmet
    const [c] = await db.select().from(mcpClients).where(eq(mcpClients.id, clientId)).limit(1);
    assert.deepEqual((c.allowedProductIds as string[] | null) ?? [], [productAId]);

    // Audit-rad er skrevet
    const audits = await db.select().from(auditLogs).where(and(
      eq(auditLogs.entityType, "mcp_client"),
      eq(auditLogs.entityId, clientId),
      eq(auditLogs.action, "mcp_client.allowlist_trimmed"),
    )).orderBy(desc(auditLogs.createdAt));
    assert.equal(audits.length, 1, `forventet 1 trim-audit, fant ${audits.length}`);
    const d = audits[0].details as { frontId: string; before: string[]; after: string[]; removed: string[]; reason: string };
    assert.equal(d.frontId, frontId);
    assert.equal(d.reason, "front_catalog_changed");
    assert.deepEqual([...d.before].sort(), [productAId, productBId].sort());
    assert.deepEqual(d.after, [productAId]);
    assert.deepEqual(d.removed, [productBId]);
  });

  it("PUT uten faktisk endring av allowlist skriver IKKE allowlist_trimmed-audit", async () => {
    // Etter forrige test er allowlist = [A]. Sett katalogen til [A,B] —
    // klienten skal IKKE trimmes (allowlist forblir [A] og er fortsatt ⊆).
    const before = await db.select({ count: sql<number>`COUNT(*)::int` }).from(auditLogs).where(and(
      eq(auditLogs.entityType, "mcp_client"),
      eq(auditLogs.entityId, clientId),
      eq(auditLogs.action, "mcp_client.allowlist_trimmed"),
    ));
    const beforeCount = before[0]?.count ?? 0;

    const r = await call(app, "PUT", `/api/admin/mcp/fronts/${encodeURIComponent(frontId)}/products`, {
      productIds: [productAId, productBId],
    });
    assert.equal(r.status, 200);

    const after = await db.select({ count: sql<number>`COUNT(*)::int` }).from(auditLogs).where(and(
      eq(auditLogs.entityType, "mcp_client"),
      eq(auditLogs.entityId, clientId),
      eq(auditLogs.action, "mcp_client.allowlist_trimmed"),
    ));
    const afterCount = after[0]?.count ?? 0;
    assert.equal(afterCount, beforeCount, "ingen ny trim-audit skal skrives når allowlist ikke endres");
  });

  it("GET /api/admin/mcp/clients/:id/allowlist-trims returnerer trim-historikken", async () => {
    const r = await call(app, "GET", `/api/admin/mcp/clients/${encodeURIComponent(clientId)}/allowlist-trims`);
    assert.equal(r.status, 200);
    const body = r.body as { ok: boolean; rows: Array<{ details: { reason: string } | null }> };
    assert.equal(body.ok, true);
    assert.ok(Array.isArray(body.rows));
    assert.ok(body.rows.length >= 1, "skal ha minst én trim-rad fra første test");
    const first = body.rows[0];
    assert.ok(first.details);
    assert.equal(first.details?.reason, "front_catalog_changed");
  });
});
