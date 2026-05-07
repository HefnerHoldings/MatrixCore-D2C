// Task #951 — Verifiserer at order-background-processor leverer riktig
// `displayCurrency` / `displayLocale` / `currencyRates` til e-post-helperen
// basert på `orders.display_currency`. Vi tester den eksporterte helperen
// `resolveConfirmationEmailCurrency` direkte med stubbet `getOrder` og
// `loadRates`, slik at vi slipper å boote hele ordre-prosessoren (som
// drar inn DB, WooCommerce og Resend).

import { test } from "node:test";
import { strict as assert } from "node:assert";
import {
  resolveConfirmationEmailCurrency,
  buildOrderConfirmationEmailParams,
} from "./order-background-processor";
import { buildRatesTable } from "@shared/lib/money";

const RATES = buildRatesTable([
  { baseCurrency: "NOK", quoteCurrency: "EUR", rate: 0.084 },
]);

test("Task #951: EUR-ordre → laster kurser og videreformidler EUR + locale + rates", async () => {
  let loadCalls = 0;
  const result = await resolveConfirmationEmailCurrency("order-1", {
    getOrder: async () => ({ displayCurrency: "EUR", displayLocale: "en-GB" }),
    loadRates: async () => {
      loadCalls += 1;
      return RATES;
    },
  });
  assert.equal(result.displayCurrency, "EUR");
  assert.equal(result.displayLocale, "en-GB");
  assert.deepEqual(result.currencyRates, RATES);
  assert.equal(loadCalls, 1, "skal laste rates én gang for ikke-NOK display-valuta");
});

test("Task #951: ordre uten display_currency → null/null/undefined og laster ikke rates", async () => {
  let loadCalls = 0;
  const result = await resolveConfirmationEmailCurrency("order-2", {
    getOrder: async () => ({ displayCurrency: null, displayLocale: null }),
    loadRates: async () => {
      loadCalls += 1;
      return RATES;
    },
  });
  assert.equal(result.displayCurrency, null);
  assert.equal(result.displayLocale, null);
  assert.equal(result.currencyRates, undefined);
  assert.equal(loadCalls, 0, "skal ikke ringe rates-cache når display_currency er null");
});

test("Task #951: ordre med display_currency=NOK → returnerer NOK uten å laste rates", async () => {
  let loadCalls = 0;
  const result = await resolveConfirmationEmailCurrency("order-3", {
    getOrder: async () => ({ displayCurrency: "NOK", displayLocale: "nb-NO" }),
    loadRates: async () => {
      loadCalls += 1;
      return RATES;
    },
  });
  assert.equal(result.displayCurrency, "NOK");
  assert.equal(result.displayLocale, "nb-NO");
  assert.equal(result.currencyRates, undefined,
    "NOK == base trenger ingen kurs-konvertering — skal ikke laste rates");
  assert.equal(loadCalls, 0);
});

test("Task #951: getOrder kaster → faller tilbake til null/null/undefined (best-effort)", async () => {
  let loadCalls = 0;
  const result = await resolveConfirmationEmailCurrency("order-4", {
    getOrder: async () => {
      throw new Error("DB nede");
    },
    loadRates: async () => {
      loadCalls += 1;
      return RATES;
    },
  });
  assert.equal(result.displayCurrency, null);
  assert.equal(result.displayLocale, null);
  assert.equal(result.currencyRates, undefined);
  assert.equal(loadCalls, 0, "skal ikke laste rates hvis ordre-oppslaget feilet");
});

test("Task #951: loadRates kaster → returnerer EUR + locale uten rates (best-effort)", async () => {
  const result = await resolveConfirmationEmailCurrency("order-5", {
    getOrder: async () => ({ displayCurrency: "EUR", displayLocale: "nb-NO" }),
    loadRates: async () => {
      throw new Error("rates-cache nede");
    },
  });
  // displayCurrency er allerede satt før loadRates kalles, så vi
  // beholder den. currencyRates forblir undefined — og
  // `formatOrderEmailPrice` faller da tilbake til kun NOK-strengen
  // (verifisert i email.order-confirmation.test.ts). Slik unngår vi at
  // en flaky rates-cache krasjer hele bekreftelses-eposten.
  assert.equal(result.displayCurrency, "EUR");
  assert.equal(result.displayLocale, "nb-NO");
  assert.equal(result.currencyRates, undefined);
});

test("Task #951: ordre returnerer null fra storage → null/null/undefined", async () => {
  const result = await resolveConfirmationEmailCurrency("order-missing", {
    getOrder: async () => null,
    loadRates: async () => RATES,
  });
  assert.equal(result.displayCurrency, null);
  assert.equal(result.displayLocale, null);
  assert.equal(result.currencyRates, undefined);
});

// Task #951 — Integrasjons-assertion: verifiserer at param-objektet som
// `sendConfirmationEmailSafe` faktisk passerer til
// `sendOrderConfirmationEmail` inneholder de resolved currency-feltene
// fra `resolveConfirmationEmailCurrency`. `sendConfirmationEmailSafe`
// bygger param-objektet via `buildOrderConfirmationEmailParams` (samme
// kall-path som produksjon), så denne testen følger den ekte wiring-en.

import type { BackgroundOrderContext } from "./order-background-processor";

function makeCtx(overrides: Partial<BackgroundOrderContext> = {}): BackgroundOrderContext {
  return {
    localOrderId: "order-test",
    orderData: {
      firstName: "Ola",
      lastName: "Nordmann",
      address: "Testveien 1",
      zipCode: "0150",
      city: "Oslo",
      email: "kunde@example.com",
      phone: "+4798765432",
    },
    fraudResult: { score: 0, flags: [], shouldHold: false },
    orderValue: 228,
    clientIp: "127.0.0.1",
    clientUa: "test",
    baseUrl: "https://betakaroten.plus",
    subscription: null,
    ...overrides,
  };
}

test("Task #951 (wiring): EUR-ordre → buildOrderConfirmationEmailParams overfører displayCurrency/displayLocale/currencyRates", async () => {
  const resolved = await resolveConfirmationEmailCurrency("order-eur", {
    getOrder: async () => ({ displayCurrency: "EUR", displayLocale: "nb-NO" }),
    loadRates: async () => RATES,
  });
  const params = buildOrderConfirmationEmailParams(makeCtx(), 12345, resolved, {
    referralCode: "OLA-7K2P",
    referralUrl: "https://betakaroten.plus/?ref=OLA-7K2P",
  });
  assert.equal(params.displayCurrency, "EUR");
  assert.equal(params.displayLocale, "nb-NO");
  assert.deepEqual(params.currencyRates, RATES);
  // Sanity: andre felt fra ctx skal også være med.
  assert.equal(params.customerEmail, "kunde@example.com");
  assert.equal(params.orderNumber, "RT-12345");
  assert.equal(params.totalPrice, 228);
  assert.equal(params.referralCode, "OLA-7K2P");
});

test("Task #951 (wiring): legacy ordre uten display_currency → params har null/null/undefined", async () => {
  const resolved = await resolveConfirmationEmailCurrency("order-legacy", {
    getOrder: async () => ({ displayCurrency: null, displayLocale: null }),
    loadRates: async () => RATES,
  });
  const params = buildOrderConfirmationEmailParams(makeCtx(), 12345, resolved, {});
  assert.equal(params.displayCurrency, null);
  assert.equal(params.displayLocale, null);
  assert.equal(params.currencyRates, undefined);
});
