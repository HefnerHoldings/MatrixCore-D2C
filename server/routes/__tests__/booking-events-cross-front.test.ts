// Task #2490 — Booking & events MVP-1: cross-front isolasjon.
//
// Verifiserer at storefront-API-et for services + events er fail-closed
// pr front:
//   1. /api/v1/services?frontId=A returnerer KUN services med
//      services.frontId = A.
//   2. /api/v1/services/:id/availability?frontId=A returnerer 404 hvis
//      tjenesten tilhører front B.
//   3. /api/v1/events?frontId=A returnerer KUN events med
//      events.frontId = A.
//   4. /api/v1/events/:id?frontId=A returnerer 404 hvis eventet tilhører
//      front B.
//
// Krever DATABASE_URL — hopper ellers (samme mønster som
// cross-front-publishing.test.ts).

import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import { inArray } from "drizzle-orm";

import { db } from "../../db";
import { services, events, ticketTypes } from "@shared/schema";
import { registerStorefrontBookingEventsRoutes } from "../storefront-booking-events";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

function makeApp(): express.Express {
  const app = express();
  app.use(express.json());
  registerStorefrontBookingEventsRoutes(app);
  return app;
}

function call(
  app: express.Express,
  path: string,
  method: "GET" | "POST" = "GET",
  body?: unknown,
): Promise<{ status: number; body: any }> {
  return new Promise((resolve) => {
    const server = app.listen(0, () => {
      const port = (server.address() as { port: number }).port;
      const data = body !== undefined ? JSON.stringify(body) : "";
      const req = http.request(
        {
          host: "127.0.0.1",
          port,
          path,
          method,
          headers: data
            ? { "Content-Type": "application/json", "Content-Length": String(Buffer.byteLength(data)) }
            : undefined,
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
      if (data) req.write(data);
      req.end();
    });
  });
}

describe("booking + events — cross-front isolasjon (Task #2490)", { skip: SKIP }, () => {
  const app = makeApp();
  const tag = `t2490-${Date.now()}`;
  const tenantId = `tenant-${tag}`;
  const frontA = `front-a-${tag}`;
  const frontB = `front-b-${tag}`;

  const svcAId = `svc-a-${tag}`;
  const svcBId = `svc-b-${tag}`;
  const evtAId = `evt-a-${tag}`;
  const evtBId = `evt-b-${tag}`;
  const ttAId = `tt-a-${tag}`;
  const ttBId = `tt-b-${tag}`;

  before(async () => {
    await db.insert(services).values([
      {
        id: svcAId,
        tenantId,
        frontId: frontA,
        slug: `klipp-${tag}`,
        name: "Klipp A",
        durationMinutes: 30,
        bufferBeforeMinutes: 0,
        bufferAfterMinutes: 0,
        priceOre: 50000,
        depositOre: 0,
        paymentMode: "on_site",
        isActive: true,
      },
      {
        id: svcBId,
        tenantId,
        frontId: frontB,
        slug: `massasje-${tag}`,
        name: "Massasje B",
        durationMinutes: 60,
        bufferBeforeMinutes: 0,
        bufferAfterMinutes: 0,
        priceOre: 90000,
        depositOre: 0,
        paymentMode: "on_site",
        isActive: true,
      },
    ]);

    const inFuture = new Date(Date.now() + 7 * 86400_000);
    const inFutureEnd = new Date(inFuture.getTime() + 2 * 3600_000);
    await db.insert(events).values([
      {
        id: evtAId,
        tenantId,
        frontId: frontA,
        slug: `event-a-${tag}`,
        name: "Konsert A",
        startsAt: inFuture,
        endsAt: inFutureEnd,
        status: "published",
      },
      {
        id: evtBId,
        tenantId,
        frontId: frontB,
        slug: `event-b-${tag}`,
        name: "Konsert B",
        startsAt: inFuture,
        endsAt: inFutureEnd,
        status: "published",
      },
    ]);

    await db.insert(ticketTypes).values([
      { id: ttAId, eventId: evtAId, name: "Standard A", priceOre: 20000, maxQuantity: 100, soldQuantity: 0, isActive: true },
      { id: ttBId, eventId: evtBId, name: "Standard B", priceOre: 25000, maxQuantity: 100, soldQuantity: 0, isActive: true },
    ]);
  });

  after(async () => {
    await db.delete(ticketTypes).where(inArray(ticketTypes.id, [ttAId, ttBId]));
    await db.delete(events).where(inArray(events.id, [evtAId, evtBId]));
    await db.delete(services).where(inArray(services.id, [svcAId, svcBId]));
  });

  it("services-listen returnerer kun front A sine services", async () => {
    const r = await call(app, `/api/v1/services?frontId=${frontA}`);
    assert.equal(r.status, 200);
    const ids: string[] = (r.body.services || []).map((s: { id: string }) => s.id);
    assert.ok(ids.includes(svcAId), "front A's tjeneste mangler");
    assert.ok(!ids.includes(svcBId), "front B's tjeneste lekket inn i front A's liste");
  });

  it("availability for front-B-tjeneste på front A → 404", async () => {
    const today = new Date().toISOString().slice(0, 10);
    const r = await call(
      app,
      `/api/v1/services/${svcBId}/availability?from=${today}&frontId=${frontA}`,
    );
    assert.equal(r.status, 404);
  });

  it("events-listen returnerer kun front A sine events", async () => {
    const r = await call(app, `/api/v1/events?frontId=${frontA}`);
    assert.equal(r.status, 200);
    const ids: string[] = (r.body.events || []).map((e: { id: string }) => e.id);
    assert.ok(ids.includes(evtAId), "front A's event mangler");
    assert.ok(!ids.includes(evtBId), "front B's event lekket inn i front A's liste");
  });

  it("event-detalj for front-B-event på front A → 404", async () => {
    const r = await call(app, `/api/v1/events/${evtBId}?frontId=${frontA}`);
    assert.equal(r.status, 404);
  });

  it("services-listen krever frontId", async () => {
    const r = await call(app, `/api/v1/services`);
    assert.equal(r.status, 400);
  });

  it("events-listen krever frontId", async () => {
    const r = await call(app, `/api/v1/events`);
    assert.equal(r.status, 400);
  });

  it("availability krever frontId (fail-closed)", async () => {
    const today = new Date().toISOString().slice(0, 10);
    const r = await call(app, `/api/v1/services/${svcAId}/availability?from=${today}`);
    assert.equal(r.status, 400);
  });

  it("event-detalj krever frontId (fail-closed)", async () => {
    const r = await call(app, `/api/v1/events/${evtAId}`);
    assert.equal(r.status, 400);
  });

  // ---- Write-endpoints: cross-front-denial -----------------------------
  it("POST /bookings/payment-intent — fremmed front nektes 404", async () => {
    const r = await call(app, "/api/v1/bookings/payment-intent", "POST", {
      serviceId: svcAId, frontId: frontB,
    });
    assert.equal(r.status, 404);
  });

  it("POST /bookings — fremmed front nektes 404", async () => {
    const r = await call(app, "/api/v1/bookings", "POST", {
      serviceId: svcAId,
      frontId: frontB,
      startsAt: new Date(Date.now() + 86400_000).toISOString(),
      contactName: "Test",
      contactEmail: "test@example.com",
    });
    assert.equal(r.status, 404);
  });

  it("POST /events/:id/tickets/payment-intent — fremmed front nektes 404", async () => {
    const r = await call(app, `/api/v1/events/${evtAId}/tickets/payment-intent`, "POST", {
      ticketTypeId: ttAId, frontId: frontB, quantity: 1,
    });
    assert.equal(r.status, 404);
  });

  it("POST /events/:id/tickets — fremmed front nektes 404", async () => {
    const r = await call(app, `/api/v1/events/${evtAId}/tickets`, "POST", {
      ticketTypeId: ttAId,
      frontId: frontB,
      holderName: "Test",
      holderEmail: "test@example.com",
      quantity: 1,
    });
    assert.equal(r.status, 404);
  });
});
