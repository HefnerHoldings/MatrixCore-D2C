// Task #2617 — Auto-refund-grenen i `POST /api/v1/bookings` og
// `POST /api/v1/events/:id/tickets` skal:
//   - refundere kunden automatisk når billett-utstedelse feiler ETTER
//     vellykket Stripe-betaling og returnere 409 med `refunded: true`,
//   - IKKE refundere på verifikasjons-feil som
//     `payment_metadata_mismatch` / `payment_intent_already_consumed`
//     (kunden ble enten ikke belastet, intent hører til en annen
//     ressurs, eller billettene er allerede utstedt),
//   - returnere 409 med `refunded: false` + support-melding når selve
//     Stripe-refund-kallet feiler.
//
// Stripe-klienten injiseres som mock via `__setStripeClientForTests`
// slik at vi dekker alle grenene uten å treffe ekte Stripe.
// Krever DATABASE_URL — hopper ellers (samme mønster som
// `booking-events-cross-front.test.ts`).

import { describe, it, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import { inArray, eq } from "drizzle-orm";

import { db } from "../../db";
import { events, ticketTypes, tickets, services } from "@shared/schema";
import { registerStorefrontBookingEventsRoutes } from "../storefront-booking-events";
import { __setStripeClientForTests } from "../../services/booking/payments";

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

interface MockState {
  retrieveCalls: number;
  refundCalls: number;
  cancelCalls: number;
  intentStatus: string;
  intentMetadata: Record<string, string>;
  intentAmount: number;
  refundThrows: boolean;
}

function buildMockStripe(state: MockState) {
  return {
    paymentIntents: {
      create: async () => {
        throw new Error("not_used_in_test");
      },
      retrieve: async (id: string) => {
        state.retrieveCalls++;
        return {
          id,
          status: state.intentStatus,
          amount: state.intentAmount,
          currency: "nok",
          client_secret: null,
          payment_method: "pm_test",
          metadata: state.intentMetadata,
        } as any;
      },
      cancel: async (id: string) => {
        state.cancelCalls++;
        return {
          id,
          status: "canceled",
          amount: state.intentAmount,
          currency: "nok",
        } as any;
      },
    },
    refunds: {
      create: async (args: Record<string, unknown>) => {
        state.refundCalls++;
        if (state.refundThrows) {
          throw new Error("stripe_api_down");
        }
        return {
          id: `re_test_${state.refundCalls}`,
          status: "succeeded",
          amount: state.intentAmount,
        } as any;
      },
    },
  };
}

describe("booking + tickets — auto-refund-grenen (Task #2617)", { skip: SKIP }, () => {
  const app = makeApp();
  const tag = `t2617-${Date.now()}`;
  const tenantId = `tenant-${tag}`;
  const frontId = `front-${tag}`;

  const evtId = `evt-${tag}`;
  const ttId = `tt-${tag}`;

  let state: MockState;

  before(async () => {
    const inFuture = new Date(Date.now() + 7 * 86400_000);
    const inFutureEnd = new Date(inFuture.getTime() + 2 * 3600_000);
    await db.insert(events).values({
      id: evtId,
      tenantId,
      frontId,
      slug: `event-${tag}`,
      name: "Konsert",
      startsAt: inFuture,
      endsAt: inFutureEnd,
      status: "published",
    });
    // Bevisst utsolgt: maxQuantity=1, soldQuantity=1 → issueTicket
    // kaster `sold_out` (som IKKE er i REFUND_SKIP_PREFIXES) etter at
    // verifyPaymentIntent har akseptert intent-en.
    await db.insert(ticketTypes).values({
      id: ttId,
      eventId: evtId,
      name: "Standard",
      priceOre: 20000,
      maxQuantity: 1,
      soldQuantity: 1,
      isActive: true,
    });
  });

  after(async () => {
    await db.delete(tickets).where(eq(tickets.ticketTypeId, ttId));
    await db.delete(ticketTypes).where(inArray(ticketTypes.id, [ttId]));
    await db.delete(events).where(inArray(events.id, [evtId]));
    __setStripeClientForTests(undefined);
  });

  beforeEach(() => {
    state = {
      retrieveCalls: 0,
      refundCalls: 0,
      cancelCalls: 0,
      intentStatus: "succeeded",
      intentMetadata: { kind: "ticket_purchase", ticketTypeId: ttId, quantity: "1" },
      intentAmount: 20000,
      refundThrows: false,
    };
    __setStripeClientForTests(buildMockStripe(state) as any);
  });

  it("vellykket betaling + sold_out → 409 med refunded: true", async () => {
    const intentId = `pi_ok_${Date.now()}`;
    const r = await call(app, `/api/v1/events/${evtId}/tickets`, "POST", {
      ticketTypeId: ttId,
      frontId,
      holderName: "Test Person",
      holderEmail: "test@example.com",
      quantity: 1,
      stripePaymentIntentId: intentId,
    });
    assert.equal(r.status, 409, `forventet 409, fikk ${r.status}: ${JSON.stringify(r.body)}`);
    assert.equal(r.body.refunded, true, "kunden skal være refundert");
    assert.equal(r.body.error, "sold_out");
    assert.equal(r.body.refundReason, "refunded");
    assert.equal(r.body.refundedAmountOre, 20000);
    assert.ok(typeof r.body.refundId === "string" && r.body.refundId.length > 0);
    assert.ok(
      /refundert automatisk/i.test(String(r.body.message)),
      "kundemelding skal forklare auto-refund",
    );
    assert.equal(state.refundCalls, 1, "stripe.refunds.create skal være kalt én gang");
  });

  it("payment_metadata_mismatch → ingen refusjon (skip-list)", async () => {
    state.intentMetadata = { kind: "ticket_purchase", ticketTypeId: "et-annet-tt", quantity: "1" };
    const intentId = `pi_meta_${Date.now()}`;
    const r = await call(app, `/api/v1/events/${evtId}/tickets`, "POST", {
      ticketTypeId: ttId,
      frontId,
      holderName: "Test Person",
      holderEmail: "test@example.com",
      quantity: 1,
      stripePaymentIntentId: intentId,
    });
    assert.equal(r.status, 400, `forventet 400, fikk ${r.status}: ${JSON.stringify(r.body)}`);
    assert.ok(
      typeof r.body.error === "string" && r.body.error.startsWith("payment_metadata_mismatch"),
      `forventet payment_metadata_mismatch, fikk ${r.body.error}`,
    );
    assert.equal(state.refundCalls, 0, "ingen refund-kall ved metadata-mismatch");
    assert.equal(state.cancelCalls, 0, "ingen cancel-kall ved metadata-mismatch");
  });

  it("payment_intent_already_consumed → ingen refusjon (skip-list)", async () => {
    // Sett inn en eksisterende billett som "konsumerer" intent-en
    // (samme anti-replay-vakt som issueTicketsForIntent håndhever).
    const intentId = `pi_dup_${Date.now()}`;
    await db.insert(tickets).values({
      id: `tk-pre-${tag}-${Date.now()}`,
      eventId: evtId,
      ticketTypeId: ttId,
      holderName: "Existing",
      holderEmail: "existing@example.com",
      qrToken: `qr-${Date.now()}`,
      stripePaymentIntentId: intentId,
      status: "valid",
    });

    const r = await call(app, `/api/v1/events/${evtId}/tickets`, "POST", {
      ticketTypeId: ttId,
      frontId,
      holderName: "Test Person",
      holderEmail: "test@example.com",
      quantity: 1,
      stripePaymentIntentId: intentId,
    });
    assert.equal(r.status, 400, `forventet 400, fikk ${r.status}: ${JSON.stringify(r.body)}`);
    assert.equal(r.body.error, "payment_intent_already_consumed");
    assert.equal(state.refundCalls, 0, "ingen refund-kall når intent allerede er konsumert");
    assert.equal(state.cancelCalls, 0, "ingen cancel-kall når intent allerede er konsumert");
  });

  it("Stripe-feil under refund → 409 med refunded: false + support-melding", async () => {
    state.refundThrows = true;
    const intentId = `pi_fail_${Date.now()}`;
    const r = await call(app, `/api/v1/events/${evtId}/tickets`, "POST", {
      ticketTypeId: ttId,
      frontId,
      holderName: "Test Person",
      holderEmail: "test@example.com",
      quantity: 1,
      stripePaymentIntentId: intentId,
    });
    assert.equal(r.status, 409, `forventet 409, fikk ${r.status}: ${JSON.stringify(r.body)}`);
    assert.equal(r.body.refunded, false, "refund skal ha feilet");
    assert.equal(r.body.error, "sold_out");
    assert.equal(r.body.refundReason, "stripe_error");
    assert.ok(
      String(r.body.message).includes(intentId),
      "support-melding skal inkludere intent-id som referanse",
    );
    assert.ok(
      /Kontakt support/i.test(String(r.body.message)),
      "kundemelding skal be om å kontakte support",
    );
    assert.equal(state.refundCalls, 1, "stripe.refunds.create ble forsøkt");
  });
});

describe("bookings — auto-refund på uncaptured intent (Task #2617)", { skip: SKIP }, () => {
  const app = makeApp();
  const tag = `t2617b-${Date.now()}`;
  const tenantId = `tenant-${tag}`;
  const frontId = `front-${tag}`;
  const svcId = `svc-${tag}`;

  let state: MockState;

  before(async () => {
    // paymentMode "full" → createBooking krever Stripe-prepayment,
    // men pickResourcesForSlot kalles FØR verifyPaymentIntent og
    // returnerer null (ingen ressurser/skift definert) → throw
    // "slot_unavailable". `slot_unavailable` er IKKE i
    // REFUND_SKIP_PREFIXES, så auto-refund skal trigge.
    await db.insert(services).values({
      id: svcId,
      tenantId,
      frontId,
      slug: `klipp-${tag}`,
      name: "Klipp",
      durationMinutes: 30,
      bufferBeforeMinutes: 0,
      bufferAfterMinutes: 0,
      priceOre: 50000,
      depositOre: 0,
      paymentMode: "full",
      isActive: true,
    });
  });

  after(async () => {
    await db.delete(services).where(inArray(services.id, [svcId]));
    __setStripeClientForTests(undefined);
  });

  beforeEach(() => {
    state = {
      retrieveCalls: 0,
      refundCalls: 0,
      cancelCalls: 0,
      // requires_capture → refundPaymentIntentIfCharged skal kalle
      // paymentIntents.cancel i stedet for refunds.create, og likevel
      // rapportere `refunded: true` (kunden er ikke belastet).
      intentStatus: "requires_capture",
      intentMetadata: { kind: "booking_prepayment", serviceId: svcId },
      intentAmount: 50000,
      refundThrows: false,
    };
    __setStripeClientForTests(buildMockStripe(state) as any);
  });

  it("uncaptured intent (requires_capture) → cancel + 409 refunded:true", async () => {
    const intentId = `pi_cap_${Date.now()}`;
    const r = await call(app, "/api/v1/bookings", "POST", {
      serviceId: svcId,
      frontId,
      startsAt: new Date(Date.now() + 86400_000).toISOString(),
      contactName: "Test Person",
      contactEmail: "test@example.com",
      stripePaymentIntentId: intentId,
    });
    assert.equal(r.status, 409, `forventet 409, fikk ${r.status}: ${JSON.stringify(r.body)}`);
    assert.equal(r.body.refunded, true);
    assert.equal(r.body.error, "slot_unavailable");
    assert.equal(r.body.refundReason, "intent_cancelled");
    assert.equal(state.cancelCalls, 1, "stripe.paymentIntents.cancel skal være kalt én gang");
    assert.equal(state.refundCalls, 0, "ingen refunds.create på uncaptured intent");
  });
});
