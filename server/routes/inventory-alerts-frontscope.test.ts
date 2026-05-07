// Task #978 — Filtrer lavt-lager-varslene i Innsikt per front.
//
// Verifiserer at GET /api/admin/inventory/alerts kun viser SKUer som faktisk
// har lager i den innloggede partner-fronten:
//   1) Partner-A ser kun SKUer der A har minst ett lager med en
//      stock_per_warehouse-rad.
//   2) Partner-A ser ikke SKUer som kun ligger i partner-B sine lagre.
//   3) Beholdningen som vises er summen for fronten (ikke global stock).
//   4) Super-admin (frontId=null) ser fortsatt alle SKUer som krysser
//      terskelen globalt (eksisterende oppførsel).

import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import { eq, inArray } from "drizzle-orm";

import { db } from "../db";
import { fronts } from "@shared/schema/fronts";
import { warehouses, stockPerWarehouse } from "@shared/schema/inventory-ext";
import { productInventory } from "@shared/schema/intelligence";
import { wooSyncLog } from "@shared/schema/orders";
import { ensureInventoryExtTables } from "../services/inventory-ext-ensure";
import { registerIntelligenceRoutes } from "./intelligence";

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
      userId: "test-admin-978",
      role,
      frontId: fid,
    };
    next();
  });
  registerIntelligenceRoutes(app);
  return app;
}

async function call(
  app: express.Express,
  path: string,
  frontId: string | null,
): Promise<{ status: number; body: { synced: boolean; alerts: Array<{ sku: string; stock: number; severity: string }> } }> {
  return new Promise((resolve) => {
    const server = app.listen(0, () => {
      const port = (server.address() as { port: number }).port;
      const headers: Record<string, string> = {};
      if (frontId) headers["x-test-front-id"] = frontId;
      const req = http.request(
        { host: "127.0.0.1", port, path, method: "GET", headers },
        (res: import("http").IncomingMessage) => {
          let buf = "";
          res.on("data", (c: Buffer) => (buf += c.toString("utf8")));
          res.on("end", () => {
            server.close();
            resolve({ status: res.statusCode ?? 0, body: JSON.parse(buf) });
          });
        },
      );
      req.end();
    });
  });
}

describe("Task #978 — inventory/alerts per-front-filtrering", { skip: SKIP }, () => {
  const app = makeApp();
  const tag = `t978-${Date.now()}`;

  let frontA = "";
  let frontB = "";
  let whA = "";
  let whB = "";
  let syncLogId = "";
  const skuShared = `${tag}-SHARED`;
  const skuOnlyB = `${tag}-ONLYB`;
  const inventoryIds: string[] = [];

  before(async () => {
    await ensureInventoryExtTables();

    const [a] = await db.insert(fronts).values({ slug: `${tag}-a`, name: `Front A ${tag}` }).returning();
    const [b] = await db.insert(fronts).values({ slug: `${tag}-b`, name: `Front B ${tag}` }).returning();
    frontA = a.id;
    frontB = b.id;

    const [whAr] = await db.insert(warehouses).values({
      code: `${tag}-WH-A`, name: "WH A", frontId: frontA,
    }).returning();
    const [whBr] = await db.insert(warehouses).values({
      code: `${tag}-WH-B`, name: "WH B", frontId: frontB,
    }).returning();
    whA = whAr.id;
    whB = whBr.id;

    // Sørg for at alerts-endepunktet ikke returnerer synced=false.
    const [log] = await db.insert(wooSyncLog).values({
      syncType: "inventory",
      status: "success",
    }).returning();
    syncLogId = log.id;

    // Inventar-rader (terskel høy så de havner under terskelen for fronten
    // som har dem).
    const [invShared] = await db.insert(productInventory).values({
      sku: skuShared,
      productName: `Delt SKU ${tag}`,
      stockQuantity: 100, // global teller — irrelevant for partner-fronten
      lowStockThreshold: 10,
      stockStatus: "instock",
      manageStock: true,
    }).returning();
    const [invOnlyB] = await db.insert(productInventory).values({
      sku: skuOnlyB,
      productName: `Kun-B SKU ${tag}`,
      stockQuantity: 0, // global utsolgt — men ikke A sitt problem
      lowStockThreshold: 10,
      stockStatus: "outofstock",
      manageStock: true,
    }).returning();
    inventoryIds.push(invShared.id, invOnlyB.id);

    // Per-warehouse beholdning:
    // - skuShared: A har 2 (under terskel 10), B har 80 (over)
    // - skuOnlyB:  kun B har lager (5)
    await db.insert(stockPerWarehouse).values([
      { warehouseId: whA, sku: skuShared, quantity: 2 },
      { warehouseId: whB, sku: skuShared, quantity: 80 },
      { warehouseId: whB, sku: skuOnlyB, quantity: 5 },
    ]);
  });

  after(async () => {
    try {
      await db.delete(stockPerWarehouse).where(inArray(stockPerWarehouse.warehouseId, [whA, whB].filter(Boolean)));
    } catch { /* best-effort */ }
    try {
      if (inventoryIds.length) await db.delete(productInventory).where(inArray(productInventory.id, inventoryIds));
    } catch { /* best-effort */ }
    try {
      await db.delete(warehouses).where(inArray(warehouses.id, [whA, whB].filter(Boolean)));
    } catch { /* best-effort */ }
    try {
      if (syncLogId) await db.delete(wooSyncLog).where(eq(wooSyncLog.id, syncLogId));
    } catch { /* best-effort */ }
    try {
      if (frontA) await db.delete(fronts).where(eq(fronts.id, frontA));
      if (frontB) await db.delete(fronts).where(eq(fronts.id, frontB));
    } catch { /* best-effort */ }
  });

  it("partner-A ser SKU under terskel for A (front-sum 2), men IKKE skuOnlyB", async () => {
    const r = await call(app, "/api/admin/inventory/alerts", frontA);
    assert.equal(r.status, 200);
    assert.equal(r.body.synced, true);

    const aShared = r.body.alerts.find((x) => x.sku === skuShared);
    const aOnlyB = r.body.alerts.find((x) => x.sku === skuOnlyB);

    assert.ok(aShared, "skuShared skal vises for partner-A (har 2 stk i A, under terskel 10)");
    assert.equal(aShared.stock, 2, "stock for partner-A skal være per-front-sum, ikke global");
    assert.equal(aShared.severity, "low");

    assert.equal(aOnlyB, undefined, "skuOnlyB skal IKKE vises for partner-A — det ligger kun i B sine lagre");
  });

  it("partner-B ser skuOnlyB (utsolgt for B) men IKKE skuShared (har 80 i B, over terskel)", async () => {
    const r = await call(app, "/api/admin/inventory/alerts", frontB);
    assert.equal(r.status, 200);

    const bShared = r.body.alerts.find((x) => x.sku === skuShared);
    const bOnlyB = r.body.alerts.find((x) => x.sku === skuOnlyB);

    assert.equal(bShared, undefined, "skuShared har 80 stk i B (over terskel 10) — skal ikke gi varsel hos B");
    assert.ok(bOnlyB, "skuOnlyB skal vises for partner-B");
    assert.equal(bOnlyB.stock, 5);
  });

  it("super-admin (frontId=null) ser globale varsler basert på productInventory som før", async () => {
    const r = await call(app, "/api/admin/inventory/alerts", null);
    assert.equal(r.status, 200);

    // skuOnlyB er global outofstock → skal være med for super-admin.
    const sOnlyB = r.body.alerts.find((x) => x.sku === skuOnlyB);
    assert.ok(sOnlyB, "super-admin skal se skuOnlyB (global outofstock)");
    assert.equal(sOnlyB.severity, "out");

    // skuShared har global stock 100 (over terskel 10) og ikke outofstock —
    // skal ikke gi varsel for super-admin.
    const sShared = r.body.alerts.find((x) => x.sku === skuShared);
    assert.equal(sShared, undefined, "skuShared er over terskel globalt — ingen super-admin-varsel");
  });
});
