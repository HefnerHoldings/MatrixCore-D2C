// Task #2457 — Integrasjons-test for POS-PWA-ens barcode/SKU-oppslag.
// Endepunkt: `GET /api/pos/public/products/lookup?barcode=<sku>`.
//
// Dekker:
//   - Auth: ingen Bearer-token → 401, ukjent token → 401.
//   - Treff: kjent SKU under samme tenant → 200 med navn + priceOre.
//     Verifiserer at `productInventory.priceOre` overstyrer
//     `products.basePriceOre` når den er satt.
//   - Miss: ukjent barcode → 404.
//   - Tenant-isolasjon: en terminal i tenant A får 404 når den slår
//     opp et produkt som tilhører tenant B (selv om SKU-en finnes i
//     `product_inventory`). Dette er kritisk for multi-tenant — uten
//     dette ville en kasse i én butikk kunne se priser fra en annen.

import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import { eq, inArray } from "drizzle-orm";

import { db } from "../db";
import { posTerminals } from "@shared/schema";
import { products, productInventory } from "@shared/schema/intelligence";
import { registerPosPublicRoutes } from "./pos-public";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

function makeApp(): express.Express {
  const app = express();
  app.use(express.json());
  registerPosPublicRoutes(app);
  return app;
}

function getWithAuth(
  app: express.Express,
  path: string,
  authHeader?: string,
): Promise<{ status: number; body: any }> {
  return new Promise((resolve) => {
    const server = app.listen(0, () => {
      const port = (server.address() as { port: number }).port;
      const headers: Record<string, string> = {};
      if (authHeader !== undefined) headers["Authorization"] = authHeader;
      const req = http.request({ host: "127.0.0.1", port, path, method: "GET", headers }, (res) => {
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
      });
      req.end();
    });
  });
}

describe("/api/pos/public/products/lookup — barcode-oppslag (Task #2457)", { skip: SKIP }, () => {
  const app = makeApp();
  const suffix = `t2457-pos-${Date.now()}`;

  // Vi bruker eksisterende string-tenant-IDs (ikke tenant-rader) — POS-
  // endepunktet sammenligner kun strenger på `terminal.tenantId` mot
  // `products.tenantId`. Det matcher hvordan systemet faktisk kjører
  // (legacy `'matrixcore'`-default + bootstrappede UUIDs).
  const tenantA = `tenant-a-${suffix}`;
  const tenantB = `tenant-b-${suffix}`;

  let terminalAId = "";
  let terminalBId = "";
  let terminalATokenValid = "";
  let terminalBTokenValid = "";
  let productAId = "";
  let productBId = "";
  let inventoryAId = "";
  let inventoryBId = "";

  const skuA = `SKU-A-${suffix}`;
  const skuB = `SKU-B-${suffix}`;

  before(async () => {
    terminalATokenValid = `tok-A-${suffix}`;
    terminalBTokenValid = `tok-B-${suffix}`;

    const [tA] = await db.insert(posTerminals).values({
      tenantId: tenantA,
      name: `Kasse A ${suffix}`,
      kind: "pwa",
      status: "active",
      authToken: terminalATokenValid,
    }).returning();
    terminalAId = tA.id;

    const [tB] = await db.insert(posTerminals).values({
      tenantId: tenantB,
      name: `Kasse B ${suffix}`,
      kind: "pwa",
      status: "active",
      authToken: terminalBTokenValid,
    }).returning();
    terminalBId = tB.id;

    // Produkt A i tenant A med priceOre-override på inventory-raden.
    const [pA] = await db.insert(products).values({
      name: `Produkt A ${suffix}`,
      slug: `produkt-a-${suffix}`,
      basePriceOre: 10000,         // 100,00 NOK — skal IKKE brukes
      currency: "NOK",
      status: "active",
      tenantId: tenantA,
    }).returning();
    productAId = pA.id;

    const [iA] = await db.insert(productInventory).values({
      sku: skuA,
      productId: productAId,
      productName: pA.name,
      stockQuantity: 5,
      priceOre: 24900,             // 249,00 NOK — skal vinne over basePriceOre
    }).returning();
    inventoryAId = iA.id;

    // Produkt B i tenant B uten priceOre-override (faller tilbake til
    // products.basePriceOre).
    const [pB] = await db.insert(products).values({
      name: `Produkt B ${suffix}`,
      slug: `produkt-b-${suffix}`,
      basePriceOre: 19900,
      currency: "NOK",
      status: "active",
      tenantId: tenantB,
    }).returning();
    productBId = pB.id;

    const [iB] = await db.insert(productInventory).values({
      sku: skuB,
      productId: productBId,
      productName: pB.name,
      stockQuantity: 3,
      priceOre: null,              // tving fallback til basePriceOre
    }).returning();
    inventoryBId = iB.id;
  });

  after(async () => {
    const invIds = [inventoryAId, inventoryBId].filter(Boolean);
    if (invIds.length) await db.delete(productInventory).where(inArray(productInventory.id, invIds));
    const prodIds = [productAId, productBId].filter(Boolean);
    if (prodIds.length) await db.delete(products).where(inArray(products.id, prodIds));
    const termIds = [terminalAId, terminalBId].filter(Boolean);
    if (termIds.length) await db.delete(posTerminals).where(inArray(posTerminals.id, termIds));
  });

  it("uten Bearer-token → 401", async () => {
    const res = await getWithAuth(app, `/api/pos/public/products/lookup?barcode=${skuA}`);
    assert.equal(res.status, 401);
    assert.match(String(res.body?.error ?? ""), /Bearer/);
  });

  it("ukjent terminal-token → 401", async () => {
    const res = await getWithAuth(
      app,
      `/api/pos/public/products/lookup?barcode=${skuA}`,
      `Bearer not-a-real-token-${suffix}`,
    );
    assert.equal(res.status, 401);
    assert.match(String(res.body?.error ?? ""), /terminal/i);
  });

  it("manglende barcode-query → 400", async () => {
    const res = await getWithAuth(
      app,
      `/api/pos/public/products/lookup`,
      `Bearer ${terminalATokenValid}`,
    );
    assert.equal(res.status, 400);
    assert.match(String(res.body?.error ?? ""), /barcode/i);
  });

  it("treff: kjent SKU i samme tenant → 200 med produkt-info og priceOre fra inventory", async () => {
    const res = await getWithAuth(
      app,
      `/api/pos/public/products/lookup?barcode=${skuA}`,
      `Bearer ${terminalATokenValid}`,
    );
    assert.equal(res.status, 200);
    assert.equal(res.body.product.id, productAId);
    assert.equal(res.body.product.sku, skuA);
    assert.match(String(res.body.product.name), new RegExp(`Produkt A ${suffix}`));
    // priceOre fra inventory (24900) skal vinne over products.basePriceOre (10000).
    assert.equal(res.body.priceOre, 24900);
  });

  it("treff: SKU uten priceOre faller tilbake til products.basePriceOre", async () => {
    const res = await getWithAuth(
      app,
      `/api/pos/public/products/lookup?barcode=${skuB}`,
      `Bearer ${terminalBTokenValid}`,
    );
    assert.equal(res.status, 200);
    assert.equal(res.body.priceOre, 19900);
  });

  it("miss: ukjent barcode → 404", async () => {
    const res = await getWithAuth(
      app,
      `/api/pos/public/products/lookup?barcode=ukjent-sku-${suffix}`,
      `Bearer ${terminalATokenValid}`,
    );
    assert.equal(res.status, 404);
    assert.match(String(res.body?.error ?? ""), /Ikke funnet/i);
  });

  it("tenant-isolasjon: terminal i tenant A får 404 for produkt i tenant B", async () => {
    // skuB tilhører productB som er i tenantB. Terminal A er i tenantA.
    // Lookup må returnere 404 selv om SKU-en finnes globalt.
    const res = await getWithAuth(
      app,
      `/api/pos/public/products/lookup?barcode=${skuB}`,
      `Bearer ${terminalATokenValid}`,
    );
    assert.equal(res.status, 404);
    assert.match(String(res.body?.error ?? ""), /Ikke funnet/i);
  });

  it("tenant-isolasjon (motsatt vei): terminal i tenant B får 404 for produkt i tenant A", async () => {
    const res = await getWithAuth(
      app,
      `/api/pos/public/products/lookup?barcode=${skuA}`,
      `Bearer ${terminalBTokenValid}`,
    );
    assert.equal(res.status, 404);
  });
});
