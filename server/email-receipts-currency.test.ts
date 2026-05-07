// Task #935 — Snapshot/inline-tester for at refusjons-, angrerett- og
// faktura-utstedt-e-postene rendrer beløpene i kundens visningsvaluta
// (orders.display_currency) med regnskapsvalutaen (NOK) i parens.
//
// Vi tester to lag (samme mønster som task #895):
//   1. `buildSingleAmountVar` — produserer riktige formaterte strenger
//      gitt en injisert kurs-tabell (ingen DB-treff).
//   2. Mal-interpolering — `interpolateTemplate` mot
//      `refund_receipt`/`withdrawal_approved`/`invoice_issued`-defaults
//      gir HTML som inneholder riktig valuta-symbol + NOK-parens når
//      displayCurrency=EUR, og kun «kr»-format når displayCurrency er
//      null/NOK.

import { test } from "node:test";
import { strict as assert } from "node:assert";
import { buildSingleAmountVar } from "./email";
import { getDefaultTemplate, interpolateTemplate } from "./email-templates-defaults";

const RATES = {
  // 1 NOK = 0.084 EUR (typisk midtkurs)
  "NOK→EUR": 0.084,
};

test("buildSingleAmountVar: NOK base + EUR display gir EUR-symbol med NOK i parens", async () => {
  const out = await buildSingleAmountVar({
    amountMinor: 39900, // 399 kr i øre
    orderCurrency: "NOK",
    displayCurrency: "EUR",
    locale: "nb-NO",
    rates: RATES,
  });
  assert.match(out, /€/, "skal inneholde €-symbol");
  assert.match(out, /\(.*kr.*\)/, "skal ha NOK-beløp i parens");
});

test("buildSingleAmountVar: ingen displayCurrency → kun NOK-format (bakoverkompatibel)", async () => {
  const out = await buildSingleAmountVar({
    amountMinor: 39900,
    orderCurrency: "NOK",
    displayCurrency: null,
    locale: "nb-NO",
  });
  assert.match(out, /kr/);
  assert.doesNotMatch(out, /€/);
  assert.doesNotMatch(out, /\(/);
});

test("refund_receipt-malen rendrer EUR-symbol + NOK-parens når displayCurrency=EUR", async () => {
  const tpl = getDefaultTemplate("refund_receipt");
  assert.ok(tpl, "default refund_receipt-mal må eksistere");
  const refundAmountFormatted = await buildSingleAmountVar({
    amountMinor: 39900,
    orderCurrency: "NOK",
    displayCurrency: "EUR",
    locale: "nb-NO",
    rates: RATES,
  });
  const html = interpolateTemplate(tpl!.htmlContent, {
    firstName: "Ola",
    orderNumber: "RT-1234",
    refundAmount: "399,00",
    refundAmountFormatted,
    refundReference: "REF-2026-000123",
    minSideUrl: "https://example.com/min-side",
  });
  assert.match(html, /€/, "rendret HTML skal inneholde €-symbol");
  assert.match(html, /\(.*kr.*\)/, "rendret HTML skal ha NOK i parens");
  assert.doesNotMatch(html, /\{\{refundAmountFormatted\}\}/, "alle pris-vars skal være interpolert");
});

test("refund_receipt-malen rendrer kun NOK-format når displayCurrency mangler", async () => {
  const tpl = getDefaultTemplate("refund_receipt");
  assert.ok(tpl);
  const refundAmountFormatted = await buildSingleAmountVar({
    amountMinor: 39900,
    orderCurrency: "NOK",
    displayCurrency: null,
    locale: "nb-NO",
  });
  const html = interpolateTemplate(tpl!.htmlContent, {
    firstName: "Ola",
    orderNumber: "RT-1234",
    refundAmount: "399,00",
    refundAmountFormatted,
    refundReference: "REF-2026-000123",
    minSideUrl: "https://example.com/min-side",
  });
  assert.match(html, /kr/);
  assert.doesNotMatch(html, /€/);
});

test("withdrawal_approved-malen rendrer EUR-symbol + NOK-parens når displayCurrency=EUR", async () => {
  const tpl = getDefaultTemplate("withdrawal_approved");
  assert.ok(tpl, "default withdrawal_approved-mal må eksistere");
  const refundAmountFormatted = await buildSingleAmountVar({
    amountMinor: 39900,
    orderCurrency: "NOK",
    displayCurrency: "EUR",
    locale: "nb-NO",
    rates: RATES,
  });
  const html = interpolateTemplate(tpl!.htmlContent, {
    firstName: "Ola",
    orderNumber: "RT-1234",
    refundAmount: "399,00",
    refundAmountFormatted,
    minSideUrl: "https://example.com/min-side",
  });
  assert.match(html, /€/);
  assert.match(html, /\(.*kr.*\)/);
  assert.doesNotMatch(html, /\{\{refundAmountFormatted\}\}/);
});

test("invoice_issued-malen rendrer EUR-symbol + NOK-parens når displayCurrency=EUR", async () => {
  const tpl = getDefaultTemplate("invoice_issued");
  assert.ok(tpl, "default invoice_issued-mal må eksistere");
  const invoiceTotalFormatted = await buildSingleAmountVar({
    amountMinor: 39900,
    orderCurrency: "NOK",
    displayCurrency: "EUR",
    locale: "nb-NO",
    rates: RATES,
  });
  const html = interpolateTemplate(tpl!.htmlContent, {
    firstName: "Ola",
    invoiceNumber: "F-2026-000123",
    invoiceTotal: "399,00",
    invoiceTotalFormatted,
    dueDate: "20. mai 2026",
    kid: "1234567890",
    accountNumber: "1503 12 34567",
    supportEmail: "support@vitapura.com",
    minSideUrl: "https://example.com/min-side",
  });
  assert.match(html, /€/);
  assert.match(html, /\(.*kr.*\)/);
  assert.doesNotMatch(html, /\{\{invoiceTotalFormatted\}\}/);
  // Sanity: gamle hardkodede «kr {{invoiceTotal}}»-mønsteret skal ikke
  // lenger være i defaultmalen.
  assert.doesNotMatch(html, /kr\s+399,00\s*<\/strong>/, "skal bruke {{invoiceTotalFormatted}}, ikke gammelt kr-prefiks");
});

test("inkasso_notice-malen rendrer EUR-symbol + NOK-parens når displayCurrency=EUR (Task #992)", async () => {
  const tpl = getDefaultTemplate("inkasso_notice");
  assert.ok(tpl, "default inkasso_notice-mal må eksistere");
  const invoiceTotalFormatted = await buildSingleAmountVar({
    amountMinor: 64400,
    orderCurrency: "NOK",
    displayCurrency: "EUR",
    locale: "nb-NO",
    rates: RATES,
  });
  const html = interpolateTemplate(tpl!.htmlContent, {
    firstName: "Ola",
    invoiceNumber: "F-2026-000123",
    invoiceTotal: "644,00",
    invoiceTotalFormatted,
    dueDate: "20. april 2026",
    noticeDeadline: "19. mai 2026",
    kid: "1234567890",
    accountNumber: "1503 12 34567",
    supportEmail: "support@vitapura.com",
    minSideUrl: "https://example.com/min-side",
    invoicePdfUrl: "",
    invoicePdfDownloadBlock: "",
  });
  assert.match(html, /€/, "rendret HTML skal inneholde €-symbol");
  assert.match(html, /\(.*kr.*\)/, "rendret HTML skal ha NOK i parens");
  assert.doesNotMatch(html, /\{\{invoiceTotalFormatted\}\}/);
});

test("invoice_issued-malen rendrer kun NOK-format når displayCurrency mangler", async () => {
  const tpl = getDefaultTemplate("invoice_issued");
  assert.ok(tpl);
  const invoiceTotalFormatted = await buildSingleAmountVar({
    amountMinor: 39900,
    orderCurrency: "NOK",
    displayCurrency: null,
    locale: "nb-NO",
  });
  const html = interpolateTemplate(tpl!.htmlContent, {
    firstName: "Ola",
    invoiceNumber: "F-2026-000123",
    invoiceTotal: "399,00",
    invoiceTotalFormatted,
    dueDate: "20. mai 2026",
    kid: "1234567890",
    accountNumber: "1503 12 34567",
    supportEmail: "support@vitapura.com",
    minSideUrl: "https://example.com/min-side",
  });
  assert.match(html, /kr/);
  assert.doesNotMatch(html, /€/);
});

// Task #950 — betalings-påminnelse (`reminder_1`) skal følge samme
// valuta-mønster som ordrekvitteringen. Verifiserer at default-malen
// rendrer EUR-symbol + NOK i parens når `displayCurrency=EUR`, og
// faller tilbake til ren NOK-format når visningsvaluta mangler.
test("reminder_1-malen rendrer EUR-symbol + NOK-parens når displayCurrency=EUR", async () => {
  const tpl = getDefaultTemplate("reminder_1");
  assert.ok(tpl, "default reminder_1-mal må eksistere");
  const invoiceTotalFormatted = await buildSingleAmountVar({
    amountMinor: 39900,
    orderCurrency: "NOK",
    displayCurrency: "EUR",
    locale: "nb-NO",
    rates: RATES,
  });
  const html = interpolateTemplate(tpl!.htmlContent, {
    firstName: "Ola",
    invoiceNumber: "F-2026-000123",
    invoiceTotalFormatted,
    dueDate: "20. april 2026",
    kid: "1234567890",
    accountNumber: "1503 12 34567",
    supportEmail: "support@vitapura.com",
    minSideUrl: "https://example.com/min-side",
    invoicePdfUrl: "",
    invoicePdfDownloadBlock: "",
  });
  assert.match(html, /€/, "rendret HTML skal inneholde €-symbol");
  assert.match(html, /\(.*kr.*\)/, "rendret HTML skal ha NOK i parens");
  assert.doesNotMatch(html, /\{\{invoiceTotalFormatted\}\}/);
});

test("reminder_1-malen rendrer kun NOK-format når displayCurrency mangler", async () => {
  const tpl = getDefaultTemplate("reminder_1");
  assert.ok(tpl);
  const invoiceTotalFormatted = await buildSingleAmountVar({
    amountMinor: 39900,
    orderCurrency: "NOK",
    displayCurrency: null,
    locale: "nb-NO",
  });
  const html = interpolateTemplate(tpl!.htmlContent, {
    firstName: "Ola",
    invoiceNumber: "F-2026-000123",
    invoiceTotalFormatted,
    dueDate: "20. april 2026",
    kid: "1234567890",
    accountNumber: "1503 12 34567",
    supportEmail: "support@vitapura.com",
    minSideUrl: "https://example.com/min-side",
    invoicePdfUrl: "",
    invoicePdfDownloadBlock: "",
  });
  assert.match(html, /kr/);
  assert.doesNotMatch(html, /€/);
});
