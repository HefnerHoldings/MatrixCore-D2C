// Task #898 — Integrasjonstest for `PUT /api/admin/products/:id/images/reorder`
// mot ekte Postgres. Følger samme mønster som
// `server/routes/storefront-v1.real-db.integration.test.ts`: skipper rent
// hvis DATABASE_URL ikke er satt, monterer route-en på en minimal Express
// med admin-session og rydder opp etter hver test.

import { describe, it, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import { eq, inArray } from "drizzle-orm";

import { db } from "../db";
import { products, productImages } from "@shared/schema";
import { registerIntelligenceRoutes } from "./intelligence";
import { ensureProductImagesTable } from "../services/product-images-ensure";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

function makeApp(): express.Express {
  const app = express();
  app.use(express.json());
  app.use((req: Request, _res: Response, next: NextFunction) => {
    (req as Request & { session?: Record<string, unknown> }).session = {
      isAdmin: true,
      userId: "test-admin-898",
      role: "superadmin",
      frontId: null,
    };
    next();
  });
  registerIntelligenceRoutes(app);
  return app;
}

interface JsonResponse {
  status: number;
  body: unknown;
}

async function request(
  app: express.Express,
  method: string,
  path: string,
  body?: unknown,
): Promise<JsonResponse> {
  return new Promise((resolve, reject) => {
    const server = app.listen(0, () => {
      const port = (server.address() as { port: number }).port;
      const data = body !== undefined ? JSON.stringify(body) : undefined;
      const headers: Record<string, string> = {};
      if (data) {
        headers["Content-Type"] = "application/json";
        headers["Content-Length"] = String(Buffer.byteLength(data));
      }
      const req = http.request(
        { host: "127.0.0.1", port, path, method, headers },
        (res: import("http").IncomingMessage) => {
          const chunks: Buffer[] = [];
          res.on("data", (c: Buffer) => chunks.push(c));
          res.on("end", () => {
            server.close();
            const text = Buffer.concat(chunks).toString("utf8");
            let parsed: unknown = text;
            try { parsed = JSON.parse(text); } catch { /* keep raw */ }
            resolve({ status: res.statusCode ?? 0, body: parsed });
          });
          res.on("error", (err) => { server.close(); reject(err); });
        },
      );
      req.on("error", (err) => { server.close(); reject(err); });
      if (data) req.write(data);
      req.end();
    });
  });
}

const RUN_ID = `${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
let seq = 0;
function nextSlug(): string { return `t898-${RUN_ID}-${++seq}`; }

interface SeedResult {
  productId: string;
  slug: string;
  imageIds: string[];
}

async function seedProductWithImages(count: number): Promise<SeedResult> {
  const slug = nextSlug();
  const [prod] = await db
    .insert(products)
    .values({ name: `T898 ${slug}`, slug, status: "active" })
    .returning({ id: products.id });
  const imageIds: string[] = [];
  for (let i = 0; i < count; i++) {
    const [img] = await db
      .insert(productImages)
      .values({
        productId: prod.id,
        url: `https://cdn.test/t898/${slug}/${i}.jpg`,
        alt: `bilde ${i}`,
        isPrimary: i === 0,
        sortOrder: i,
      })
      .returning({ id: productImages.id });
    imageIds.push(img.id);
  }
  return { productId: prod.id, slug, imageIds };
}

describe("Task #898 — reorder produktbilder", { skip: SKIP }, () => {
  before(async () => {
    await ensureProductImagesTable();
  });

  const createdProductIds: string[] = [];
  afterEach(async () => {
    if (createdProductIds.length === 0) return;
    try {
      await db.delete(productImages).where(inArray(productImages.productId, createdProductIds));
      await db.delete(products).where(inArray(products.id, createdProductIds));
    } catch { /* best-effort */ }
    createdProductIds.length = 0;
  });

  it("oppdaterer sortOrder i én transaksjon når lista er gyldig", async () => {
    const seed = await seedProductWithImages(4);
    createdProductIds.push(seed.productId);
    const app = makeApp();
    // Snu rekkefølgen.
    const reversed = [...seed.imageIds].reverse();
    const res = await request(app, "PUT", `/api/admin/products/${seed.productId}/images/reorder`, {
      imageIds: reversed,
    });
    assert.equal(res.status, 200);
    const body = res.body as { ok: boolean; updated: number; images: Array<{ id: string; sortOrder: number; isPrimary: boolean }> };
    assert.equal(body.ok, true);
    assert.equal(body.updated, 4);
    // Verifiser sortOrder i DB direkte (ikke bare via response).
    const rows = await db
      .select({ id: productImages.id, sortOrder: productImages.sortOrder, isPrimary: productImages.isPrimary })
      .from(productImages)
      .where(eq(productImages.productId, seed.productId))
      .orderBy(productImages.sortOrder);
    assert.deepEqual(rows.map((r) => r.id), reversed);
    assert.deepEqual(rows.map((r) => r.sortOrder), [0, 1, 2, 3]);
    // isPrimary-flagget skal ikke endres av reorder.
    const primaryCount = rows.filter((r) => r.isPrimary).length;
    assert.equal(primaryCount, 1);
  });

  it("aksepterer slug i URL-en og resolver til produkt-id", async () => {
    const seed = await seedProductWithImages(3);
    createdProductIds.push(seed.productId);
    const app = makeApp();
    const reordered = [seed.imageIds[1], seed.imageIds[2], seed.imageIds[0]];
    const res = await request(app, "PUT", `/api/admin/products/${seed.slug}/images/reorder`, {
      imageIds: reordered,
    });
    assert.equal(res.status, 200);
    const rows = await db
      .select({ id: productImages.id, sortOrder: productImages.sortOrder })
      .from(productImages)
      .where(eq(productImages.productId, seed.productId))
      .orderBy(productImages.sortOrder);
    assert.deepEqual(rows.map((r) => r.id), reordered);
  });

  it("returnerer 404 hvis en image-id ikke tilhører produktet", async () => {
    const seed = await seedProductWithImages(2);
    createdProductIds.push(seed.productId);
    const app = makeApp();
    const res = await request(app, "PUT", `/api/admin/products/${seed.productId}/images/reorder`, {
      imageIds: [seed.imageIds[0], "00000000-0000-0000-0000-000000000000"],
    });
    assert.equal(res.status, 404);
  });

  it("returnerer 409 hvis lista mangler eksisterende bilder (mismatch)", async () => {
    const seed = await seedProductWithImages(3);
    createdProductIds.push(seed.productId);
    const app = makeApp();
    // Send bare 2 av 3 — DB-en har 3 bilder, så vi må refetche.
    const res = await request(app, "PUT", `/api/admin/products/${seed.productId}/images/reorder`, {
      imageIds: [seed.imageIds[0], seed.imageIds[1]],
    });
    assert.equal(res.status, 409);
    // Ingenting skal ha endret seg.
    const rows = await db
      .select({ id: productImages.id, sortOrder: productImages.sortOrder })
      .from(productImages)
      .where(eq(productImages.productId, seed.productId))
      .orderBy(productImages.sortOrder);
    assert.deepEqual(rows.map((r) => r.sortOrder), [0, 1, 2]);
    assert.deepEqual(rows.map((r) => r.id), seed.imageIds);
  });

  it("returnerer 400 ved duplikater i input-arrayen", async () => {
    const seed = await seedProductWithImages(2);
    createdProductIds.push(seed.productId);
    const app = makeApp();
    const res = await request(app, "PUT", `/api/admin/products/${seed.productId}/images/reorder`, {
      imageIds: [seed.imageIds[0], seed.imageIds[0]],
    });
    assert.equal(res.status, 400);
  });

  it("returnerer 400 hvis imageIds ikke er en array", async () => {
    const seed = await seedProductWithImages(2);
    createdProductIds.push(seed.productId);
    const app = makeApp();
    const res = await request(app, "PUT", `/api/admin/products/${seed.productId}/images/reorder`, {
      imageIds: "ikke-en-array",
    });
    assert.equal(res.status, 400);
  });
});
