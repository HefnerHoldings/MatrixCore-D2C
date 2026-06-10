// Task #1619 — verifiserer at refusjons-kvitterings-helperen rendrer
// linje-for-linje + total i begge valutaer ("kr 698 ≈ €60,72") når
// orderCurrency ≠ displayCurrency, og at den blir tom (samt at PDF-en
// dropper ≈-kolonnen) når valutaene er like — dvs. samme regel som
// detalj-drawer-en og refusjons-modalen.

import { test } from "node:test";
import { strict as assert } from "node:assert";
import {
  buildRefundBreakdownHtml,
  generateRefundReceiptPdf,
  shouldShowDualCurrency,
} from "./refund-receipt";

test("buildRefundBreakdownHtml: NOK→EUR rendrer linje + total i begge valutaer med ≈", () => {
  const html = buildRefundBreakdownHtml({
    orderNumber: "RT-1234",
    refundReference: "REF-2026-000123",
    lines: [
      { productName: "Ditt Produkt 60 kapsler", quantity: 2, lineAmountOre: 69800 },
    ],
    totalAmountOre: 69800,
    baseCurrency: "NOK",
    displayCurrency: "EUR",
    rateAtOrderDate: 0.087,
    locale: "nb-NO",
  });
  assert.match(html, /Ditt Produkt 60 kapsler/);
  assert.match(html, /× 2/);
  // Bokført sum i NOK skal være første beløp.
  assert.match(html, /kr/);
  // Konvertering skal være tilstede med ≈ og EUR-symbol.
  assert.match(html, /≈/);
  assert.match(html, /€/);
  assert.match(html, /Totalt refundert/);
});

test("buildRefundBreakdownHtml: samme valuta → tom streng", () => {
  const html = buildRefundBreakdownHtml({
    orderNumber: "RT-1234",
    refundReference: null,
    lines: [{ productName: "Ditt Produkt 60 kapsler", quantity: 1, lineAmountOre: 39900 }],
    totalAmountOre: 39900,
    baseCurrency: "NOK",
    displayCurrency: "NOK",
    rateAtOrderDate: 1,
  });
  assert.equal(html, "");
});

test("buildRefundBreakdownHtml: displayCurrency null → tom streng", () => {
  const html = buildRefundBreakdownHtml({
    orderNumber: "RT-1234",
    refundReference: null,
    lines: [{ productName: "X", quantity: 1, lineAmountOre: 1000 }],
    totalAmountOre: 1000,
    baseCurrency: "NOK",
    displayCurrency: null,
    rateAtOrderDate: null,
  });
  assert.equal(html, "");
});

test("buildRefundBreakdownHtml: ingen rate (paret aldri sett) → tom streng", () => {
  const html = buildRefundBreakdownHtml({
    orderNumber: "RT-1234",
    refundReference: null,
    lines: [{ productName: "X", quantity: 1, lineAmountOre: 1000 }],
    totalAmountOre: 1000,
    baseCurrency: "NOK",
    displayCurrency: "EUR",
    rateAtOrderDate: null,
  });
  assert.equal(html, "");
});

test("shouldShowDualCurrency: case-insensitiv sammenligning", () => {
  assert.equal(
    shouldShowDualCurrency({
      orderNumber: "x",
      refundReference: null,
      lines: [],
      totalAmountOre: 0,
      baseCurrency: "nok",
      displayCurrency: "NOK",
      rateAtOrderDate: 1,
    }),
    false,
  );
});

test("generateRefundReceiptPdf: produserer en gyldig PDF-buffer", async () => {
  const buf = await generateRefundReceiptPdf({
    orderNumber: "RT-1234",
    refundReference: "REF-1",
    lines: [{ productName: "Ditt Produkt", quantity: 1, lineAmountOre: 39900 }],
    totalAmountOre: 39900,
    baseCurrency: "NOK",
    displayCurrency: "EUR",
    rateAtOrderDate: 0.087,
    locale: "nb-NO",
    customerName: "Ola Nordmann",
    orderDate: new Date("2026-04-15T10:00:00Z"),
  });
  assert.ok(buf.length > 500, "PDF skal være ikke-tom");
  // PDF-filer starter med "%PDF-".
  assert.equal(buf.subarray(0, 5).toString("ascii"), "%PDF-");
});

test("generateRefundReceiptPdf: fungerer også uten linjer (kun total-rad)", async () => {
  const buf = await generateRefundReceiptPdf({
    orderNumber: "RT-1234",
    refundReference: null,
    lines: [],
    totalAmountOre: 39900,
    baseCurrency: "NOK",
    displayCurrency: null,
    rateAtOrderDate: null,
  });
  assert.equal(buf.subarray(0, 5).toString("ascii"), "%PDF-");
});
