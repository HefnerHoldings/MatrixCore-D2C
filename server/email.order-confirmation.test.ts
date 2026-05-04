import { test } from "node:test";
import { strict as assert } from "node:assert";
import { formatOrderEmailPrice } from "./email";
import { buildRatesTable } from "@shared/lib/money";

// Task #881 — focused tests for ordre-bekreftelses-pris-formattering.
// formatOrderEmailPrice() er hoved-helperen som styrer om e-posten viser
// "€X,XX (kr Y)" eller bare "kr Y". Vi tester de fire viktige
// scenariene:
//   1. Display-valuta == base → kun base-streng.
//   2. NULL display-valuta    → kun base-streng (legacy ordre).
//   3. EUR med kurs           → "€X,XX (kr Y)" — kjernen i Task #881.
//   4. EUR uten kurs          → faller tilbake til kun base (formatPrice
//                              dropper display-valuta hvis kurs mangler).

const BASE_CURRENCY = "NOK";
const BASE_LOCALE = "nb-NO";

const RATES_WITH_EUR = buildRatesTable([
  { baseCurrency: "NOK", quoteCurrency: "EUR", rate: 0.084 },
]);
const RATES_EMPTY = buildRatesTable([]);

test("Task #881: display-valuta == base → kun base-streng", () => {
  const out = formatOrderEmailPrice({
    amountKr: 179,
    baseCurrency: BASE_CURRENCY,
    baseLocale: BASE_LOCALE,
    displayCurrency: "NOK",
    displayLocale: "nb-NO",
    rates: RATES_WITH_EUR,
  });
  assert.equal(out.includes("kr"), true, `forventet base-streng, fikk: ${out}`);
  assert.equal(out.includes("("), false, `skal IKKE ha parantes: ${out}`);
});

test("Task #881: ingen display-valuta (legacy ordre) → kun base-streng", () => {
  const out = formatOrderEmailPrice({
    amountKr: 179,
    baseCurrency: BASE_CURRENCY,
    baseLocale: BASE_LOCALE,
    displayCurrency: null,
    displayLocale: null,
    rates: RATES_WITH_EUR,
  });
  assert.equal(out.includes("kr"), true, `forventet base-streng, fikk: ${out}`);
  assert.equal(out.includes("("), false, `skal IKKE ha parantes: ${out}`);
});

test("Task #881: EUR med kurs → '€X,XX (kr Y)'", () => {
  const out = formatOrderEmailPrice({
    amountKr: 179,
    baseCurrency: BASE_CURRENCY,
    baseLocale: BASE_LOCALE,
    displayCurrency: "EUR",
    displayLocale: "nb-NO",
    rates: RATES_WITH_EUR,
  });
  // Verifiser at både EUR-symbolet og NOK-strengen er med, og at
  // base-prisen er i parantes.
  assert.equal(out.includes("€") || out.toUpperCase().includes("EUR"), true,
    `forventet EUR-label, fikk: ${out}`);
  assert.equal(out.includes("kr"), true,
    `forventet NOK-label i parantes, fikk: ${out}`);
  assert.match(out, /\(.*kr.*\)/,
    `forventet '... (kr Y)' format, fikk: ${out}`);
});

test("Task #881: EUR uten kurs-tabell → faller tilbake til kun base", () => {
  const out = formatOrderEmailPrice({
    amountKr: 179,
    baseCurrency: BASE_CURRENCY,
    baseLocale: BASE_LOCALE,
    displayCurrency: "EUR",
    displayLocale: "nb-NO",
    rates: RATES_EMPTY,
  });
  // formatPrice() dropper display-valuta når konvertering feiler, og
  // helperen vår dedupliserer like labels — så vi får kun base-strengen.
  assert.equal(out.includes("kr"), true, `forventet base-streng, fikk: ${out}`);
  assert.equal(out.includes("("), false,
    `skal IKKE duplisere base-streng i parantes: ${out}`);
});

test("Task #881: en-GB locale påvirker tall-format", () => {
  const outNb = formatOrderEmailPrice({
    amountKr: 1234,
    baseCurrency: BASE_CURRENCY,
    baseLocale: BASE_LOCALE,
    displayCurrency: "EUR",
    displayLocale: "nb-NO",
    rates: RATES_WITH_EUR,
  });
  const outEn = formatOrderEmailPrice({
    amountKr: 1234,
    baseCurrency: BASE_CURRENCY,
    baseLocale: BASE_LOCALE,
    displayCurrency: "EUR",
    displayLocale: "en-GB",
    rates: RATES_WITH_EUR,
  });
  // Begge skal inneholde EUR-pris + base-pris i parantes; locale styrer
  // bare tall-formattet, ikke selve strukturen.
  assert.match(outNb, /\(.*kr.*\)/);
  assert.match(outEn, /\(.*kr.*\)/);
  // Strengene skal være forskjellige siden locale-formatet er ulikt
  // (komma vs punktum, plassering av symbol), bortsett fra base-delen.
  assert.notEqual(outNb, outEn, "locale skal påvirke EUR-format");
});
