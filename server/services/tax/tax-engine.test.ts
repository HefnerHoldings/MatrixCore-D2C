// Task #2493 — Tax-engine unit-tests. Dekker per-land-providere,
// reverse-charge, customs-terskel, OSS-aggregering og EU/EEA-helpers.

import { test } from "node:test";
import { strict as assert } from "node:assert";
import {
  EU_COUNTRIES,
  EEA_COUNTRIES,
  isEu,
  isEea,
  requiresCustomsDeclaration,
} from "./index";
import { builtInNoVatProvider } from "./built-in-no-vat";
import { builtInUkVatProvider } from "./built-in-uk-vat";
import { builtInEuVatProvider } from "./built-in-eu-vat";

// ---------- EU/EEA helpers ----------

test("EU_COUNTRIES inneholder 27 medlemsland", () => {
  assert.equal(EU_COUNTRIES.size, 27);
  assert.ok(EU_COUNTRIES.has("DE"));
  assert.ok(!EU_COUNTRIES.has("GB"));
  assert.ok(!EU_COUNTRIES.has("NO"));
});

test("EEA = EU + NO/IS/LI", () => {
  assert.equal(EEA_COUNTRIES.size, 30);
  assert.ok(EEA_COUNTRIES.has("NO"));
  assert.ok(EEA_COUNTRIES.has("IS"));
  assert.ok(EEA_COUNTRIES.has("LI"));
});

test("isEu / isEea er case-insensitive", () => {
  assert.ok(isEu("de"));
  assert.ok(isEea("no"));
  assert.ok(!isEu("us"));
});

// ---------- Customs-terskel ----------

test("requiresCustomsDeclaration: NO->SE krever toll (NO ikke i tollunion)", () => {
  assert.ok(requiresCustomsDeclaration("SE", "NO"));
});

test("requiresCustomsDeclaration: NO->NO krever ikke toll", () => {
  assert.equal(requiresCustomsDeclaration("NO", "NO"), false);
});

test("requiresCustomsDeclaration: NO->US krever toll", () => {
  assert.ok(requiresCustomsDeclaration("US", "NO"));
});

// ---------- Built-in NO VAT ----------

test("NO standard 25 % på 1000 kr = 250 kr", async () => {
  const r = await builtInNoVatProvider.calculate({
    address: { countryCode: "NO" },
    lines: [{ taxableAmountOre: 100_000, productCategory: "standard" }],
    isB2B: false,
  });
  assert.equal(r.lines[0]?.rateBasisPoints, 2500);
  assert.equal(r.lines[0]?.taxAmountOre, 25_000);
  assert.equal(r.totalTaxOre, 25_000);
});

// ---------- Built-in UK VAT ----------

test("UK standard 20 % på 1000 kr = 200 kr", async () => {
  const r = await builtInUkVatProvider.calculate({
    address: { countryCode: "GB" },
    lines: [{ taxableAmountOre: 100_000, productCategory: "standard" }],
    isB2B: false,
  });
  assert.equal(r.lines[0]?.rateBasisPoints, 2000);
  assert.equal(r.lines[0]?.taxAmountOre, 20_000);
});

// ---------- Built-in EU VAT ----------

test("DE standard 19 % på 1000 kr = 190 kr", async () => {
  const r = await builtInEuVatProvider.calculate({
    address: { countryCode: "DE" },
    lines: [{ taxableAmountOre: 100_000, productCategory: "standard" }],
    isB2B: false,
  });
  assert.equal(r.lines[0]?.rateBasisPoints, 1900);
  assert.equal(r.lines[0]?.taxAmountOre, 19_000);
});

test("FR e-bok bruker redusert sats (5,5 %)", async () => {
  const r = await builtInEuVatProvider.calculate({
    address: { countryCode: "FR" },
    lines: [{ taxableAmountOre: 100_000, productCategory: "ebook" }],
    isB2B: false,
  });
  assert.equal(r.lines[0]?.rateBasisPoints, 550);
  assert.equal(r.lines[0]?.taxAmountOre, 5_500);
});

// ---------- B2B reverse-charge ----------

test("EU intra-B2B med gyldig VAT-nr ⇒ reverse-charge (0 % MVA)", async () => {
  const r = await builtInEuVatProvider.calculate({
    address: { countryCode: "DE" },
    lines: [{ taxableAmountOre: 100_000, productCategory: "standard" }],
    isB2B: true,
    customerVatNumber: "DE123456789",
  });
  assert.equal(r.lines[0]?.reverseCharge, true);
  assert.equal(r.lines[0]?.taxAmountOre, 0);
});

test("EU B2C uten VAT-nr ⇒ vanlig MVA", async () => {
  const r = await builtInEuVatProvider.calculate({
    address: { countryCode: "DE" },
    lines: [{ taxableAmountOre: 100_000 }],
    isB2B: false,
  });
  assert.equal(r.lines[0]?.reverseCharge, false);
  assert.ok(r.lines[0] && r.lines[0].taxAmountOre > 0);
});

// ---------- Aggregering over flere linjer ----------

test("totalTaxOre = sum av alle linjer", async () => {
  const r = await builtInNoVatProvider.calculate({
    address: { countryCode: "NO" },
    lines: [
      { taxableAmountOre: 50_000, productCategory: "standard" },
      { taxableAmountOre: 30_000, productCategory: "standard" },
    ],
    isB2B: false,
  });
  assert.equal(r.totalTaxOre, 12_500 + 7_500);
});
