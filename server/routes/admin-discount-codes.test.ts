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
import { describe, it, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import { eq, inArray } from "drizzle-orm";

import { db } from "../db";
import { discountCodes, discountCodeUses } from "@shared/schema";
import { registerAdminDiscountCodeRoutes } from "./admin-discount-codes";
import {
  incrementDiscountCodeUsesAtomic,
  countActiveDiscountCodeUsesForCustomer,
  refundDiscountCodeUsesForOrder,
} from "../storage/system";
import { _resetIpRateLimitForTests } from "../middleware/ip-rate-limit";
import { ensureDiscountCodeColumns } from "../storage/system";

// Task #1966 — Sørg for at idempotente ALTER-er på discount_codes (tiers,
// buy/get-quantity, batch_id, trigger_kind etc) er kjørt i test-DB-en før
// noe seedes — db:push i CI rekker ikke alle nye kolonner i tide.
before(async () => {
  if (process.env.DATABASE_URL) {
    await ensureDiscountCodeColumns();
  }
});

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

  // Task #1966 — Reset IP-rate-limit-buckets mellom hver test så loopback
  // ikke treffer 10/min-grensen og kollapser eldre apply-tester.
  beforeEach(() => { _resetIpRateLimitForTests(); });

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
    // Task #1963 — minOrderValue er ØRE; 50000 øre = 500 kr i feilmelding.
    const dc = await seed({ code: `MIN-${suffix}`, minOrderValue: 50000 });
    const res = await call(app, "/api/discount-codes/apply", {
      code: dc.code,
      orderAmount: 100,
    });
    assert.equal(res.status, 400);
    assert.match(String(res.body.error), /minst kr 500/i);
  });

  it("avviser kode bundet til front når frontId mangler eller er feil", async () => {
    const dc = await seed({ code: `FRONT-${suffix}`, frontId: "front-A" });

    // Task #1963 — Front-scopet oppslag returnerer 404 (ukjent) når
    // ingen global kode finnes med denne strengen — det er strengere
    // og hindrer at en kode-eksistens lekker på tvers av fronter.
    const missing = await call(app, "/api/discount-codes/apply", {
      code: dc.code,
      orderAmount: 1000,
    });
    assert.equal(missing.status, 404);
    assert.match(String(missing.body.error), /ukjent rabatt-kode/i);

    const wrong = await call(app, "/api/discount-codes/apply", {
      code: dc.code,
      orderAmount: 1000,
      frontId: "front-B",
    });
    assert.equal(wrong.status, 404);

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

// Task #1963 — Nye tester: maxUsesPerCustomer-håndhevelse,
// refund-aware telleverk, øre→kr i minOrderValue-melding.
describe("Task #1963 — maxUsesPerCustomer + refund-aware uses", { skip: SKIP }, () => {
  const app = makeApp();
  const suffix = `t1963-${Date.now()}`;
  const insertedCodeIds: string[] = [];

  // Task #1966 — Samme begrunnelse som #814-suiten over.
  beforeEach(() => { _resetIpRateLimitForTests(); });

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
    insertedCodeIds.push(row.id);
    return row;
  }

  after(async () => {
    if (insertedCodeIds.length) {
      await db.delete(discountCodeUses).where(inArray(discountCodeUses.discountCodeId, insertedCodeIds));
      await db.delete(discountCodes).where(inArray(discountCodes.id, insertedCodeIds));
    }
  });

  it("apply: viser minOrderValue i KR (ikke ØRE) i feilmelding", async () => {
    // minOrderValue lagres som ØRE (9900 = 99 kr). Tidligere bug viste
    // "Krever minst kr 9900" i stedet for "kr 99".
    const dc = await seed({ code: `ORE-${suffix}`, minOrderValue: 9900 });
    const res = await call(app, "/api/discount-codes/apply", {
      code: dc.code,
      orderAmount: 100, // 1 kr i øre
    });
    assert.equal(res.status, 400);
    assert.match(String(res.body.error), /minst kr 99\b/);
    assert.doesNotMatch(String(res.body.error), /9900/);
  });

  it("apply: avviser når kunden allerede har brukt koden (preview) + returnerer BRUKT_MAKS_PER_KUNDE", async () => {
    const dc = await seed({ code: `MAXPC-${suffix}`, maxUsesPerCustomer: 1 });
    // Seed én aktiv use-rad knyttet til e-post.
    await db.insert(discountCodeUses).values({
      discountCodeId: dc.id,
      orderId: `fake-order-${suffix}-1`,
      customerEmailNorm: `repeat-${suffix}@test.local`,
      amountOre: 100,
      status: "active",
    });
    const res = await call(app, "/api/discount-codes/apply", {
      code: dc.code,
      orderAmount: 1000,
      email: `Repeat-${suffix}@TEST.local`, // case + trim normaliseres
    });
    assert.equal(res.status, 400);
    assert.match(String(res.body.error), /allerede brukt/i);
    assert.equal(res.body.errorCode, "BRUKT_MAKS_PER_KUNDE");

    // Ny e-post slipper igjennom.
    const ok = await call(app, "/api/discount-codes/apply", {
      code: dc.code,
      orderAmount: 1000,
      email: `fresh-${suffix}@test.local`,
    });
    assert.equal(ok.status, 200);
  });

  it("countActiveDiscountCodeUsesForCustomer: matcher på e-post / telefon / customerId", async () => {
    const dc = await seed({ code: `COUNT-${suffix}` });
    await db.insert(discountCodeUses).values([
      {
        discountCodeId: dc.id,
        orderId: `count-order-${suffix}-1`,
        customerEmailNorm: `count-${suffix}@test.local`,
        customerPhoneNorm: "4790000001",
        amountOre: 100,
        status: "active",
      },
      {
        discountCodeId: dc.id,
        orderId: `count-order-${suffix}-2`,
        customerEmailNorm: `count-${suffix}@test.local`,
        amountOre: 100,
        status: "refunded", // skal IKKE telles
      },
    ]);

    const byEmail = await countActiveDiscountCodeUsesForCustomer(dc.id, {
      emailNorm: `count-${suffix}@test.local`,
    });
    assert.equal(byEmail, 1, "kun aktive innløsninger telles");

    const byPhone = await countActiveDiscountCodeUsesForCustomer(dc.id, {
      phoneNorm: "4790000001",
    });
    assert.equal(byPhone, 1);

    const none = await countActiveDiscountCodeUsesForCustomer(dc.id, {
      emailNorm: `someoneelse-${suffix}@test.local`,
    });
    assert.equal(none, 0);
  });

  it("refundDiscountCodeUsesForOrder: dekrementerer usesCount og er idempotent", async () => {
    const dc = await seed({ code: `REFUND-${suffix}`, maxUses: 5 });
    // Simuler to innløsninger (samme orderId blir blokkert av unique-
    // indeksen, så vi bruker to forskjellige).
    const orderA = `refund-order-${suffix}-A`;
    const orderB = `refund-order-${suffix}-B`;
    await incrementDiscountCodeUsesAtomic(dc.id, db, {
      orderId: orderA,
      customerEmailNorm: `a-${suffix}@test.local`,
      amountOre: 5000,
    });
    await incrementDiscountCodeUsesAtomic(dc.id, db, {
      orderId: orderB,
      customerEmailNorm: `b-${suffix}@test.local`,
      amountOre: 5000,
    });

    let [reread] = await db.select().from(discountCodes).where(eq(discountCodes.id, dc.id));
    assert.equal(reread.usesCount, 2);

    // Refund ordre A.
    const movedFirst = await refundDiscountCodeUsesForOrder(orderA, "refunded");
    assert.equal(movedFirst, 1);
    [reread] = await db.select().from(discountCodes).where(eq(discountCodes.id, dc.id));
    assert.equal(reread.usesCount, 1, "telleren dekrementeres ved refund");

    // Idempotent: andre kall skal ikke dobbel-dekrementere.
    const movedSecond = await refundDiscountCodeUsesForOrder(orderA, "refunded");
    assert.equal(movedSecond, 0);
    [reread] = await db.select().from(discountCodes).where(eq(discountCodes.id, dc.id));
    assert.equal(reread.usesCount, 1, "ingen ny dekrementering ved gjentatt refund-kall");

    // Etter refund: kunden A kan bruke koden på nytt (count=0).
    const usedByA = await countActiveDiscountCodeUsesForCustomer(dc.id, {
      emailNorm: `a-${suffix}@test.local`,
    });
    assert.equal(usedByA, 0);
  });

  it("incrementDiscountCodeUsesAtomic + audit: skriver discount_code_uses-rad med ON CONFLICT-trygg unique", async () => {
    const dc = await seed({ code: `AUDIT-${suffix}`, maxUses: 3 });
    const orderId = `audit-order-${suffix}`;
    const updated = await incrementDiscountCodeUsesAtomic(dc.id, db, {
      orderId,
      customerEmailNorm: `audit-${suffix}@test.local`,
      amountOre: 12345,
      frontId: "front-X",
    });
    assert.ok(updated);
    const rows = await db.select().from(discountCodeUses)
      .where(eq(discountCodeUses.discountCodeId, dc.id));
    assert.equal(rows.length, 1);
    assert.equal(rows[0].orderId, orderId);
    assert.equal(rows[0].amountOre, 12345);
    assert.equal(rows[0].status, "active");
    assert.equal(rows[0].frontId, "front-X");
  });

  it("incrementDiscountCodeUsesAtomic: håndhever maxUsesPerCustomer atomisk under samtidige checkouts", async () => {
    // Reproduserer race: to parallelle checkouts for samme e-post mot
    // en kode med maxUsesPerCustomer=1. Pre-check + inkrement uten lås
    // ville sluppet begge gjennom; FOR UPDATE-låsen skal serialisere
    // og avvise den andre med DiscountPerCustomerLimitError.
    const dc = await seed({ code: `RACE-PC-${suffix}`, maxUsesPerCustomer: 1, maxUses: 100 });
    const { DiscountPerCustomerLimitError } = await import("../storage/system");
    const email = `race-${suffix}@test.local`;
    const results = await Promise.allSettled(
      Array.from({ length: 5 }, (_, i) =>
        incrementDiscountCodeUsesAtomic(dc.id, db, {
          orderId: `race-order-${suffix}-${i}`,
          customerEmailNorm: email,
          amountOre: 1000,
          enforceMaxUsesPerCustomer: true,
        }),
      ),
    );
    const successes = results.filter(
      (r) => r.status === "fulfilled" && r.value !== undefined,
    ).length;
    const perCustomerRejections = results.filter(
      (r) => r.status === "rejected" && r.reason instanceof DiscountPerCustomerLimitError,
    ).length;
    assert.equal(successes, 1, "kun én innløsning skal lykkes for samme kunde");
    assert.equal(perCustomerRejections, 4, "de øvrige skal avvises med BRUKT_MAKS_PER_KUNDE");

    const [reread] = await db.select().from(discountCodes).where(eq(discountCodes.id, dc.id));
    assert.equal(reread.usesCount, 1, "telleren skal ikke overstige maxUsesPerCustomer");

    const activeUses = await db
      .select()
      .from(discountCodeUses)
      .where(eq(discountCodeUses.discountCodeId, dc.id));
    assert.equal(activeUses.length, 1, "kun én audit-rad skal være skrevet");
    assert.equal(activeUses[0].status, "active");
  });

  it("refundDiscountCodeUsesForOrder: er trygg ved samtidige refund-kall (CTE)", async () => {
    // Konkurrente refund-kall mot samme ordre skal ikke dobbel-
    // dekrementere telleren. Den nye CTE-implementasjonen flipper
    // status i én UPDATE — den taperen ser tomt RETURNING og
    // dekrementerer 0.
    const dc = await seed({ code: `RACE-REF-${suffix}`, maxUses: 5 });
    const orderId = `race-refund-order-${suffix}`;
    await incrementDiscountCodeUsesAtomic(dc.id, db, {
      orderId,
      customerEmailNorm: `refund-race-${suffix}@test.local`,
      amountOre: 5000,
    });
    let [pre] = await db.select().from(discountCodes).where(eq(discountCodes.id, dc.id));
    assert.equal(pre.usesCount, 1);

    const results = await Promise.all(
      Array.from({ length: 5 }, () => refundDiscountCodeUsesForOrder(orderId, "refunded")),
    );
    const totalMoved = results.reduce((s, n) => s + n, 0);
    assert.equal(totalMoved, 1, "kun én refund-call skal flytte raden");

    const [post] = await db.select().from(discountCodes).where(eq(discountCodes.id, dc.id));
    assert.equal(post.usesCount, 0, "telleren skal være dekrementert nøyaktig én gang");
  });

  it("unique-indeks (code, frontId): samme kode kan brukes på to forskjellige fronter", async () => {
    const codeStr = `MULTIFRONT-${suffix}`;
    const a = await seed({ code: codeStr, frontId: "front-A" });
    const b = await seed({ code: codeStr, frontId: "front-B" });
    assert.notEqual(a.id, b.id);
    // Men IKKE to ganger på samme front:
    let dupErr: unknown = null;
    try {
      await db.insert(discountCodes).values({
        code: codeStr.toUpperCase(),
        discountType: "percentage",
        discountValue: 10,
        isActive: true,
        scope: "all",
        frontId: "front-A",
      });
    } catch (e) {
      dupErr = e;
    }
    assert.ok(dupErr, "duplikat (code, front-A) skal feile");
  });
});

// Task #1966 — IP-rate-limit på /api/discount-codes/apply.
describe("Task #1966 — IP-rate-limit på apply", { skip: SKIP }, () => {
  const app = makeApp();
  const suffix = `t1966-${Date.now()}`;
  const insertedIds: string[] = [];

  before(async () => {
    _resetIpRateLimitForTests();
    const [row] = await db
      .insert(discountCodes)
      .values({
        code: `RATE-${suffix}`.toUpperCase(),
        discountType: "percentage",
        discountValue: 10,
        isActive: true,
        scope: "all",
      })
      .returning();
    insertedIds.push(row.id);
  });

  after(async () => {
    if (insertedIds.length) {
      await db.delete(discountCodes).where(inArray(discountCodes.id, insertedIds));
    }
    _resetIpRateLimitForTests();
  });

  it("returnerer 429 RATE_LIMITED etter mer enn 10 forsøk innenfor 60s", async () => {
    _resetIpRateLimitForTests();
    let lastStatus = 0;
    let lastBody: any = null;
    for (let i = 0; i < 12; i++) {
      const r = await call(app, "/api/discount-codes/apply", {
        code: `RATE-${suffix}`,
        orderAmount: 1000,
      });
      lastStatus = r.status;
      lastBody = r.body;
    }
    assert.equal(lastStatus, 429);
    assert.equal(lastBody?.errorCode, "RATE_LIMITED");
  });
});

// Task #1966 — Batch-collision: createDiscountCodesBatch skal returnere
// allerede-eksisterende kode som `collisions[]`, ikke kaste/duplisere.
describe("Task #1966 — createDiscountCodesBatch kollisjon", { skip: SKIP }, () => {
  const suffix = `t1966b-${Date.now()}`;
  const cleanupCodes: string[] = [];

  after(async () => {
    if (cleanupCodes.length) {
      await db.delete(discountCodes).where(inArray(discountCodes.code, cleanupCodes));
    }
  });

  it("hopper over duplikat og inserterer resten", async () => {
    const { createDiscountCodesBatch } = await import("../storage/system");
    const dupCode = `DUP-${suffix}`.toUpperCase();
    cleanupCodes.push(dupCode, `NEW1-${suffix}`.toUpperCase(), `NEW2-${suffix}`.toUpperCase());

    // Seed: insert dupCode først.
    await db.insert(discountCodes).values({
      code: dupCode, discountType: "percentage", discountValue: 5, isActive: true, scope: "all",
    });

    const result = await createDiscountCodesBatch({
      template: { discountType: "percentage", discountValue: 10, isActive: true, scope: "all" } as never,
      codes: [dupCode, `NEW1-${suffix}`.toUpperCase(), `NEW2-${suffix}`.toUpperCase()],
      batchId: "test-batch-1966",
    });
    assert.equal(result.collisions.length, 1, "DUP-koden skal være i collisions");
    assert.equal(result.collisions[0], dupCode);
    assert.equal(result.created.length, 2, "to nye koder skal være opprettet");
  });
});
