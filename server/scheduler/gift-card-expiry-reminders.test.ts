// Task #848 — Tester for gift-card-expiry-påminnelser. Bekrefter:
//  1) Kort som utløper innen 30-dagers-vinduet plukkes opp og markeres.
//  2) Idempotens: andre kjøring sender ikke ny epost for samme terskel.
//  3) Kort uten mottaker-epost markeres som "skipped" (ingenting å sende),
//     men idempotens-markøren skrives slik at det ikke skannes igjen.
//  4) Mottaker-fallback via customerId → customers.email fungerer.
//  5) Kort med 0 saldo eller utløpt status hoppes over.
//
// Sender-funksjonen injiseres via `processGiftCardExpiryReminders(now, { sender })`
// slik at testene aldri treffer Resend-konnektoren.

import { test, before, beforeEach } from "node:test";
import assert from "node:assert/strict";

const HAS_DB = !!process.env.DATABASE_URL;

if (!HAS_DB) {
  test("gift-card-expiry-reminders tests skipped (no DATABASE_URL)", () => {
    assert.ok(true);
  });
} else {
  let svc: typeof import("./gift-card-expiry-reminders");
  let issue: typeof import("../services/gift-card-balance-service");
  let ensure: typeof import("../services/gift-card-balance-ensure");
  let db: typeof import("../db").db;
  let schema: typeof import("@shared/schema");
  let drizzle: typeof import("drizzle-orm");

  const sendCalls: Array<{ recipientEmail: string; thresholdDays: 7 | 30; cardId: string }> = [];
  const stubSender = async (args: {
    card: { id: string };
    recipientEmail: string;
    thresholdDays: 7 | 30;
  }) => {
    sendCalls.push({
      recipientEmail: args.recipientEmail,
      thresholdDays: args.thresholdDays,
      cardId: args.card.id,
    });
    return { messageId: `mock_${args.card.id}_${args.thresholdDays}` };
  };

  before(async () => {
    ensure = await import("../services/gift-card-balance-ensure");
    await ensure.ensureGiftCardBalanceTables();
    issue = await import("../services/gift-card-balance-service");
    schema = await import("@shared/schema");
    drizzle = await import("drizzle-orm");
    db = (await import("../db")).db;
    svc = await import("./gift-card-expiry-reminders");
  });

  beforeEach(() => {
    sendCalls.length = 0;
  });

  test("plukker opp kort som utløper innen 30-dagers-vinduet og sender epost", async () => {
    const now = new Date("2026-06-01T12:00:00Z");
    const expiresAt = new Date(now.getTime() + 30 * 86400_000 + 3600_000);
    const card = await issue.issueGiftCard({
      amountOre: 50000,
      recipientEmail: `expiry-30d-${Date.now()}@test.local`,
      expiresAt,
    });

    const r = await svc.processGiftCardExpiryReminders(now, { sender: stubSender });

    assert.ok(r.sent >= 1, `Forventet minst én sendt påminnelse, fikk ${r.sent}`);
    const ourCalls = sendCalls.filter((c) => c.cardId === card.id);
    assert.equal(ourCalls.length, 1, "Forventet nøyaktig én epost for vårt kort");
    assert.equal(ourCalls[0].thresholdDays, 30);
    assert.equal(ourCalls[0].recipientEmail, card.recipientEmail);
  });

  // Task #947 — verifiser at hver utsendt påminnelse logges som event-rad
  // med messageId og terskel slik at Resend-webhook kan oppdatere status
  // og admin-rapporten kan måle konvertering.
  test("logger gift_card_reminder_events-rad med messageId og terskel pr send", async () => {
    const now = new Date("2026-06-07T12:00:00Z");
    const expiresAt = new Date(now.getTime() + 7 * 86400_000 + 3600_000);
    const card = await issue.issueGiftCard({
      amountOre: 40000,
      recipientEmail: `reminder-event-${Date.now()}@test.local`,
      expiresAt,
    });

    await svc.processGiftCardExpiryReminders(now, { sender: stubSender });

    const events = await db
      .select()
      .from(schema.giftCardReminderEvents)
      .where(drizzle.eq(schema.giftCardReminderEvents.giftCardId, card.id));
    assert.equal(events.length, 1, "Forventet nøyaktig én event-rad");
    assert.equal(events[0].thresholdDays, 7);
    assert.equal(events[0].messageId, `mock_${card.id}_7`);
    assert.equal(events[0].balanceAtSendOre, 40000);
    assert.equal(events[0].recipientEmail, card.recipientEmail);
    assert.equal(events[0].openedAt, null);
    assert.equal(events[0].deliveredAt, null);
  });

  test("idempotens: andre kjøring sender ikke ny epost for samme terskel", async () => {
    const now = new Date("2026-06-02T12:00:00Z");
    const expiresAt = new Date(now.getTime() + 30 * 86400_000 + 3600_000);
    const card = await issue.issueGiftCard({
      amountOre: 50000,
      recipientEmail: `expiry-idemp-${Date.now()}@test.local`,
      expiresAt,
    });

    await svc.processGiftCardExpiryReminders(now, { sender: stubSender });
    const firstRunSent = sendCalls.filter((c) => c.cardId === card.id).length;
    assert.equal(firstRunSent, 1, "Første pass skal sende én epost");

    sendCalls.length = 0;
    const r2 = await svc.processGiftCardExpiryReminders(now, { sender: stubSender });
    const secondRunSent = sendCalls.filter((c) => c.cardId === card.id).length;
    assert.equal(secondRunSent, 0, "Andre pass skal IKKE sende på nytt");
    assert.ok(r2.skipped >= 1, "Andre pass skal telle kortet som skipped");
  });

  test("kort uten mottaker-epost hoppes over og markeres for å unngå re-skann", async () => {
    const now = new Date("2026-06-03T12:00:00Z");
    const expiresAt = new Date(now.getTime() + 7 * 86400_000 + 3600_000);
    const card = await issue.issueGiftCard({
      amountOre: 50000,
      expiresAt,
    });

    const r = await svc.processGiftCardExpiryReminders(now, { sender: stubSender });
    const ourCalls = sendCalls.filter((c) => c.cardId === card.id);
    assert.equal(ourCalls.length, 0, "Skal ikke sende epost uten mottaker");
    assert.ok(r.skipped >= 1, "Skal telle kortet som skipped");

    const [row] = await db
      .select({ metadata: schema.giftCards.metadata })
      .from(schema.giftCards)
      .where(drizzle.eq(schema.giftCards.id, card.id))
      .limit(1);
    const meta = (row?.metadata as Record<string, unknown> | null) ?? {};
    const reminders = meta.expiryReminders as Record<string, unknown> | undefined;
    assert.ok(reminders && typeof reminders === "object", "expiryReminders skal være satt");
    assert.ok("7d" in reminders!, "7d-markøren skal være skrevet");
  });

  test("plukker opp 7-dagers-vinduet separat fra 30-dagers", async () => {
    const now = new Date("2026-06-04T12:00:00Z");
    const expiresAt = new Date(now.getTime() + 7 * 86400_000 + 3600_000);
    const card = await issue.issueGiftCard({
      amountOre: 25000,
      recipientEmail: `expiry-7d-${Date.now()}@test.local`,
      expiresAt,
    });

    await svc.processGiftCardExpiryReminders(now, { sender: stubSender });
    const ourCalls = sendCalls.filter((c) => c.cardId === card.id);
    assert.equal(ourCalls.length, 1);
    assert.equal(ourCalls[0].thresholdDays, 7);
  });

  test("kort med 0 saldo eller status!=active hoppes over", async () => {
    const now = new Date("2026-06-05T12:00:00Z");
    const expiresAt = new Date(now.getTime() + 30 * 86400_000 + 3600_000);
    const card = await issue.issueGiftCard({
      amountOre: 10000,
      recipientEmail: `expiry-zero-${Date.now()}@test.local`,
      expiresAt,
    });
    await db
      .update(schema.giftCards)
      .set({ currentBalanceOre: 0, status: "exhausted" })
      .where(drizzle.eq(schema.giftCards.id, card.id));

    await svc.processGiftCardExpiryReminders(now, { sender: stubSender });
    const ourCalls = sendCalls.filter((c) => c.cardId === card.id);
    assert.equal(ourCalls.length, 0, "Oppbrukt kort skal ikke få påminnelse");
  });

  test("faller tilbake til kunde-epost når recipientEmail mangler", async () => {
    const now = new Date("2026-06-06T12:00:00Z");
    const expiresAt = new Date(now.getTime() + 30 * 86400_000 + 3600_000);

    const phone = `+47999${Math.floor(Math.random() * 1_000_000).toString().padStart(6, "0")}`;
    const customerEmail = `customer-fallback-${Date.now()}@test.local`;
    const [cust] = await db
      .insert(schema.customers)
      .values({ phone, email: customerEmail })
      .returning({ id: schema.customers.id });

    const card = await issue.issueGiftCard({
      amountOre: 30000,
      customerId: cust.id,
      expiresAt,
    });

    await svc.processGiftCardExpiryReminders(now, { sender: stubSender });
    const ourCalls = sendCalls.filter((c) => c.cardId === card.id);
    assert.equal(ourCalls.length, 1, "Skal sende via kunde-epost-fallback");
    assert.equal(ourCalls[0].recipientEmail, customerEmail);
  });
}
