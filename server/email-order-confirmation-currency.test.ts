// Task #895 — Snapshot/inline-tester for at ordrebekreftelses-e-posten
// rendrer pris-feltene i kundens visningsvaluta (orders.display_currency)
// med regnskapsvalutaen (NOK) i parentes for sporbarhet mot bokføringen.
//
// Vi tester to lag:
//   1. `buildOrderPriceVars` — produserer riktige formaterte strenger
//      gitt en injisert kurs-tabell (ingen DB-treff).
//   2. Mal-interpolering — `interpolateTemplate` mot
//      `order_confirmation`-defaulten gir HTML som inneholder riktig
//      valuta-symbol + NOK-parentes når displayCurrency=EUR, og kun
//      «kr»-format når displayCurrency er null/NOK.

import { test } from "node:test";
import { strict as assert } from "node:assert";
import { buildOrderPriceVars } from "./email";
import { getDefaultTemplate, interpolateTemplate } from "./email-templates-defaults";
import { formatPriceWithBase } from "../shared/lib/money";

const RATES = {
  // 1 NOK = 0.084 EUR (typisk midtkurs)
  "NOK→EUR": 0.084,
};

test("formatPriceWithBase: NOK base + EUR display gir EUR-symbol med NOK i parens", () => {
  const out = formatPriceWithBase({
    amountMinor: 39900, // 399 kr
    baseCurrency: "NOK",
    displayCurrency: "EUR",
    locale: "nb-NO",
    rates: RATES,
  });
  // Skal inneholde EUR-symbol og NOK i parentes
  assert.match(out, /€/, "skal inneholde €-symbol fra Intl.NumberFormat(EUR)");
  assert.match(out, /\(.*kr.*\)/, "skal ha NOK-beløpet i parentes");
});

test("formatPriceWithBase: faller tilbake til base når kurs mangler", () => {
  const out = formatPriceWithBase({
    amountMinor: 39900,
    baseCurrency: "NOK",
    displayCurrency: "USD", // ingen kurs i tabellen
    locale: "nb-NO",
    rates: RATES,
  });
  assert.doesNotMatch(out, /\$/, "ingen $-symbol når kurs mangler");
  assert.match(out, /kr/, "skal vise NOK-symbol");
  assert.doesNotMatch(out, /\(/, "ingen parens når vi faller tilbake");
});

test("formatPriceWithBase: displayCurrency = base gir bare base-format", () => {
  const out = formatPriceWithBase({
    amountMinor: 39900,
    baseCurrency: "NOK",
    displayCurrency: "NOK",
    locale: "nb-NO",
    rates: RATES,
  });
  assert.doesNotMatch(out, /\(/, "ingen parens når display = base");
  assert.match(out, /kr/);
});

test("buildOrderPriceVars: NOK-ordre med EUR display gir formatterte vars", async () => {
  const vars = await buildOrderPriceVars({
    productPrice: 179,
    shippingPrice: 49,
    totalPrice: 399,
    orderCurrency: "NOK",
    displayCurrency: "EUR",
    locale: "nb-NO",
    rates: RATES,
  });
  for (const v of [vars.productPriceFormatted, vars.shippingPriceFormatted, vars.totalPriceFormatted]) {
    assert.match(v, /€/, `«${v}» skal vise EUR-symbol`);
    assert.match(v, /\(.*kr.*\)/, `«${v}» skal ha NOK i parens`);
  }
});

test("buildOrderPriceVars: ingen displayCurrency → kun NOK-format (bakoverkompatibel)", async () => {
  const vars = await buildOrderPriceVars({
    productPrice: 179,
    shippingPrice: 49,
    totalPrice: 399,
    orderCurrency: "NOK",
    displayCurrency: null,
    locale: "nb-NO",
  });
  for (const v of [vars.productPriceFormatted, vars.shippingPriceFormatted, vars.totalPriceFormatted]) {
    assert.match(v, /kr/);
    assert.doesNotMatch(v, /€/);
    assert.doesNotMatch(v, /\(/);
  }
});

test("order_confirmation-malen rendrer EUR-symbol + NOK-parens når displayCurrency=EUR", async () => {
  const tpl = getDefaultTemplate("order_confirmation");
  assert.ok(tpl, "default order_confirmation-mal må eksistere");
  const vars = await buildOrderPriceVars({
    productPrice: 179,
    shippingPrice: 49,
    totalPrice: 399,
    orderCurrency: "NOK",
    displayCurrency: "EUR",
    locale: "nb-NO",
    rates: RATES,
  });
  const html = interpolateTemplate(tpl!.htmlContent, {
    firstName: "Ola",
    orderNumber: "RT-1234",
    productName: "Ditt Produkt",
    productDescription: "Velkomstpakke",
    productPrice: "179",
    shippingPrice: "49",
    totalPrice: "399",
    productPriceFormatted: vars.productPriceFormatted,
    shippingPriceFormatted: vars.shippingPriceFormatted,
    totalPriceFormatted: vars.totalPriceFormatted,
    subscriptionInfo: "",
    minSideUrl: "https://example.com/min-side",
    referralCode: "",
    referralUrl: "https://example.com/verv",
    recommendedProducts: "",
  });
  assert.match(html, /€/, "rendret HTML skal inneholde €-symbol");
  assert.match(html, /\(.*kr.*\)/, "rendret HTML skal ha NOK i parens");
  // Sanity: malen skal ikke lenger ha hardkodet «kr {{productPrice}},-»-mønster
  assert.doesNotMatch(html, /\{\{productPriceFormatted\}\}/, "alle pris-vars skal være interpolert");
});

test("order_confirmation-malen rendrer kun NOK-format når displayCurrency mangler", async () => {
  const tpl = getDefaultTemplate("order_confirmation");
  assert.ok(tpl);
  const vars = await buildOrderPriceVars({
    productPrice: 179,
    shippingPrice: 49,
    totalPrice: 399,
    orderCurrency: "NOK",
    displayCurrency: null,
    locale: "nb-NO",
  });
  const html = interpolateTemplate(tpl!.htmlContent, {
    firstName: "Ola",
    orderNumber: "RT-1234",
    productName: "Ditt Produkt",
    productDescription: "Velkomstpakke",
    productPrice: "179",
    shippingPrice: "49",
    totalPrice: "399",
    productPriceFormatted: vars.productPriceFormatted,
    shippingPriceFormatted: vars.shippingPriceFormatted,
    totalPriceFormatted: vars.totalPriceFormatted,
    subscriptionInfo: "",
    minSideUrl: "https://example.com/min-side",
    referralCode: "",
    referralUrl: "https://example.com/verv",
    recommendedProducts: "",
  });
  assert.match(html, /kr/);
  assert.doesNotMatch(html, /€/);
});
