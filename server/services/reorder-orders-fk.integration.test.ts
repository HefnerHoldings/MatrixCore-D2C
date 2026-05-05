// Task #1109 — Verifiser at FK-koblingen
// `orders.reorder_invitation_id → reorder_invitations(id)` er deklarert i
// Drizzle-skjemaet (ikke bare i SQL-migrasjonen) og at PostgreSQL faktisk
// håndhever den.
//
// Bakgrunn: Tidligere var kolonnen plain `varchar` i schema-en (uten
// `.references()`), og `drizzle-kit push` droppet derfor FK-constraint
// hver gang dev-DB-en ble synket. Etter at FK-en er flyttet inn i Drizzle-
// skjemaet skal:
//   1. Constraint-en eksistere på en frisk database etter `db:push`.
//   2. INSERT med en ugyldig `reorderInvitationId` bli avvist av DB-en.
//   3. ON DELETE SET NULL fortsatt fungere — sletting av invitasjonen
//      nullstiller koblingen i orders-tabellen i stedet for å kaskade.
//
// Suiten skipper rent hvis DATABASE_URL ikke er satt (samme mønster som
// `reorder-service.integration.test.ts`).

import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import { eq, inArray, sql } from "drizzle-orm";

import { db } from "../db";
import {
  customers,
  orders,
  reorderInvitations,
} from "@shared/schema";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

const STAMP = Date.now().toString(36);
let counter = 0;
const nextPhone = () => `+4791${String(Date.now()).slice(-6)}${counter++}`;

describe("Task #1109 — orders.reorder_invitation_id FK", { skip: SKIP }, () => {
  const createdInvitationIds: string[] = [];
  const createdOrderIds: string[] = [];
  const createdCustomerIds: string[] = [];

  afterEach(async () => {
    if (createdOrderIds.length > 0) {
      try { await db.delete(orders).where(inArray(orders.id, createdOrderIds)); } catch { /* ignore */ }
      createdOrderIds.length = 0;
    }
    if (createdInvitationIds.length > 0) {
      try { await db.delete(reorderInvitations).where(inArray(reorderInvitations.id, createdInvitationIds)); } catch { /* ignore */ }
      createdInvitationIds.length = 0;
    }
    if (createdCustomerIds.length > 0) {
      try { await db.delete(customers).where(inArray(customers.id, createdCustomerIds)); } catch { /* ignore */ }
      createdCustomerIds.length = 0;
    }
  });

  it("FK-constraint finnes på orders.reorder_invitation_id", async () => {
    const result = await db.execute<{ count: number }>(sql`
      SELECT COUNT(*)::int AS count
        FROM pg_constraint c
        JOIN pg_attribute a
          ON a.attrelid = c.conrelid
         AND a.attnum   = ANY (c.conkey)
       WHERE c.conrelid = 'orders'::regclass
         AND c.contype  = 'f'
         AND a.attname  = 'reorder_invitation_id'
    `);
    // node-postgres returnerer { rows: [...] }; neon-serverless returnerer
    // arrayet direkte. Vi normaliserer uten å falle tilbake på `any`.
    const rows: Array<{ count: number }> = Array.isArray(result)
      ? (result as unknown as Array<{ count: number }>)
      : (result as { rows: Array<{ count: number }> }).rows;
    const count = Number(rows[0]?.count ?? 0);
    assert.ok(count >= 1, `Forventet minst én FK på orders.reorder_invitation_id, fant ${count}`);
  });

  it("INSERT med ugyldig reorderInvitationId blir avvist av DB", async () => {
    const phone = nextPhone();
    const [cust] = await db
      .insert(customers)
      .values({ phone, email: `fk-${STAMP}-${counter}@test.no`, firstName: "Fk", lastName: "Test" })
      .returning({ id: customers.id });
    createdCustomerIds.push(cust.id);

    let threw: unknown = null;
    try {
      const [bad] = await db
        .insert(orders)
        .values({
          firstName: "Fk", lastName: "Bad", email: "x@y.no", phone: nextPhone(),
          address: "FK 1", zipCode: "0150", city: "Oslo",
          orderValue: 1000, currency: "NOK", status: "pending",
          customerId: cust.id, paymentMethod: "vipps",
          reorderInvitationId: "00000000-0000-0000-0000-000000000000",
        })
        .returning({ id: orders.id });
      if (bad?.id) createdOrderIds.push(bad.id);
    } catch (err) {
      threw = err;
    }
    assert.ok(threw, "Forventet at DB-en avviste ordren med ugyldig reorderInvitationId");
    const msg = threw instanceof Error ? threw.message : String(threw);
    assert.match(
      msg,
      /foreign key|reorder_invitation|violates/i,
      `Forventet FK-violation, fikk: ${msg}`,
    );
  });

  it("ON DELETE SET NULL nullstiller koblingen i orders ved invitasjons-sletting", async () => {
    const phone = nextPhone();
    const [cust] = await db
      .insert(customers)
      .values({ phone, email: `fk2-${STAMP}-${counter}@test.no`, firstName: "Fk", lastName: "Cascade" })
      .returning({ id: customers.id });
    createdCustomerIds.push(cust.id);

    const [inv] = await db
      .insert(reorderInvitations)
      .values({
        customerId: cust.id,
        productId: "00000000-0000-0000-0000-000000000001",
        nonce: `fk-test-${STAMP}-${counter++}`,
        intervalDays: 30,
        expiresAt: new Date(Date.now() + 86_400_000),
      })
      .returning({ id: reorderInvitations.id });
    createdInvitationIds.push(inv.id);

    const [ord] = await db
      .insert(orders)
      .values({
        firstName: "Fk", lastName: "Cascade", email: "x@y.no", phone: nextPhone(),
        address: "FK 1", zipCode: "0150", city: "Oslo",
        orderValue: 1000, currency: "NOK", status: "pending",
        customerId: cust.id, paymentMethod: "vipps",
        reorderInvitationId: inv.id,
      })
      .returning({ id: orders.id });
    createdOrderIds.push(ord.id);

    await db.delete(reorderInvitations).where(eq(reorderInvitations.id, inv.id));
    createdInvitationIds.length = 0;

    const [after] = await db
      .select({ reorderInvitationId: orders.reorderInvitationId })
      .from(orders)
      .where(eq(orders.id, ord.id));
    assert.equal(after?.reorderInvitationId, null, "ON DELETE SET NULL skal ha nullstilt koblingen");
  });
});
