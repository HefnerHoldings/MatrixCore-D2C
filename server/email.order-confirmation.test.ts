import { test, beforeEach, afterEach } from "node:test";
import { strict as assert } from "node:assert";
import { formatOrderEmailPrice, sendOrderConfirmationEmail } from "./email";
import { buildRatesTable } from "@shared/lib/money";
import { storage } from "./storage";
import type { CommunicationLog } from "@shared/schema";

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

// Task #951 — Integrasjonstester som verifiserer at sendOrderConfirmationEmail
// faktisk rendrer riktig pris-streng inn i HTML/subject som sendes til
// Resend, for de fire valuta-scenariene i task-spec-en. Vi mocker
// fetch globalt slik at verken Replit-connector-oppslaget eller selve
// Resend-API-kallet treffer nettet — i stedet fanger vi sent body
// og asserterer på det.

const sentEmails: Array<{ subject: string; html: string; to: string }> = [];
let originalFetch: typeof fetch | undefined;
const originalEnv: Record<string, string | undefined> = {};
let originalGetTpl: typeof storage.getEmailTemplateByType | undefined;
let originalCreateCommLog: typeof storage.createCommunicationLog | undefined;

function setupResendFetchMock() {
  // Tving frem default-templaten ved å stubbe DB-overstyringen — ellers
  // kan en admin-customized order_confirmation-mal i test-DB-en bruke
  // gamle "kr {{productPrice}},-"-felter og maskere våre Formatted-vars.
  originalGetTpl = storage.getEmailTemplateByType;
  storage.getEmailTemplateByType = async (_type: string) => undefined;
  // Hopper over communication-log-skriving til DB — vi tester e-post-
  // rendering, ikke logg-tabellen. Returnerer en minimal stub som
  // tilfredsstiller CommunicationLog-typen.
  originalCreateCommLog = storage.createCommunicationLog;
  storage.createCommunicationLog = async (data) => ({
    id: "test-log-id",
    channel: data.channel,
    type: data.type,
    direction: data.direction ?? "outbound",
    recipientAddress: data.recipientAddress,
    recipientName: data.recipientName ?? null,
    senderAddress: data.senderAddress ?? null,
    subject: data.subject ?? null,
    htmlContent: data.htmlContent ?? null,
    textContent: data.textContent ?? null,
    status: data.status ?? "sent",
    errorMessage: data.errorMessage ?? null,
    relatedEntityType: data.relatedEntityType ?? null,
    relatedEntityId: data.relatedEntityId ?? null,
    metadata: data.metadata ?? null,
    createdAt: new Date(),
  } as CommunicationLog);
  originalEnv.REPLIT_CONNECTORS_HOSTNAME = process.env.REPLIT_CONNECTORS_HOSTNAME;
  originalEnv.REPL_IDENTITY = process.env.REPL_IDENTITY;
  originalEnv.BLOCK_OUTBOUND_COMMS = process.env.BLOCK_OUTBOUND_COMMS;
  process.env.REPLIT_CONNECTORS_HOSTNAME = "connectors.test.invalid";
  process.env.REPL_IDENTITY = "test-token";
  delete process.env.BLOCK_OUTBOUND_COMMS;
  originalFetch = globalThis.fetch;
  const mockFetch: typeof fetch = async (input, init) => {
    const url = typeof input === "string"
      ? input
      : input instanceof URL
        ? input.toString()
        : input.url;
    if (url.includes("connectors.test.invalid")) {
      return new Response(JSON.stringify({
        items: [{ settings: { api_key: "re_test_123", from_email: "Ditt Produkt <test@example.com>" } }],
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (url.includes("api.resend.com") || url.includes("resend.com/emails")) {
      const rawBody = init?.body;
      const bodyStr = typeof rawBody === "string" ? rawBody : "{}";
      const body = JSON.parse(bodyStr) as { subject?: string; html?: string; to?: string | string[] };
      const to = Array.isArray(body.to) ? body.to[0] ?? "" : body.to ?? "";
      sentEmails.push({ subject: body.subject ?? "", html: body.html ?? "", to });
      return new Response(JSON.stringify({ id: "msg_test_" + sentEmails.length }), {
        status: 200, headers: { "Content-Type": "application/json" },
      });
    }
    if (originalFetch) return originalFetch(input, init);
    throw new Error("unexpected fetch in test: " + url);
  };
  globalThis.fetch = mockFetch;
}

function restoreResendFetchMock() {
  if (originalFetch) globalThis.fetch = originalFetch;
  for (const k of ["REPLIT_CONNECTORS_HOSTNAME", "REPL_IDENTITY", "BLOCK_OUTBOUND_COMMS"] as const) {
    if (originalEnv[k] === undefined) delete process.env[k];
    else process.env[k] = originalEnv[k];
  }
  if (originalGetTpl) storage.getEmailTemplateByType = originalGetTpl;
  if (originalCreateCommLog) storage.createCommunicationLog = originalCreateCommLog;
  sentEmails.length = 0;
}

beforeEach(() => setupResendFetchMock());
afterEach(() => restoreResendFetchMock());

const ORDER_BASE = {
  customerEmail: "kunde@example.com",
  firstName: "Ola",
  orderNumber: "RT-1234",
  productName: "Ditt Produkt",
  productDescription: "Velkomstpakke",
  productPrice: 179,
  shippingPrice: 49,
  totalPrice: 228,
};

test("Task #951: sendOrderConfirmationEmail med EUR + kurs → HTML inneholder '€' og '(...kr...)'", async () => {
  const ok = await sendOrderConfirmationEmail({
    ...ORDER_BASE,
    displayCurrency: "EUR",
    displayLocale: "nb-NO",
    currencyRates: RATES_WITH_EUR,
  });
  assert.equal(ok, true, "send skal returnere true");
  assert.equal(sentEmails.length, 1);
  const { html } = sentEmails[0];
  assert.match(html, /€|EUR/i, "HTML skal inneholde EUR-symbol/-kode");
  assert.match(html, /\(.*kr.*\)/, "HTML skal vise NOK i parens for sporbarhet");
});

test("Task #951: sendOrderConfirmationEmail uten displayCurrency → kun NOK i HTML", async () => {
  const ok = await sendOrderConfirmationEmail({
    ...ORDER_BASE,
    displayCurrency: null,
    displayLocale: null,
  });
  assert.equal(ok, true);
  assert.equal(sentEmails.length, 1);
  const { html } = sentEmails[0];
  assert.match(html, /kr/, "HTML skal vise NOK-format");
  assert.doesNotMatch(html, /€/, "HTML skal ikke inneholde EUR-symbol");
});

test("Task #951: sendOrderConfirmationEmail med EUR uten kurs → fall-back til kun NOK", async () => {
  const ok = await sendOrderConfirmationEmail({
    ...ORDER_BASE,
    displayCurrency: "EUR",
    displayLocale: "nb-NO",
    currencyRates: RATES_EMPTY,
  });
  assert.equal(ok, true);
  assert.equal(sentEmails.length, 1);
  const { html } = sentEmails[0];
  assert.match(html, /kr/, "skal vise NOK-format");
  assert.doesNotMatch(html, /€/, "uten kurs skal vi IKKE rendre EUR-symbol");
  // Skal heller ikke duplisere NOK-strengen i parens når display==base
  // etter fallback.
  assert.doesNotMatch(html, /\(\s*kr[^)]+\)/, "ingen tom NOK-i-NOK-parens");
});

test("Task #951: sendOrderConfirmationEmail med EUR + en-GB locale → engelsk tall-format i HTML", async () => {
  const ok = await sendOrderConfirmationEmail({
    ...ORDER_BASE,
    displayCurrency: "EUR",
    displayLocale: "en-GB",
    currencyRates: RATES_WITH_EUR,
  });
  assert.equal(ok, true);
  assert.equal(sentEmails.length, 1);
  const { html } = sentEmails[0];
  // en-GB bruker komma som tusenskille og punktum som desimalskille
  // (motsatt av nb-NO). EUR-strengen skal være tilstede med NOK i parens.
  assert.match(html, /€|EUR/i);
  assert.match(html, /\(.*kr.*\)/);
});

test("Task #951: subject + mottaker er korrekt uavhengig av valuta", async () => {
  const ok = await sendOrderConfirmationEmail({
    ...ORDER_BASE,
    displayCurrency: "EUR",
    displayLocale: "nb-NO",
    currencyRates: RATES_WITH_EUR,
  });
  assert.equal(ok, true);
  assert.equal(sentEmails.length, 1);
  assert.equal(sentEmails[0].to, "kunde@example.com");
  // Default-templaten interpolerer fornavnet inn i subject.
  assert.match(sentEmails[0].subject, /Ola/);
});
