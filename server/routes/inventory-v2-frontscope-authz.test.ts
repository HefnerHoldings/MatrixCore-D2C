// Task #736 — Regresjonstest for partner-front-scope på lager-/inventar-
// endepunktene i inventory-v2.ts. Tidligere returnerte
//   GET  /api/admin/warehouses
//   GET  /api/admin/inventory/by-warehouse
//   GET  /api/admin/inventory/adjustments
//   GET  /api/admin/inventory/transfers
// alle rader uavhengig av hvilken partner-front den innloggede admin-en
// hørte til. Det betød at en partner-A-bruker kunne se partner-B sine
// lagre, lagerbeholdning og overføringer.
//
// Vi bygger en minimal Express-app med en mock-middleware som setter
// `req.session = { isAdmin: true, role: "admin", frontId }` basert på
// header X-Test-Front-Id, seeder ett warehouse per front + en justering
// + en intra-front-overføring, og verifiserer at:
//   1) Partner-A ser kun sitt eget warehouse, sin egen overføring, og
//      sin egen audit-rad.
//   2) Partner-A kan ikke PATCH/justere/overføre på partner-B sitt lager.
//   3) Super-admin (frontId=null) ser fortsatt alt.
//
// Krever DATABASE_URL.
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import { eq, inArray } from "drizzle-orm";

import { db } from "../db";
import { fronts } from "@shared/schema/fronts";
import {
  warehouses,
  stockTransfers,
  stockTransferItems,
  stockAdjustments,
  stockPerWarehouse,
} from "@shared/schema/inventory-ext";
import { ensureInventoryExtTables } from "../services/inventory-ext-ensure";
import { registerInventoryV2Routes } from "./inventory-v2";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

function makeApp(): express.Express {
  const app = express();
  app.use(express.json());
  app.use((req: Request, _res: Response, next: NextFunction) => {
    const fid = (req.headers["x-test-front-id"] as string | undefined) ?? null;
    const role = fid ? "admin" : "superadmin";
    (req as Request & { session?: Record<string, unknown> }).session = {
      isAdmin: true,
      userId: "test-admin",
      role,
      frontId: fid,
    };
    next();
  });
  registerInventoryV2Routes(app);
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

describe("inventory-v2: partner-front scope (Task #736)", { skip: SKIP }, () => {
  const app = makeApp();
  const tag = `t736-${Date.now()}`;

  let frontA = "";
  let frontB = "";
  let whA = "";
  let whB = "";
  let whA2 = ""; // andre warehouse i front A — for å teste intra-front transfer
  let crossTransferId = "";

  before(async () => {
    await ensureInventoryExtTables();
    const [a] = await db.insert(fronts).values({
      slug: `${tag}-a`, name: `Partner A ${tag}`,
    }).returning();
    const [b] = await db.insert(fronts).values({
      slug: `${tag}-b`, name: `Partner B ${tag}`,
    }).returning();
    frontA = a.id;
    frontB = b.id;

    const [wa] = await db.insert(warehouses).values({
      code: `${tag}-WH-A`, name: "Lager A", frontId: frontA,
    }).returning();
    const [wb] = await db.insert(warehouses).values({
      code: `${tag}-WH-B`, name: "Lager B", frontId: frontB,
    }).returning();
    const [wa2] = await db.insert(warehouses).values({
      code: `${tag}-WH-A2`, name: "Lager A2", frontId: frontA,
    }).returning();
    whA = wa.id;
    whB = wb.id;
    whA2 = wa2.id;

    // Seed audit-rader: én pr front.
    await db.insert(stockAdjustments).values([
      { warehouseId: whA, sku: `${tag}-SKU-A`, delta: 5, reason: "seed-A", performedBy: "test" },
      { warehouseId: whB, sku: `${tag}-SKU-B`, delta: 7, reason: "seed-B", performedBy: "test" },
    ]);

    // Seed stock_per_warehouse så by-warehouse-matrisen har noe å filtrere.
    await db.insert(stockPerWarehouse).values([
      { warehouseId: whA, sku: `${tag}-SKU-A`, quantity: 5, reserved: 0 },
      { warehouseId: whB, sku: `${tag}-SKU-B`, quantity: 7, reserved: 0 },
    ]);

    // Seed transfers: én intra-A og én cross-front (A → B) som super-admin
    // kunne ha laget i en tidligere versjon eller via direkte DB-import.
    // Partner-A skal IKKE se eller patche cross-front-raden.
    const [tA] = await db.insert(stockTransfers).values({
      reference: `${tag}-TR-A`, fromWarehouseId: whA, toWarehouseId: whA2,
      status: "draft", createdBy: "test",
    }).returning();
    await db.insert(stockTransferItems).values({
      transferId: tA.id, sku: `${tag}-SKU-A`, quantity: 1,
    });
    const [tCross] = await db.insert(stockTransfers).values({
      reference: `${tag}-TR-XF`, fromWarehouseId: whA, toWarehouseId: whB,
      status: "draft", createdBy: "superadmin",
    }).returning();
    await db.insert(stockTransferItems).values({
      transferId: tCross.id, sku: `${tag}-SKU-A`, quantity: 1,
    });
    crossTransferId = tCross.id;
  });

  after(async () => {
    // Best-effort cleanup. CASCADE på warehouses → stock_per_warehouse.
    try {
      const wIds = [whA, whB, whA2].filter(Boolean);
      if (wIds.length) {
        const transfers = await db.select({ id: stockTransfers.id }).from(stockTransfers)
          .where(inArray(stockTransfers.fromWarehouseId, wIds));
        const tIds = transfers.map((t) => t.id);
        if (tIds.length) {
          await db.delete(stockTransferItems).where(inArray(stockTransferItems.transferId, tIds));
          await db.delete(stockTransfers).where(inArray(stockTransfers.id, tIds));
        }
        await db.delete(stockAdjustments).where(inArray(stockAdjustments.warehouseId, wIds));
        await db.delete(warehouses).where(inArray(warehouses.id, wIds));
      }
      if (frontA) await db.delete(fronts).where(eq(fronts.id, frontA));
      if (frontB) await db.delete(fronts).where(eq(fronts.id, frontB));
    } catch {
      // best-effort
    }
  });

  it("GET /api/admin/warehouses scopes til partner-fronten", async () => {
    const a = await call(app, "GET", "/api/admin/warehouses", frontA);
    assert.equal(a.status, 200);
    const aRows = (a.body as { warehouses: Array<{ id: string; frontId: string | null }> }).warehouses;
    assert.ok(aRows.every((w) => w.frontId === frontA), "partner-A skal kun se egne lagre");
    assert.ok(aRows.some((w) => w.id === whA), "partner-A skal se sitt eget lager");
    assert.ok(!aRows.some((w) => w.id === whB), "partner-A skal IKKE se partner-B sitt lager");

    const b = await call(app, "GET", "/api/admin/warehouses", frontB);
    const bRows = (b.body as { warehouses: Array<{ id: string }> }).warehouses;
    assert.ok(bRows.some((w) => w.id === whB));
    assert.ok(!bRows.some((w) => w.id === whA));

    const sa = await call(app, "GET", "/api/admin/warehouses", null);
    const saRows = (sa.body as { warehouses: Array<{ id: string }> }).warehouses;
    const ids = new Set(saRows.map((w) => w.id));
    assert.ok(ids.has(whA) && ids.has(whB), "super-admin skal se begge lagrene");
  });

  it("GET /api/admin/inventory/by-warehouse: matrisen viser kun egne kolonner", async () => {
    const a = await call(app, "GET", "/api/admin/inventory/by-warehouse", frontA);
    assert.equal(a.status, 200);
    const body = a.body as {
      warehouses: Array<{ id: string }>;
      rows: Array<{ sku: string; perWarehouse: Array<{ warehouseId: string; quantity: number }> }>;
    };
    const colIds = new Set(body.warehouses.map((w) => w.id));
    assert.ok(colIds.has(whA), "kolonne for eget lager skal være med");
    assert.ok(!colIds.has(whB), "kolonne for annen-front-lager skal IKKE være med");
    for (const row of body.rows) {
      for (const cell of row.perWarehouse) {
        assert.ok(colIds.has(cell.warehouseId),
          "alle perWarehouse-celler skal peke på egen-front-lagre");
      }
    }
  });

  it("GET /api/admin/inventory/adjustments scopes til egne lagre", async () => {
    const a = await call(app, "GET", "/api/admin/inventory/adjustments", frontA);
    const aRows = (a.body as { adjustments: Array<{ warehouseId: string | null; reason: string }> }).adjustments;
    assert.ok(aRows.every((r) => r.warehouseId === whA || r.warehouseId === whA2),
      "partner-A skal bare se justeringer på egne lagre");
    assert.ok(aRows.some((r) => r.reason === "seed-A"));
    assert.ok(!aRows.some((r) => r.reason === "seed-B"));

    const b = await call(app, "GET", "/api/admin/inventory/adjustments", frontB);
    const bRows = (b.body as { adjustments: Array<{ reason: string }> }).adjustments;
    assert.ok(bRows.some((r) => r.reason === "seed-B"));
    assert.ok(!bRows.some((r) => r.reason === "seed-A"));
  });

  it("GET /api/admin/inventory/transfers krever BÅDE endepunkter i scope", async () => {
    const a = await call(app, "GET", "/api/admin/inventory/transfers", frontA);
    const aTransfers = (a.body as { transfers: Array<{ reference: string }> }).transfers;
    assert.ok(aTransfers.some((t) => t.reference === `${tag}-TR-A`),
      "partner-A skal se egen intra-front overføring");
    assert.ok(!aTransfers.some((t) => t.reference === `${tag}-TR-XF`),
      "partner-A skal IKKE se cross-front-overføring (bare from-side eies)");

    const b = await call(app, "GET", "/api/admin/inventory/transfers", frontB);
    const bTransfers = (b.body as { transfers: Array<{ reference: string }> }).transfers;
    assert.ok(!bTransfers.some((t) => t.reference === `${tag}-TR-A`),
      "partner-B skal IKKE se partner-A sin overføring");
    assert.ok(!bTransfers.some((t) => t.reference === `${tag}-TR-XF`),
      "partner-B skal IKKE se cross-front-overføring (bare to-side eies)");

    // Super-admin ser begge.
    const sa = await call(app, "GET", "/api/admin/inventory/transfers", null);
    const saTransfers = (sa.body as { transfers: Array<{ reference: string }> }).transfers;
    const refs = new Set(saTransfers.map((t) => t.reference));
    assert.ok(refs.has(`${tag}-TR-A`) && refs.has(`${tag}-TR-XF`),
      "super-admin ser både intra- og cross-front-overføringer");
  });

  it("PATCH /api/admin/inventory/transfers/:id på cross-front gir 404 (ingen mutasjon)", async () => {
    const r = await call(app, "PATCH", `/api/admin/inventory/transfers/${crossTransferId}`,
      frontA, { action: "ship" });
    assert.equal(r.status, 404, "partner-A skal ikke kunne ship-e cross-front-overføring");
    const [after] = await db.select().from(stockTransfers).where(eq(stockTransfers.id, crossTransferId));
    assert.equal(after.status, "draft", "status skal være uendret etter cross-front-PATCH");
  });

  it("PATCH /api/admin/warehouses/:id: cross-front gir 404 og muterer ikke", async () => {
    const r = await call(app, "PATCH", `/api/admin/warehouses/${whB}`, frontA, { name: "hijack" });
    assert.equal(r.status, 404);
    const [after] = await db.select().from(warehouses).where(eq(warehouses.id, whB));
    assert.notEqual(after.name, "hijack", "navnet skal være uendret etter cross-front-PATCH");
    assert.equal(after.frontId, frontB, "frontId skal ikke kunne flyttes");
  });

  it("POST /api/admin/warehouses: partner-admin kan ikke spoofe frontId", async () => {
    const code = `${tag}-SPOOF`;
    const r = await call(app, "POST", "/api/admin/warehouses", frontA, {
      code, name: "Spoof-lager", frontId: frontB,
    });
    assert.equal(r.status, 201);
    const created = r.body as { id: string; frontId: string | null };
    assert.equal(created.frontId, frontA, "server-utledet frontId skal vinne over body.frontId");
    // Cleanup denne extra raden så ikke after() får problemer med ukjent id.
    await db.delete(warehouses).where(eq(warehouses.id, created.id));
  });

  it("POST /api/admin/inventory/adjustments: cross-front warehouseId blokkeres", async () => {
    const r = await call(app, "POST", "/api/admin/inventory/adjustments", frontA, {
      warehouseId: whB, sku: `${tag}-SKU-B`, delta: -1, reason: "hack",
    });
    assert.equal(r.status, 403, "justering på annen-front-lager skal nektes");
  });

  it("POST /api/admin/inventory/transfers: cross-front kombo blokkeres", async () => {
    const r = await call(app, "POST", "/api/admin/inventory/transfers", frontA, {
      fromWarehouseId: whA, toWarehouseId: whB,
      items: [{ sku: `${tag}-SKU-A`, quantity: 1 }],
    });
    assert.equal(r.status, 403, "overføring til annen-front-lager skal nektes");
  });
});
