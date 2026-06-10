// Task #1989 — Integrasjonstest for warehouse-router mot ekte database.
//
// Komplementerer `warehouse-router.test.ts` (ren unit-test av `decideRouting`)
// ved å verifisere DB-fasaden ende-til-ende mot test-DB-en:
//
//   1. `pickWarehouseForOrder` med flere aktive lager + stock-rader filtrerer
//      bort lager uten lager (stock-filter), og inaktive lager.
//   2. `getShipFromAddressForWarehouse` returnerer warehouse-overrides når
//      warehouseId peker på et lager med ship_from_*-felter, og faller tilbake
//      til SHIPPING_FROM_*-env når warehouseId=null.
//   3. Persistens-stien fra `POST /api/admin/orders/:id/shipping-label` —
//      same kode-løype som handler-en kjører — setter faktisk
//      `orders.warehouse_id` på ordren etter routing.
//
// Suiten skipper rent hvis DATABASE_URL ikke er satt (samme mønster som
// `reorder-orders-fk.integration.test.ts` osv.). `scripts/run-tests.sh`
// guard-er at testene kjøres mot en test-DB, så det er trygt å skrive
// ekte rader inn og rydde opp i afterEach.

import { describe, it, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import { eq, inArray } from "drizzle-orm";

import { db } from "../db";
import { orders, orderItems } from "@shared/schema";
import { warehouses, stockPerWarehouse } from "@shared/schema/inventory-ext";
import { shipments } from "@shared/schema/billing";
import {
  pickWarehouseForOrder,
  getShipFromAddressForWarehouse,
} from "./warehouse-router";
import { ensureInventoryExtTables } from "./inventory-ext-ensure";
import { registerOrderRoutes } from "../routes/orders";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

const STAMP = `t1989_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
let counter = 0;
const nextCode = (suffix: string) => `${STAMP}-${suffix}-${counter++}`.toUpperCase();
const nextSku = (suffix: string) => `${STAMP}-${suffix}-${counter++}`;

function makeApp(): express.Express {
  const app = express();
  app.use(express.json());
  app.use((req: Request, _res: Response, next: NextFunction) => {
    (req as Request & { session?: Record<string, unknown> }).session = {
      isAdmin: true,
      userId: "test-admin-1989",
      role: "superadmin",
      frontId: null,
    };
    next();
  });
  registerOrderRoutes(app);
  return app;
}

interface JsonResponse { status: number; body: unknown }

async function postJson(app: express.Express, path: string, body: unknown): Promise<JsonResponse> {
  return new Promise((resolve, reject) => {
    const server = app.listen(0, () => {
      const port = (server.address() as { port: number }).port;
      const data = JSON.stringify(body ?? {});
      const req = http.request({
        host: "127.0.0.1", port, path, method: "POST",
        headers: { "Content-Type": "application/json", "Content-Length": String(Buffer.byteLength(data)) },
      }, (res) => {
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
      });
      req.on("error", (err) => { server.close(); reject(err); });
      req.write(data);
      req.end();
    });
  });
}

describe("Task #1989 — warehouse-router DB-integrasjon", { skip: SKIP }, () => {
  const createdWarehouseIds: string[] = [];
  const createdOrderIds: string[] = [];

  before(async () => {
    // Idempotent — sikrer at warehouses/stock_per_warehouse + nye kolonner
    // (ship_from_*, serves_countries, priority) finnes på test-DB-en.
    await ensureInventoryExtTables();
  });

  afterEach(async () => {
    if (createdOrderIds.length > 0) {
      try { await db.delete(shipments).where(inArray(shipments.orderId, createdOrderIds)); } catch { /* ignore */ }
      try { await db.delete(orderItems).where(inArray(orderItems.orderId, createdOrderIds)); } catch { /* ignore */ }
      try { await db.delete(orders).where(inArray(orders.id, createdOrderIds)); } catch { /* ignore */ }
      createdOrderIds.length = 0;
    }
    if (createdWarehouseIds.length > 0) {
      try {
        await db.delete(stockPerWarehouse).where(inArray(stockPerWarehouse.warehouseId, createdWarehouseIds));
      } catch { /* ignore */ }
      try { await db.delete(warehouses).where(inArray(warehouses.id, createdWarehouseIds)); } catch { /* ignore */ }
      createdWarehouseIds.length = 0;
    }
  });

  async function insertWarehouse(over: Partial<typeof warehouses.$inferInsert>) {
    const [row] = await db.insert(warehouses).values({
      code: over.code ?? nextCode("WH"),
      name: over.name ?? "Test Warehouse",
      type: over.type ?? "internal",
      country: over.country ?? "NO",
      isDefault: over.isDefault ?? false,
      isActive: over.isActive ?? true,
      priority: over.priority ?? 100,
      ...over,
    }).returning();
    createdWarehouseIds.push(row.id);
    return row;
  }

  async function insertStock(warehouseId: string, sku: string, quantity: number, reserved = 0) {
    await db.insert(stockPerWarehouse).values({ warehouseId, sku, quantity, reserved });
  }

  async function insertOrder(over: Partial<typeof orders.$inferInsert> = {}) {
    const [row] = await db.insert(orders).values({
      firstName: "Test",
      lastName: "Router",
      email: `${STAMP}-${counter++}@test.local`,
      phone: `+4791${String(Date.now()).slice(-6)}${counter++}`,
      address: "Testgate 1",
      zipCode: "0150",
      city: "Oslo",
      countryCode: "NO",
      orderValue: 10_000,
      currency: "NOK",
      status: "pending",
      paymentMethod: "vipps",
      ...over,
    }).returning();
    createdOrderIds.push(row.id);
    return row;
  }

  it("pickWarehouseForOrder velger lager med stock og hopper over tomt lager", async () => {
    const sku = nextSku("STOCK");
    // Lavest priority (=høyest prioritert), men har 0 stock for SKU-en.
    const lowPriEmpty = await insertWarehouse({
      code: nextCode("LOW"),
      name: "Lav-pri tomt",
      priority: 10,
      servesCountries: ["NO"],
    });
    // Høyere priority, men har stock — skal vinne fordi primary-regelen
    // krever både land + stock.
    const highPriStocked = await insertWarehouse({
      code: nextCode("HIGH"),
      name: "Høy-pri med stock",
      priority: 50,
      servesCountries: ["NO"],
    });
    await insertStock(lowPriEmpty.id, sku, 0);
    await insertStock(highPriStocked.id, sku, 25);

    const decision = await pickWarehouseForOrder({
      id: "order-stock-filter",
      countryCode: "NO",
      postalCode: "0150",
      items: [{ sku, quantity: 3 }],
    });

    assert.equal(decision.warehouseId, highPriStocked.id, "skal velge lager med faktisk stock");
    assert.equal(decision.reason, "country_priority_stock");
  });

  it("inaktive lager filtreres alltid bort, selv med bedre priority og stock", async () => {
    const sku = nextSku("ACTIVE");
    const inactive = await insertWarehouse({
      code: nextCode("INACT"),
      name: "Inaktivt lager",
      priority: 1,
      isActive: false,
      servesCountries: ["NO"],
    });
    const active = await insertWarehouse({
      code: nextCode("ACT"),
      name: "Aktivt lager",
      priority: 100,
      servesCountries: ["NO"],
    });
    await insertStock(inactive.id, sku, 100);
    await insertStock(active.id, sku, 5);

    const decision = await pickWarehouseForOrder({
      id: "order-active-filter",
      countryCode: "NO",
      items: [{ sku, quantity: 1 }],
    });

    assert.equal(decision.warehouseId, active.id, "inaktivt lager skal aldri velges");
    assert.notEqual(decision.warehouseId, inactive.id);
  });

  it("getShipFromAddressForWarehouse bruker ship_from_*-overrides per lager", async () => {
    const wh = await insertWarehouse({
      code: nextCode("SHIP"),
      name: "Override-lager",
      shipFromName: "Ditt Produkt Bergen AS",
      shipFromStreet: "Bryggen 7",
      shipFromZip: "5003",
      shipFromCity: "Bergen",
      shipFromCountry: "no", // case skal normaliseres
      shipFromEmail: "bergen@example.test",
      shipFromPhone: "+4755555555",
    });

    const addr = await getShipFromAddressForWarehouse(wh.id);
    assert.equal(addr.name, "Ditt Produkt Bergen AS");
    assert.equal(addr.street, "Bryggen 7");
    assert.equal(addr.zip, "5003");
    assert.equal(addr.city, "Bergen");
    assert.equal(addr.country, "NO");
    assert.equal(addr.email, "bergen@example.test");
    assert.equal(addr.phone, "+4755555555");
  });

  it("getShipFromAddressForWarehouse faller tilbake til SHIPPING_FROM_*-env når warehouseId=null", async () => {
    const original = {
      name: process.env.SHIPPING_FROM_NAME,
      street: process.env.SHIPPING_FROM_STREET,
      zip: process.env.SHIPPING_FROM_ZIP,
      city: process.env.SHIPPING_FROM_CITY,
      country: process.env.SHIPPING_FROM_COUNTRY,
      email: process.env.SHIPPING_FROM_EMAIL,
      phone: process.env.SHIPPING_FROM_PHONE,
    };
    try {
      process.env.SHIPPING_FROM_NAME = "Env Sender AS";
      process.env.SHIPPING_FROM_STREET = "Env-veien 9";
      process.env.SHIPPING_FROM_ZIP = "0250";
      process.env.SHIPPING_FROM_CITY = "EnvOslo";
      process.env.SHIPPING_FROM_COUNTRY = "no";
      process.env.SHIPPING_FROM_EMAIL = "env@example.test";
      process.env.SHIPPING_FROM_PHONE = "+4799990000";

      const addr = await getShipFromAddressForWarehouse(null);
      assert.equal(addr.name, "Env Sender AS");
      assert.equal(addr.street, "Env-veien 9");
      assert.equal(addr.zip, "0250");
      assert.equal(addr.city, "EnvOslo");
      assert.equal(addr.country, "NO");
      assert.equal(addr.email, "env@example.test");
      assert.equal(addr.phone, "+4799990000");
    } finally {
      // Restaurer env slik at andre tester ikke arver verdiene.
      for (const [k, v] of Object.entries(original)) {
        const key = `SHIPPING_FROM_${k.toUpperCase()}`;
        if (v === undefined) delete process.env[key];
        else process.env[key] = v;
      }
    }
  });

  it("POST /api/admin/orders/:id/shipping-label persisterer orders.warehouse_id", async () => {
    // Ende-til-ende: monterer registerOrderRoutes på en minimal Express
    // (admin-session-stub via middleware) og POSTer til selve endepunktet.
    // Shipping-adapteren faller tilbake til stub-modus uten env-config,
    // så label-opprettelsen er deterministisk og krever ingen ekte 3PL.
    const sku = nextSku("PERSIST");
    const wh = await insertWarehouse({
      code: nextCode("PERSIST"),
      name: "Persist-lager",
      priority: 20,
      servesCountries: ["NO"],
      isDefault: true,
    });
    await insertStock(wh.id, sku, 50);

    const order = await insertOrder({ countryCode: "NO", zipCode: "0150" });
    await db.insert(orderItems).values({
      orderId: order.id,
      productName: "Test produkt",
      sku,
      quantity: 2,
      unitPrice: 19900,
    });

    // Pre-condition: ordren har ikke fått warehouse-id enda.
    const [pre] = await db.select({ wh: orders.warehouseId }).from(orders).where(eq(orders.id, order.id));
    assert.equal(pre?.wh, null);

    const app = makeApp();
    const res = await postJson(app, `/api/admin/orders/${order.id}/shipping-label`, {});
    assert.equal(res.status, 200, `forventet 200, fikk ${res.status} (body=${JSON.stringify(res.body)})`);
    const body = res.body as { created?: boolean; isStub?: boolean; shipment?: { warehouseId?: string | null } };
    assert.equal(body.created, true, "shipment skal være opprettet");

    // Post-condition: orders.warehouse_id er nå persistert i DB-en etter
    // at HTTP-handleren returnerte 200. Dette er den faktiske oppførselen
    // brukerne avhenger av — ikke en re-implementasjon av routing-logikken.
    const [post] = await db.select({ wh: orders.warehouseId }).from(orders).where(eq(orders.id, order.id));
    assert.equal(post?.wh, wh.id, "warehouse_id skal være persistert etter shipping-label-endepunktet");

    // Og shipments-raden skal også ha samme warehouse-referanse.
    assert.equal(body.shipment?.warehouseId, wh.id, "shipments.warehouse_id skal samsvare med routing-valget");
  });

  it("POST /api/admin/orders/:id/shipping-label idempotens-grenen overskriver ikke persistert warehouse_id", async () => {
    // Task #2008 — Hvis ordren allerede har en shipments-rad med
    // tracking_number, skal handler-en returnere eksisterende shipment
    // og IKKE kjøre routing-blokken på nytt. Verifiserer at en allerede
    // persistert `orders.warehouse_id` blir bevart, selv når et annet
    // (default) lager finnes som ville vært naturlig routing-kandidat.
    const sku = nextSku("IDEM");
    const persistedWh = await insertWarehouse({
      code: nextCode("IDEM-PERSIST"),
      name: "Allerede valgt lager",
      priority: 80,
      servesCountries: ["NO"],
    });
    const otherWh = await insertWarehouse({
      code: nextCode("IDEM-OTHER"),
      name: "Annet lager",
      priority: 10,
      servesCountries: ["NO"],
      isDefault: true,
    });
    await insertStock(persistedWh.id, sku, 5);
    await insertStock(otherWh.id, sku, 100);

    // Pre-eksisterende ordre med warehouse_id allerede satt (f.eks. fra
    // tidligere routing eller manuell PATCH) + en shipments-rad med
    // tracking_number som trigger idempotens-grenen.
    const order = await insertOrder({
      countryCode: "NO",
      zipCode: "0150",
      warehouseId: persistedWh.id,
    });
    await db.insert(orderItems).values({
      orderId: order.id,
      productName: "Test produkt",
      sku,
      quantity: 1,
      unitPrice: 19900,
    });
    const [existingShipment] = await db.insert(shipments).values({
      orderId: order.id,
      warehouseId: persistedWh.id,
      carrier: "postnord",
      trackingNumber: "EXISTING-TRACK-2008",
      trackingUrl: "https://tracking.example/EXISTING-TRACK-2008",
      labelUrl: "https://labels.example/old.pdf",
      labelId: "old-label-id",
      status: "shipped",
      shippedAt: new Date(),
    }).returning();

    const app = makeApp();
    const res = await postJson(app, `/api/admin/orders/${order.id}/shipping-label`, {});
    assert.equal(res.status, 200, `forventet 200, fikk ${res.status} (body=${JSON.stringify(res.body)})`);
    const body = res.body as { created?: boolean; shipment?: { id?: string; warehouseId?: string | null } };
    assert.equal(body.created, false, "idempotens-grenen skal returnere created=false");
    assert.equal(body.shipment?.id, existingShipment.id, "skal returnere eksisterende shipment-rad");

    // Post-condition: warehouse_id på ordren er IKKE endret av idempotens-
    // grenen — selv om `otherWh` har lavere priority + bedre stock og
    // ville vært en kandidat hvis routing hadde kjørt.
    const [post] = await db.select({ wh: orders.warehouseId }).from(orders).where(eq(orders.id, order.id));
    assert.equal(post?.wh, persistedWh.id, "warehouse_id skal være uendret etter idempotens-tilfelle");

    // Og det skal fortsatt bare finnes ÉN shipments-rad for ordren.
    const allShipments = await db.select({ id: shipments.id }).from(shipments).where(eq(shipments.orderId, order.id));
    assert.equal(allShipments.length, 1, "ingen ny shipments-rad skal være opprettet");
  });
});
