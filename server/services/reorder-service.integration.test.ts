// Task #786 — Integrasjonstest for re-bestillings-tjenesten mot ekte
// Postgres. Dekker tre punkter som koderevisjonen krevde:
//
//   1. confirmReorder kaller faktisk eksisterende checkout-pipeline
//      (her stubbet via deps.createCheckout slik at vi unngår å boote
//      hele fraud/identity-stacken). Vi verifiserer at stub-en blir
//      kalt med riktig customerId-bundet payload, og at returnert
//      orderId blir markert med sourceKind='reorder' i orders-tabellen.
//
//   2. Throttle: createReorderInvitation respekterer 14-dagers
//      cooldown per (customerId, productId) — andre kall returnerer
//      `throttled` og lager IKKE en ny rad.
//
//   3. Race-vern: når to confirmReorder-kall starter samtidig på
//      samme nonce, vinner kun én. Den andre får `already_used_race`
//      og det opprettes ingen ekstra ordre.
//
// Suiten skipper rent hvis DATABASE_URL ikke er satt (samme mønster
// som server/routes/storefront-v1.real-db.integration.test.ts).

import { describe, it, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { eq, inArray } from "drizzle-orm";

import { db } from "../db";
import {
  customers,
  orders,
  orderItems,
  reorderInvitations,
  products,
} from "@shared/schema";
import {
  createInvitationForCandidate,
  confirmReorder,
  type ConfirmDeps,
} from "./reorder-service";
import type { PatternCandidate } from "./reorder-pattern-detector";

function candidate(customerId: string, productId: string, intervalDays = 30): PatternCandidate {
  const now = Date.now();
  return {
    customerId,
    productId,
    intervalDays,
    orderCount: 2,
    expectedNextAt: new Date(now),
    lastOrderAt: new Date(now - intervalDays * 86_400_000),
  };
}

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

const STAMP = Date.now().toString(36);
let counter = 0;
const nextPhone = () => `+4790${String(Date.now()).slice(-6)}${counter++}`;

describe("Task #786 — reorder-service integrasjon mot ekte Postgres", { skip: SKIP }, () => {
  const createdInvitationIds: string[] = [];
  const createdOrderIds: string[] = [];
  const createdCustomerIds: string[] = [];
  const createdProductIds: string[] = [];

  before(() => {
    if (!process.env.NODE_ENV) process.env.NODE_ENV = "test";
    if (!process.env.REORDER_NONCE_SECRET) process.env.REORDER_NONCE_SECRET = "test-secret-786";
  });

  afterEach(async () => {
    if (createdInvitationIds.length > 0) {
      try { await db.delete(reorderInvitations).where(inArray(reorderInvitations.id, createdInvitationIds)); } catch { /* ignore */ }
      createdInvitationIds.length = 0;
    }
    if (createdOrderIds.length > 0) {
      try { await db.delete(orderItems).where(inArray(orderItems.orderId, createdOrderIds)); } catch { /* ignore */ }
      try { await db.delete(orders).where(inArray(orders.id, createdOrderIds)); } catch { /* ignore */ }
      createdOrderIds.length = 0;
    }
    if (createdCustomerIds.length > 0) {
      try { await db.delete(customers).where(inArray(customers.id, createdCustomerIds)); } catch { /* ignore */ }
      createdCustomerIds.length = 0;
    }
    if (createdProductIds.length > 0) {
      try { await db.delete(products).where(inArray(products.id, createdProductIds)); } catch { /* ignore */ }
      createdProductIds.length = 0;
    }
  });

  // -------------------------------------------------------------------
  // Hjelpere
  // -------------------------------------------------------------------
  async function seedCustomerProductAndHistory() {
    const phone = nextPhone();
    const [cust] = await db
      .insert(customers)
      .values({ phone, email: `re-${STAMP}-${counter}@test.no`, firstName: "Re", lastName: "Test" })
      .returning({ id: customers.id });
    createdCustomerIds.push(cust.id);

    const slug = `re-prod-${STAMP}-${counter++}`;
    const [prod] = await db
      .insert(products)
      .values({ name: "Re-test Produkt", slug })
      .returning({ id: products.id });
    createdProductIds.push(prod.id);

    // Seed minimum 2 historiske ordre slik at pattern-detektoren ville
    // godkjent kunden — selv om vi her kaller createReorderInvitation
    // direkte (uten detektor), trenger lookup-en lastUnitPrice fra
    // historikken.
    const orderIds: string[] = [];
    for (let i = 0; i < 2; i++) {
      const [o] = await db
        .insert(orders)
        .values({
          firstName: "Re",
          lastName: "Test",
          email: `re-${STAMP}-${counter}@test.no`,
          phone,
          address: "Testgata 1",
          zipCode: "0150",
          city: "Oslo",
          orderValue: 39900,
          currency: "NOK",
          status: "completed",
          customerId: cust.id,
          paymentMethod: "vipps",
        })
        .returning({ id: orders.id });
      createdOrderIds.push(o.id);
      orderIds.push(o.id);
      await db.insert(orderItems).values({
        orderId: o.id,
        productId: prod.id,
        productName: "Re-test Produkt",
        productSlug: slug,
        quantity: 1,
        unitPrice: 39900,
      });
    }
    return { customerId: cust.id, productId: prod.id, phone };
  }

  // -------------------------------------------------------------------
  // 1) Pipeline-kobling: confirmReorder kaller createCheckout og
  //    markerer ordren som reorder.
  // -------------------------------------------------------------------
  it("confirmReorder ruter via createCheckout og markerer ordren som reorder", async () => {
    const { customerId, productId } = await seedCustomerProductAndHistory();

    const created = await createInvitationForCandidate(candidate(customerId, productId));
    assert.ok(created, "Forventet en invitasjon");
    if (!created) return;
    createdInvitationIds.push(created.invitation.id);

    // Lag en sandbox-ordre som stub-pipelinen "returnerer" — vi bruker
    // en ekte rad slik at confirmReorder sin oppdatering av sourceKind
    // faktisk treffer noe.
    const [stubOrder] = await db
      .insert(orders)
      .values({
        firstName: "Stub", lastName: "Pipe", email: "x@y.no", phone: nextPhone(),
        address: "Stubgata 1", zipCode: "0150", city: "Oslo",
        orderValue: 39900, currency: "NOK", status: "pending", customerId,
        paymentMethod: "vipps",
      })
      .returning({ id: orders.id });
    createdOrderIds.push(stubOrder.id);

    let capturedInput: any = null;
    const deps: ConfirmDeps = {
      createCheckout: async (input) => {
        capturedInput = input;
        return { ok: true, orderId: stubOrder.id };
      },
    };

    const confirmed = await confirmReorder(created.rawNonce, {}, {}, deps);
    assert.ok(confirmed.ok, `Forventet ok, fikk: ${JSON.stringify(confirmed)}`);
    if (!confirmed.ok) return;

    assert.equal(capturedInput.productId, productId, "createCheckout fikk produkt-id");
    assert.equal(capturedInput.marketCode, "NO");
    assert.equal(capturedInput.paymentMethod, "vipps");
    assert.equal(capturedInput.items.length, 1);
    assert.equal(capturedInput.items[0].quantity, 1);
    assert.ok(capturedInput.submitTimeMs >= 3000, "submitTimeMs > MIN_SUBMIT_MS");

    // Ordren skal nå være merket som reorder i DB.
    const [row] = await db
      .select({
        sourceKind: orders.sourceKind,
        wooOrderId: orders.wooOrderId,
        reorderInvitationId: orders.reorderInvitationId,
      })
      .from(orders)
      .where(eq(orders.id, stubOrder.id));
    assert.equal(row?.sourceKind, "reorder");
    assert.match(row?.wooOrderId ?? "", /^RE-/);
    // Task #1106 — direkte FK skal være satt i samme tx som sourceKind.
    assert.equal(row?.reorderInvitationId, created.invitation.id);
  });

  // -------------------------------------------------------------------
  // 2) Throttle: cooldown forhindrer dupliserte invitasjoner.
  // -------------------------------------------------------------------
  it("createReorderInvitation throttler andre kall innenfor cooldown", async () => {
    const { customerId, productId } = await seedCustomerProductAndHistory();

    const first = await createInvitationForCandidate(candidate(customerId, productId));
    assert.ok(first, "Første kall skal lykkes");
    if (first) createdInvitationIds.push(first.invitation.id);

    const second = await createInvitationForCandidate(candidate(customerId, productId));
    assert.equal(second, null, "Andre kall skal throttles");

    // Bekreft at kun én aktiv invitasjon eksisterer for paret.
    const rows = await db
      .select({ id: reorderInvitations.id })
      .from(reorderInvitations)
      .where(eq(reorderInvitations.customerId, customerId));
    assert.equal(rows.length, 1, "Bare én rad skal være lagret");
  });

  // -------------------------------------------------------------------
  // 3) Race-vern: parallelle confirms gir kun én ordre.
  // -------------------------------------------------------------------
  it("confirmReorder håndterer race — kun én vinner ved parallelle kall", async () => {
    const { customerId, productId } = await seedCustomerProductAndHistory();
    const created = await createInvitationForCandidate(candidate(customerId, productId));
    assert.ok(created, "Forventet en invitasjon");
    if (!created) return;
    createdInvitationIds.push(created.invitation.id);

    const [stubOrder] = await db
      .insert(orders)
      .values({
        firstName: "Race", lastName: "Test", email: "r@y.no", phone: nextPhone(),
        address: "Racegata 1", zipCode: "0150", city: "Oslo",
        orderValue: 39900, currency: "NOK", status: "pending", customerId,
        paymentMethod: "vipps",
      })
      .returning({ id: orders.id });
    createdOrderIds.push(stubOrder.id);

    let calls = 0;
    const deps: ConfirmDeps = {
      createCheckout: async () => {
        calls++;
        return { ok: true, orderId: stubOrder.id };
      },
    };

    const [a, b] = await Promise.all([
      confirmReorder(created.rawNonce, {}, {}, deps),
      confirmReorder(created.rawNonce, {}, {}, deps),
    ]);
    const okCount = [a, b].filter((r) => r.ok).length;
    assert.equal(okCount, 1, `Nøyaktig ett kall skal lykkes — fikk ${JSON.stringify({ a, b })}`);
    assert.equal(calls, 1, "createCheckout skal kalles nøyaktig én gang");
    const loser = [a, b].find((r) => !r.ok);
    assert.ok(loser, "Forventet at ett kall feilet");
    if (loser && !loser.ok) {
      // Når DB-en hopper, kan tap-prosessen få enten `already_used_race`
      // (vår update-where-isNull-grenseport) eller `already_used`
      // (lookup-en så raden som allerede konsumert før update-en kjørte).
      assert.ok(
        loser.error === "already_used_race" || loser.error === "already_used",
        `Uventet feil-kode: ${loser.error}`,
      );
    }
  });
});
