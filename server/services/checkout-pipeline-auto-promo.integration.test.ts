// Task #1981 — Integrasjonstest for auto-promotion-applikasjonen i
// `runCheckoutPipeline` (kupong + auto-promo). Stack-policyen og
// segment-resolveren har egne enhetstester (`promotion-stack-policy.test.ts`,
// `promotion-segment-resolver.test.ts`); denne suiten kjører hele
// `createCheckout` mot ekte Postgres og verifiserer at:
//
//   1. En kupong (triggerKind=code, stackWith=['auto']) + en kompatibel
//      auto-promo (triggerKind=auto, stackWith=['code']) gir TO rader i
//      `discount_code_uses` med samme orderId, og at `orders.discount_amount`
//      er summen av de to bidragene.
//
//   2. En auto-promo som IKKE har 'code' i stackWith blir filtrert ut av
//      stack-policyen så lenge kupongen er aktiv — da skal det kun finnes
//      én rad i `discount_code_uses` (kupongen) og `orders.discount_amount`
//      reflekterer kun kupong-rabatten.
//
// Suiten skipper hvis DATABASE_URL ikke er satt (samme mønster som
// `reorder-service.integration.test.ts`).

import { describe, it, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { eq, inArray, and } from "drizzle-orm";

import { db } from "../db";
import {
  customers,
  orders,
  orderFingerprints,
  discountCodes,
  discountCodeUses,
  checkoutAttempts,
  referrals,
} from "@shared/schema";
import { createCheckout, type CheckoutContext } from "./checkout-pipeline";
import { ensureBehavioralTables } from "./behavior-engine";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

const STAMP = Date.now().toString(36);
let counter = 0;
const nextPhone = () => `+4798${String(Date.now()).slice(-6)}${String(counter++).padStart(2, "0")}`;
const nextIp = () => `10.${(Math.floor(Math.random() * 250) + 1)}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;

function ctx(): CheckoutContext {
  return {
    ipAddress: nextIp(),
    ipCountry: "NO",
    userAgent: "node:test/1981",
    segment: null,
  };
}

function baseInput(over: Partial<Record<string, unknown>> = {}): Record<string, unknown> {
  const phone = nextPhone();
  const email = `t1981-${STAMP}-${counter}@example.test`;
  return {
    firstName: "Auto",
    lastName: "Promo",
    email,
    phone,
    address: "Promogata 1",
    zipCode: "0150",
    city: "Oslo",
    productId: null,
    marketCode: "NO",
    frontId: null,
    paymentMethod: "vipps",
    orderAmount: 100000, // 1000 kr i øre — godt under SMS-verif terskelen (200000 = 2000 kr)
    currency: "NOK",
    items: [],
    submitTimeMs: 5000, // > MIN_SUBMIT_MS (3000)
    acceptTerms: false,
    acceptMarketing: false,
    visitorId: `vis-${STAMP}-${counter}`,
    ...over,
  };
}

describe("Task #1981 — auto-promo i checkout-pipeline (integrasjon)", { skip: SKIP }, () => {
  const createdDiscountIds: string[] = [];
  const createdOrderIds: string[] = [];
  const createdCustomerPhones: string[] = [];

  before(async () => {
    if (!process.env.NODE_ENV) process.env.NODE_ENV = "test";
    // ensureBehavioralTables legger til `composite_fraud_score` og
    // `signature_match_ids` på `orders`-tabellen — uten dem feiler
    // pipeline-ens UPDATE etter ordre-inserten.
    await ensureBehavioralTables();
  });

  afterEach(async () => {
    // discount_code_uses cascader fra discount_codes (FK), men vi sletter
    // dem eksplisitt for ordrer vi laget — sletting av ordrer alene fjerner
    // ikke uses-radene siden FK-en peker på discount_codes (ikke orders).
    if (createdOrderIds.length > 0) {
      try { await db.delete(discountCodeUses).where(inArray(discountCodeUses.orderId, createdOrderIds)); } catch { /* ignore */ }
      try { await db.delete(orderFingerprints).where(inArray(orderFingerprints.orderId, createdOrderIds)); } catch { /* ignore */ }
      try { await db.delete(orders).where(inArray(orders.id, createdOrderIds)); } catch { /* ignore */ }
      createdOrderIds.length = 0;
    }
    if (createdDiscountIds.length > 0) {
      try { await db.delete(discountCodes).where(inArray(discountCodes.id, createdDiscountIds)); } catch { /* ignore */ }
      createdDiscountIds.length = 0;
    }
    if (createdCustomerPhones.length > 0) {
      // checkoutAttempts refererer ikke til customers via FK; rydder for
      // å slippe at parallelle phone-rate-limit-tellere lekker over.
      try { await db.delete(checkoutAttempts).where(inArray(checkoutAttempts.phone, createdCustomerPhones)); } catch { /* ignore */ }
      // referrals -> customers via referrer_customer_id (cascade delete kan
      // mangle), så vi rydder eksplisitt.
      const cs = await db.select({ id: customers.id }).from(customers).where(inArray(customers.phone, createdCustomerPhones));
      const cIds = cs.map((c) => c.id);
      if (cIds.length > 0) {
        try { await db.delete(referrals).where(inArray(referrals.referrerCustomerId, cIds)); } catch { /* ignore */ }
        try { await db.delete(customers).where(inArray(customers.id, cIds)); } catch { /* ignore */ }
      }
      createdCustomerPhones.length = 0;
    }
  });

  // -------------------------------------------------------------------
  // 1) Kupong + kompatibel auto-promo: begge stables, to audit-rader,
  //    discount_amount = sum.
  // -------------------------------------------------------------------
  it("kupong + auto-promo med stackWith=['code'] gir to discount_code_uses-rader og summert discount_amount", async () => {
    const couponCode = `T1981C${STAMP}${counter++}`.toUpperCase();
    const autoCode = `T1981A${STAMP}${counter++}`.toUpperCase();

    const [coupon] = await db.insert(discountCodes).values({
      code: couponCode,
      discountType: "fixed_amount",
      discountValue: 10000, // 100 kr i øre
      isActive: true,
      triggerKind: "code",
      appliesTo: "one_time",
      priority: 100,
      stackWith: ["auto"], // tillater auto-promotions å stable
      maxUsesPerCustomer: 0, // ingen per-kunde-grense
    }).returning({ id: discountCodes.id });
    createdDiscountIds.push(coupon.id);

    const [auto] = await db.insert(discountCodes).values({
      code: autoCode,
      discountType: "fixed_amount",
      discountValue: 5000, // 50 kr i øre
      isActive: true,
      triggerKind: "auto",
      appliesTo: "one_time",
      priority: 50,
      stackWith: ["code"], // tillater kupong-koder å stable
      maxUsesPerCustomer: 0,
    }).returning({ id: discountCodes.id });
    createdDiscountIds.push(auto.id);

    const input = baseInput({ discountCode: couponCode });
    createdCustomerPhones.push(input.phone as string);

    const out = await createCheckout(input, ctx());
    assert.ok(out.ok, `Forventet ok-checkout, fikk: ${JSON.stringify(out)}`);
    if (!out.ok) return;
    createdOrderIds.push(out.orderId);

    // Verifiser at ordren har samlet rabatt (kupong 100 + auto 50 = 150 kr).
    const [orderRow] = await db
      .select({
        discountAmount: orders.discountAmount,
        discountCode: orders.discountCode,
        orderValue: orders.orderValue,
      })
      .from(orders)
      .where(eq(orders.id, out.orderId));
    assert.ok(orderRow, "ordre må eksistere");
    assert.equal(orderRow.discountAmount, 15000,
      `discount_amount skal være 10000 + 5000 = 15000 øre, var ${orderRow.discountAmount}`);
    // Kupong-koden er primær på ordren (auto-promotions skiller seg via
    // discount_code_uses-radene).
    assert.equal(orderRow.discountCode, couponCode);
    // 100000 (orderAmount) - 10000 (kupong) - 5000 (auto) = 85000 øre
    assert.equal(orderRow.orderValue, 85000,
      `order_value skal være 85000 øre etter begge rabattene, var ${orderRow.orderValue}`);

    // To audit-rader, én pr. promotion, med riktig amount_ore.
    const uses = await db
      .select({ codeId: discountCodeUses.discountCodeId, amountOre: discountCodeUses.amountOre })
      .from(discountCodeUses)
      .where(eq(discountCodeUses.orderId, out.orderId));
    assert.equal(uses.length, 2, `forventet 2 discount_code_uses-rader, fikk ${uses.length}`);
    const byId = new Map(uses.map((u) => [u.codeId, u.amountOre]));
    assert.equal(byId.get(coupon.id), 10000, "kupong-bidrag = 10000 øre");
    assert.equal(byId.get(auto.id), 5000, "auto-promo-bidrag = 5000 øre");
  });

  // -------------------------------------------------------------------
  // 2) Auto-promo uten 'code' i stackWith filtreres bort når kupongen
  //    er aktiv — bare kupong-raden skal eksistere.
  // -------------------------------------------------------------------
  it("auto-promo uten 'code' i stackWith filtreres bort av stack-policyen", async () => {
    const couponCode = `T1981C${STAMP}${counter++}`.toUpperCase();
    const autoCode = `T1981A${STAMP}${counter++}`.toUpperCase();

    const [coupon] = await db.insert(discountCodes).values({
      code: couponCode,
      discountType: "fixed_amount",
      discountValue: 10000,
      isActive: true,
      triggerKind: "code",
      appliesTo: "one_time",
      priority: 100,
      stackWith: ["auto"],
      maxUsesPerCustomer: 0,
    }).returning({ id: discountCodes.id });
    createdDiscountIds.push(coupon.id);

    const [auto] = await db.insert(discountCodes).values({
      code: autoCode,
      discountType: "fixed_amount",
      discountValue: 5000,
      isActive: true,
      triggerKind: "auto",
      appliesTo: "one_time",
      priority: 50,
      stackWith: [], // INGEN stacking — auto-promoen skal droppes når
                    // kupongen samtidig er kandidat.
      maxUsesPerCustomer: 0,
    }).returning({ id: discountCodes.id });
    createdDiscountIds.push(auto.id);

    const input = baseInput({ discountCode: couponCode });
    createdCustomerPhones.push(input.phone as string);

    const out = await createCheckout(input, ctx());
    assert.ok(out.ok, `Forventet ok-checkout, fikk: ${JSON.stringify(out)}`);
    if (!out.ok) return;
    createdOrderIds.push(out.orderId);

    const [orderRow] = await db
      .select({
        discountAmount: orders.discountAmount,
        discountCode: orders.discountCode,
        orderValue: orders.orderValue,
      })
      .from(orders)
      .where(eq(orders.id, out.orderId));
    assert.ok(orderRow);
    assert.equal(orderRow.discountAmount, 10000,
      `discount_amount skal kun være kupong-bidraget (10000 øre), var ${orderRow.discountAmount}`);
    assert.equal(orderRow.discountCode, couponCode);
    assert.equal(orderRow.orderValue, 90000,
      `order_value skal være 90000 øre etter kun kupong, var ${orderRow.orderValue}`);

    const uses = await db
      .select({ codeId: discountCodeUses.discountCodeId })
      .from(discountCodeUses)
      .where(eq(discountCodeUses.orderId, out.orderId));
    assert.equal(uses.length, 1, `kun kupong-bruken skal være registrert, fikk ${uses.length}`);
    assert.equal(uses[0].codeId, coupon.id, "kun kupong-koden, ikke auto-promoen");

    // Eksplisitt: auto-promo har INGEN aktive bruk i tabellen for denne ordren.
    const autoUses = await db
      .select({ id: discountCodeUses.id })
      .from(discountCodeUses)
      .where(and(eq(discountCodeUses.orderId, out.orderId), eq(discountCodeUses.discountCodeId, auto.id)));
    assert.equal(autoUses.length, 0, "auto-promoen skal ikke ha en bruks-rad");
  });
});
