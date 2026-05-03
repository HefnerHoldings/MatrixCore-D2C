// Task #814 — Integrasjonstester for /api/discount-codes/apply og
// storage.incrementDiscountCodeUsesAtomic.
//
// Endepunktet håndhever flere regler (active flag, datoer, max uses, min
// order, front-scope, produkt-/kategori-scope) som har direkte påvirkning
// på inntekt — en regresjon her kan koste penger eller gi bort utilsiktede
// rabatter. Testene seeder ekte rabatt-koder via Drizzle, kaller
// endepunktet over loopback og verifiserer både avvisningsgrunner,
// rabattkalkulering for percentage / fixed_amount / free_shipping og at
// `incrementDiscountCodeUsesAtomic` ikke kan overstige `maxUses` selv ved
// samtidige requests.
//
// Krever DATABASE_URL (samme mønster som de øvrige integration-testene
// under server/routes/).
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import { eq, inArray } from "drizzle-orm";

import { db } from "../db";
import { discountCodes } from "@shared/schema";
import { registerAdminDiscountCodeRoutes } from "./admin-discount-codes";
import { incrementDiscountCodeUsesAtomic } from "../storage/system";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

function makeApp(): express.Express {
  const app = express();
  app.use(express.json());
  registerAdminDiscountCodeRoutes(app);
  return app;
}

async function call(
  app: express.Express,
  path: string,
  body: unknown,
): Promise<{ status: number; body: any }> {
  return new Promise((resolve) => {
    const server = app.listen(0, () => {
      const port = (server.address() as { port: number }).port;
      const data = JSON.stringify(body);
      const req = http.request(
        {
          host: "127.0.0.1",
          port,
          path,
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Content-Length": String(Buffer.byteLength(data)),
          },
        },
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
      req.write(data);
      req.end();
    });
  });
}

describe("/api/discount-codes/apply — valideringsregler (Task #814)", { skip: SKIP }, () => {
  const app = makeApp();
  const suffix = `t814-${Date.now()}`;
  const insertedIds: string[] = [];

  async function seed(overrides: Partial<typeof discountCodes.$inferInsert> & { code: string }) {
    const [row] = await db
      .insert(discountCodes)
      .values({
        discountType: "percentage",
        discountValue: 10,
        isActive: true,
        scope: "all",
        ...overrides,
        code: overrides.code.toUpperCase(),
      })
      .returning();
    insertedIds.push(row.id);
    return row;
  }

  after(async () => {
    if (insertedIds.length) {
      await db.delete(discountCodes).where(inArray(discountCodes.id, insertedIds));
    }
  });

  it("returnerer 404 for ukjent kode", async () => {
    const res = await call(app, "/api/discount-codes/apply", {
      code: `MISSING-${suffix}`,
      orderAmount: 1000,
    });
    assert.equal(res.status, 404);
    assert.equal(res.body.ok, false);
  });

  it("avviser pauset (isActive=false) kode", async () => {
    const dc = await seed({ code: `PAUSED-${suffix}`, isActive: false });
    const res = await call(app, "/api/discount-codes/apply", {
      code: dc.code,
      orderAmount: 1000,
    });
    assert.equal(res.status, 400);
    assert.equal(res.body.ok, false);
    assert.match(String(res.body.error), /pauset/i);
  });

  it("avviser kode som ikke er aktiv enda (startsAt i framtiden)", async () => {
    const dc = await seed({
      code: `FUTURE-${suffix}`,
      startsAt: new Date(Date.now() + 60 * 60 * 1000),
    });
    const res = await call(app, "/api/discount-codes/apply", {
      code: dc.code,
      orderAmount: 1000,
    });
    assert.equal(res.status, 400);
    assert.match(String(res.body.error), /ikke aktiv enda/i);
  });

  it("avviser utløpt kode (expiresAt i fortiden)", async () => {
    const dc = await seed({
      code: `EXPIRED-${suffix}`,
      expiresAt: new Date(Date.now() - 60 * 60 * 1000),
    });
    const res = await call(app, "/api/discount-codes/apply", {
      code: dc.code,
      orderAmount: 1000,
    });
    assert.equal(res.status, 400);
    assert.match(String(res.body.error), /utløpt/i);
  });

  it("avviser kode der maxUses er nådd", async () => {
    const dc = await seed({ code: `MAXED-${suffix}`, maxUses: 3 });
    await db.update(discountCodes).set({ usesCount: 3 }).where(eq(discountCodes.id, dc.id));
    const res = await call(app, "/api/discount-codes/apply", {
      code: dc.code,
      orderAmount: 1000,
    });
    assert.equal(res.status, 400);
    assert.match(String(res.body.error), /maks bruk/i);
  });

  it("avviser ordre under minOrderValue", async () => {
    const dc = await seed({ code: `MIN-${suffix}`, minOrderValue: 500 });
    const res = await call(app, "/api/discount-codes/apply", {
      code: dc.code,
      orderAmount: 100,
    });
    assert.equal(res.status, 400);
    assert.match(String(res.body.error), /minst kr 500/i);
  });

  it("avviser kode bundet til front når frontId mangler eller er feil", async () => {
    const dc = await seed({ code: `FRONT-${suffix}`, frontId: "front-A" });

    const missing = await call(app, "/api/discount-codes/apply", {
      code: dc.code,
      orderAmount: 1000,
    });
    assert.equal(missing.status, 400);
    assert.match(String(missing.body.error), /denne fronten/i);

    const wrong = await call(app, "/api/discount-codes/apply", {
      code: dc.code,
      orderAmount: 1000,
      frontId: "front-B",
    });
    assert.equal(wrong.status, 400);

    const ok = await call(app, "/api/discount-codes/apply", {
      code: dc.code,
      orderAmount: 1000,
      frontId: "front-A",
    });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.ok, true);
  });

  it("avviser kode med scope=products når ingen kurv-produkter matcher", async () => {
    const dc = await seed({
      code: `PROD-${suffix}`,
      scope: "products",
      scopeIds: ["prod-1", "prod-2"],
    });
    const miss = await call(app, "/api/discount-codes/apply", {
      code: dc.code,
      orderAmount: 1000,
      productIds: ["prod-X"],
    });
    assert.equal(miss.status, 400);
    assert.match(String(miss.body.error), /produktene/i);

    const hit = await call(app, "/api/discount-codes/apply", {
      code: dc.code,
      orderAmount: 1000,
      productIds: ["prod-X", "prod-2"],
    });
    assert.equal(hit.status, 200);
  });

  it("avviser kode med scope=categories når ingen kurv-kategorier matcher", async () => {
    const dc = await seed({
      code: `CAT-${suffix}`,
      scope: "categories",
      scopeIds: ["cat-1"],
    });
    const miss = await call(app, "/api/discount-codes/apply", {
      code: dc.code,
      orderAmount: 1000,
      categoryIds: ["cat-X"],
    });
    assert.equal(miss.status, 400);
    assert.match(String(miss.body.error), /kategoriene/i);

    const hit = await call(app, "/api/discount-codes/apply", {
      code: dc.code,
      orderAmount: 1000,
      categoryIds: ["cat-1"],
    });
    assert.equal(hit.status, 200);
  });

  it("kalkulerer percentage-rabatt korrekt", async () => {
    const dc = await seed({
      code: `PCT-${suffix}`,
      discountType: "percentage",
      discountValue: 25,
    });
    const res = await call(app, "/api/discount-codes/apply", {
      code: dc.code,
      orderAmount: 800,
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.discountType, "percentage");
    assert.equal(res.body.discountAmount, 200); // 25% av 800
    assert.equal(res.body.freeShipping, false);
  });

  it("kalkulerer fixed_amount-rabatt og kapper på ordre-totalen", async () => {
    const dc = await seed({
      code: `FIXED-${suffix}`,
      discountType: "fixed_amount",
      discountValue: 500,
    });
    const normal = await call(app, "/api/discount-codes/apply", {
      code: dc.code,
      orderAmount: 1000,
    });
    assert.equal(normal.status, 200);
    assert.equal(normal.body.discountAmount, 500);

    const capped = await call(app, "/api/discount-codes/apply", {
      code: dc.code,
      orderAmount: 200,
    });
    assert.equal(capped.status, 200);
    assert.equal(capped.body.discountAmount, 200); // ikke større enn ordren
  });

  it("flagger free_shipping uten å trekke fra ordre-beløp", async () => {
    const dc = await seed({
      code: `SHIP-${suffix}`,
      discountType: "free_shipping",
      discountValue: 0,
    });
    const res = await call(app, "/api/discount-codes/apply", {
      code: dc.code,
      orderAmount: 1000,
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.freeShipping, true);
    assert.equal(res.body.discountAmount, 0);
  });

  it("apply-endepunktet er validate-only og inkrementerer ALDRI usesCount", async () => {
    // Endepunktet er offentlig (uautentisert) — selve innløsningen MÅ
    // skje i en betrodd ordre-finaliseringsflyt via
    // storage.incrementDiscountCodeUsesAtomic. Hvis denne testen begynner
    // å feile fordi /apply skriver til DB, er det en sikkerhetsregresjon
    // (uautentisert tømming av kampanje-koder).
    const dc = await seed({ code: `NOINC-${suffix}` });
    await call(app, "/api/discount-codes/apply", { code: dc.code, orderAmount: 1000 });
    await call(app, "/api/discount-codes/apply", { code: dc.code, orderAmount: 1000 });
    const [reread] = await db
      .select()
      .from(discountCodes)
      .where(eq(discountCodes.id, dc.id));
    assert.equal(reread.usesCount, 0);
  });
});

describe("incrementDiscountCodeUsesAtomic — atomisk innløsning (Task #814)", { skip: SKIP }, () => {
  const insertedIds: string[] = [];
  const suffix = `t814-inc-${Date.now()}`;

  async function seed(overrides: Partial<typeof discountCodes.$inferInsert> & { code: string }) {
    const [row] = await db
      .insert(discountCodes)
      .values({
        discountType: "percentage",
        discountValue: 10,
        isActive: true,
        scope: "all",
        ...overrides,
      })
      .returning();
    insertedIds.push(row.id);
    return row;
  }

  after(async () => {
    if (insertedIds.length) {
      await db.delete(discountCodes).where(inArray(discountCodes.id, insertedIds));
    }
  });

  it("inkrementerer usesCount når koden er aktiv og under maxUses", async () => {
    const dc = await seed({ code: `INC-OK-${suffix}`, maxUses: 5 });
    const updated = await incrementDiscountCodeUsesAtomic(dc.id);
    assert.ok(updated, "forventet returnert rad");
    assert.equal(updated!.usesCount, 1);
  });

  it("returnerer undefined når koden er deaktivert", async () => {
    const dc = await seed({ code: `INC-OFF-${suffix}`, isActive: false });
    const updated = await incrementDiscountCodeUsesAtomic(dc.id);
    assert.equal(updated, undefined);
  });

  it("blokkerer inkrement når maxUses allerede er nådd", async () => {
    const dc = await seed({ code: `INC-MAX-${suffix}`, maxUses: 1 });
    const first = await incrementDiscountCodeUsesAtomic(dc.id);
    assert.ok(first);
    assert.equal(first!.usesCount, 1);
    const second = await incrementDiscountCodeUsesAtomic(dc.id);
    assert.equal(second, undefined, "andre innløsning skal ikke krysse maxUses");
  });

  it("er trygg ved samtidige requests (race) — overstiger aldri maxUses", async () => {
    const dc = await seed({ code: `INC-RACE-${suffix}`, maxUses: 3 });
    const results = await Promise.all(
      Array.from({ length: 10 }, () => incrementDiscountCodeUsesAtomic(dc.id)),
    );
    const successes = results.filter((r) => r !== undefined).length;
    assert.equal(successes, 3, "kun maxUses=3 innløsninger skal lykkes");

    const [reread] = await db
      .select()
      .from(discountCodes)
      .where(eq(discountCodes.id, dc.id));
    assert.equal(reread.usesCount, 3);
  });
});
