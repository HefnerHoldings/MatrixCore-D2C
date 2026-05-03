import { test, before } from "node:test";
import assert from "node:assert/strict";

const HAS_DB = !!process.env.DATABASE_URL;

if (!HAS_DB) {
  test("gift-card-balance-service tests skipped (no DATABASE_URL)", () => {
    assert.ok(true);
  });
} else {
  let svc: typeof import("./gift-card-balance-service");
  let ensure: typeof import("./gift-card-balance-ensure");

  before(async () => {
    svc = await import("./gift-card-balance-service");
    ensure = await import("./gift-card-balance-ensure");
    await ensure.ensureGiftCardBalanceTables();
  });

  test("generateGiftCardCode produces well-formed GC-XXXX-XXXX-XXXX kode", () => {
    const code = svc!.generateGiftCardCode();
    assert.match(code, /^GC-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
    assert.ok(!/[01OIL]/.test(code), "Skal ikke inneholde 0/1/O/I/L");
  });

  test("generateGiftCardCode bruker krypto-sikker RNG (statistisk fordeling)", () => {
    const firstChars = new Set<string>();
    for (let i = 0; i < 200; i++) firstChars.add(svc!.generateGiftCardCode()[3]);
    assert.ok(firstChars.size > 10, `Forventet > 10 unike første-tegn, fikk ${firstChars.size}`);
  });

  test("normalizeGiftCardCode standardiserer input til samme verdi", () => {
    const c = svc!.generateGiftCardCode();
    assert.equal(svc!.normalizeGiftCardCode(c.toLowerCase()), c);
    assert.equal(svc!.normalizeGiftCardCode(`  ${c} `), c);
  });

  test("issueGiftCard setter default 12-måneders utløp", async () => {
    const card = await svc!.issueGiftCard({ amountOre: 5000 });
    assert.ok(card.expiresAt, "Forventet expiresAt satt");
    const monthsAhead = (card.expiresAt!.getTime() - Date.now()) / (1000 * 60 * 60 * 24 * 30);
    assert.ok(monthsAhead > 11 && monthsAhead < 13, `Forventet ~12 måneder, fikk ${monthsAhead.toFixed(2)}`);
  });

  test("issueGiftCard er idempotent på (issueSource, sourceId)", async () => {
    const a = await svc!.issueGiftCard({ amountOre: 10000, issueSource: "purchase", sourceId: "ord-test-1" });
    const b = await svc!.issueGiftCard({ amountOre: 99999, issueSource: "purchase", sourceId: "ord-test-1" });
    assert.equal(a.id, b.id, "Samme (source, id) skal returnere samme kort");
    assert.equal(b.initialBalanceOre, 10000, "Andre kall skal ikke endre opprinnelig beløp");
  });

  test("reserveRedemption + finalizeRedemption reduserer saldo og lenker til ordre", async () => {
    const card = await svc!.issueGiftCard({ amountOre: 50000 });
    const r = await svc!.reserveRedemption({ code: card.code, amountOre: 12500, frontId: null });
    assert.equal(r.amountReservedOre, 12500);
    assert.equal(r.balanceAfterOre, 37500);
    assert.match(r.reservationToken, /^rsv_/);

    await svc!.finalizeRedemption(r.reservationToken, "00000000-0000-0000-0000-000000000010");
    const txs = await svc!.listTransactionsForCard(card.id);
    const redeemTx = txs.find((t) => t.kind === "redeem");
    assert.equal(redeemTx?.orderId, "00000000-0000-0000-0000-000000000010");

    const ledger = await svc!.verifyCardLedger(card.id);
    assert.equal(ledger.ok, true);
    assert.equal(ledger.currentBalanceOre, 37500);
  });

  test("finalizeRedemption er idempotent ved gjenbruk", async () => {
    const card = await svc!.issueGiftCard({ amountOre: 5000 });
    const r = await svc!.reserveRedemption({ code: card.code, amountOre: 1000, frontId: null });
    await svc!.finalizeRedemption(r.reservationToken, "00000000-0000-0000-0000-000000000020");
    await svc!.finalizeRedemption(r.reservationToken, "00000000-0000-0000-0000-000000000099");
    const txs = await svc!.listTransactionsForCard(card.id);
    assert.equal(txs.find((t) => t.kind === "redeem")?.orderId, "00000000-0000-0000-0000-000000000020");
  });

  test("releaseReservation refunderer saldoen og er idempotent", async () => {
    const card = await svc!.issueGiftCard({ amountOre: 10000 });
    const r = await svc!.reserveRedemption({ code: card.code, amountOre: 3000, frontId: null });
    await svc!.releaseReservation(r.reservationToken, "test-failure", null);
    await svc!.releaseReservation(r.reservationToken, "test-failure", null);
    const ledger = await svc!.verifyCardLedger(card.id);
    assert.equal(ledger.ok, true);
    assert.equal(ledger.currentBalanceOre, 10000);
  });

  test("reserveRedemption avviser overuttrekk", async () => {
    const card = await svc!.issueGiftCard({ amountOre: 1000 });
    await assert.rejects(
      () => svc!.reserveRedemption({ code: card.code, amountOre: 5000, frontId: null }),
      (err: Error) => /Saldo|insufficient/i.test(err.message),
    );
  });

  test("samtidige reservasjoner kan ikke gå over saldo (concurrency)", async () => {
    const card = await svc!.issueGiftCard({ amountOre: 1000 });
    const results = await Promise.allSettled([
      svc!.reserveRedemption({ code: card.code, amountOre: 800, frontId: null }),
      svc!.reserveRedemption({ code: card.code, amountOre: 800, frontId: null }),
    ]);
    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");
    assert.equal(fulfilled.length, 1, "Bare én av to samtidige reservasjoner skal lykkes");
    assert.equal(rejected.length, 1);
    const ledger = await svc!.verifyCardLedger(card.id);
    assert.equal(ledger.ok, true);
    assert.ok(ledger.currentBalanceOre >= 0, "Saldo skal aldri bli negativ");
  });

  test("front_scope=fronts begrenser bruk til oppgitte fronter", async () => {
    const card = await svc!.issueGiftCard({
      amountOre: 5000,
      frontScope: "fronts",
      frontIds: ["vitapura"],
    });
    const wrong = await svc!.lookupCardForFront(card.code, "virena");
    assert.equal(wrong, null);
    await assert.rejects(
      () => svc!.reserveRedemption({ code: card.code, amountOre: 100, frontId: "virena" }),
      (err: Error & { reason?: string }) => err.reason === "front_not_allowed",
    );
    const ok = await svc!.lookupCardForFront(card.code, "vitapura");
    assert.ok(ok && ok.redeemable);
    const r = await svc!.reserveRedemption({ code: card.code, amountOre: 100, frontId: "vitapura" });
    assert.equal(r.amountReservedOre, 100);
  });

  test("voidGiftCard nullstiller saldo og holder ledger konsistent", async () => {
    const card = await svc!.issueGiftCard({ amountOre: 7500 });
    const voided = await svc!.voidGiftCard(card.id, { performedBy: null, note: "test-void" });
    assert.equal(voided.status, "voided");
    assert.equal(voided.currentBalanceOre, 0);
    const ledger = await svc!.verifyCardLedger(card.id);
    assert.equal(ledger.ok, true);
    await assert.rejects(
      () => svc!.reserveRedemption({ code: card.code, amountOre: 100, frontId: null }),
      (err: Error & { reason?: string }) => err.reason === "voided",
    );
  });

  test("setGiftCardStatus blokkerer fremtidige reservasjoner", async () => {
    const card = await svc!.issueGiftCard({ amountOre: 5000 });
    await svc!.setGiftCardStatus(card.id, "blocked", { performedBy: null, note: "test-block" });
    await assert.rejects(
      () => svc!.reserveRedemption({ code: card.code, amountOre: 100, frontId: null }),
      (err: Error & { reason?: string }) => err.reason === "blocked",
    );
    await svc!.setGiftCardStatus(card.id, "active", { performedBy: null, note: "reactivate" });
    const r = await svc!.reserveRedemption({ code: card.code, amountOre: 100, frontId: null });
    assert.equal(r.amountReservedOre, 100);
  });

  test("buildLiabilityReport returnerer rows + byMonth + totalt", async () => {
    await svc!.issueGiftCard({ amountOre: 5000, issuedFrontId: "fr-test-liability" });
    const report = await svc!.buildLiabilityReport();
    assert.ok(Array.isArray(report.rows));
    assert.ok(Array.isArray(report.byMonth));
    assert.ok(typeof report.totalOutstandingOre === "number");
    assert.ok(typeof report.totalExpiredOre === "number");
  });

  test("redeemGiftCardInTx debiterer eksakt øre i ordre-tx (full innløsning)", async () => {
    const { db } = await import("../db");
    const card = await svc!.issueGiftCard({ amountOre: 12345 });
    const orderId = "00000000-0000-0000-0000-0000000000a1";
    const result = await db.transaction(async (tx) => {
      return await svc!.redeemGiftCardInTx(tx, {
        code: card.code,
        amountOre: 12345,
        frontId: null,
        orderId,
      });
    });
    assert.equal(result.amountOre, 12345);
    assert.equal(result.balanceAfterOre, 0);
    const ledger = await svc!.verifyCardLedger(card.id);
    assert.equal(ledger.ok, true);
    assert.equal(ledger.currentBalanceOre, 0);
  });

  test("samtidige redeemGiftCardInTx-forsøk kan ikke gå over saldo", async () => {
    const { db } = await import("../db");
    const card = await svc!.issueGiftCard({ amountOre: 1000 });
    const tryRedeem = (orderId: string) =>
      db.transaction(async (tx) =>
        svc!.redeemGiftCardInTx(tx, {
          code: card.code,
          amountOre: 800,
          frontId: null,
          orderId,
        }),
      );
    const results = await Promise.allSettled([
      tryRedeem("00000000-0000-0000-0000-0000000000b1"),
      tryRedeem("00000000-0000-0000-0000-0000000000b2"),
    ]);
    const ok = results.filter((r) => r.status === "fulfilled");
    const fail = results.filter((r) => r.status === "rejected");
    assert.equal(ok.length, 1, "Bare ett av to samtidige forsøk skal lykkes");
    assert.equal(fail.length, 1);
    const ledger = await svc!.verifyCardLedger(card.id);
    assert.equal(ledger.ok, true);
    assert.ok(ledger.currentBalanceOre >= 0);
  });

  test("refundGiftCard legger penger tilbake og logger som kind=refund", async () => {
    const { db } = await import("../db");
    const card = await svc!.issueGiftCard({ amountOre: 5000 });
    await db.transaction(async (tx) =>
      svc!.redeemGiftCardInTx(tx, {
        code: card.code,
        amountOre: 5000,
        frontId: null,
        orderId: "00000000-0000-0000-0000-0000000000c1",
      }),
    );
    const after = await svc!.refundGiftCard({
      giftCardId: card.id,
      amountOre: 5000,
      orderId: "00000000-0000-0000-0000-0000000000c1",
      note: "test-refund",
    });
    assert.equal(after.balanceAfterOre, 5000);
    const txs = await svc!.listTransactionsForCard(card.id);
    const refundTx = txs.find((t) => t.kind === "refund");
    assert.ok(refundTx, "Forventet en kind=refund-transaksjon");
    assert.equal(refundTx!.amountOre, 5000);
    const ledger = await svc!.verifyCardLedger(card.id);
    assert.equal(ledger.ok, true);
    assert.equal(ledger.currentBalanceOre, 5000);
  });

  test("markExpiredGiftCards transitions due active cards to expired", async () => {
    const past = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const card = await svc!.issueGiftCard({ amountOre: 1000, expiresAt: past });
    const n = await svc!.markExpiredGiftCards();
    assert.ok(n >= 1);
    await assert.rejects(
      () => svc!.reserveRedemption({ code: card.code, amountOre: 100, frontId: null }),
      (err: Error & { reason?: string }) => err.reason === "expired",
    );
  });
}
