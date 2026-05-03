// Task #827 — Enhetstester for ren PSP-beslutningslogikk.
// Den DB-bundne `frontHasLiveShoppingPsp` dekkes av integrasjonstesten
// `server/routes/live-shopping.integration.test.ts`.

import { test } from "node:test";
import { strict as assert } from "node:assert";
import { pspRowsSupportLiveShopping, type PspRow } from "./live-shopping-ensure";

test("pspRowsSupportLiveShopping: tom liste → false", () => {
  assert.equal(pspRowsSupportLiveShopping([]), false);
});

test("pspRowsSupportLiveShopping: vipps → true", () => {
  assert.equal(pspRowsSupportLiveShopping([{ provider: "vipps", config: null }]), true);
});

test("pspRowsSupportLiveShopping: stripe uten wallets → true (Apple Pay default)", () => {
  const rows: PspRow[] = [{ provider: "stripe", config: {} }];
  assert.equal(pspRowsSupportLiveShopping(rows), true);
});

test("pspRowsSupportLiveShopping: stripe med applePay/apple_pay/wallets → true", () => {
  for (const cfg of [{ applePay: true }, { apple_pay: true }, { wallets: true }]) {
    assert.equal(pspRowsSupportLiveShopping([{ provider: "stripe", config: cfg }]), true);
  }
});

test("pspRowsSupportLiveShopping: ukjente providere → false", () => {
  assert.equal(
    pspRowsSupportLiveShopping([
      { provider: "klarna", config: { wallets: true } },
      { provider: "swish", config: null },
      { provider: null, config: null },
    ]),
    false,
  );
});

test("pspRowsSupportLiveShopping: blandet sett – vipps i listen overstyrer ukjente", () => {
  const rows: PspRow[] = [
    { provider: "klarna", config: null },
    { provider: "vipps", config: null },
  ];
  assert.equal(pspRowsSupportLiveShopping(rows), true);
});

test("pspRowsSupportLiveShopping: returnerer på første treff (kort-sirkel)", () => {
  const rows: PspRow[] = [
    { provider: "stripe", config: { applePay: true } },
    { provider: "klarna", config: null },
  ];
  assert.equal(pspRowsSupportLiveShopping(rows), true);
});
