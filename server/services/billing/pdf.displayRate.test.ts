// Task #1716 — Tester for kurs-arkivlinjen i `generateInvoicePdf`
// (Task #1601). Verifiserer at "Kurs:"-linjen rendres med riktig
// faktor (4 desimaler), effective_date og kilde, at fallback-teksten
// brukes når isExactDate=false, og at linjen ikke rendres når
// `displayRate` er null.
//
// Strategi: vi spy-er på `PDFDocument.prototype.text` (pdfkit) og
// samler alle text-kall til én streng. Det gir oss direkte innsyn i
// hva som faktisk rendres, uten å måtte parse selve PDF-bytene
// (PDFKit bruker komprimerte streams by default).

import { test } from "node:test";
import { strict as assert } from "node:assert";
import PDFDocument from "pdfkit";
import { generateInvoicePdf, type InvoicePdfInput } from "./pdf";
import type { CompanyProfile, Invoice } from "@shared/schema";

const NOW = new Date("2026-04-15T10:00:00.000Z");

function baseCompany(): CompanyProfile {
  return {
    id: "company-test",
    name: "Ditt Produkt AS",
    legalName: "Ditt Produkt AS",
    orgNumber: "123456789",
    vatNumber: null,
    vatRegistered: true,
    address: "Storgata 1",
    postalCode: "0150",
    city: "Oslo",
    country: "NO",
    phone: "+4712345678",
    email: "post@royaltan.no",
    bankAccount: "12345678901",
    iban: null,
    bic: null,
    isDefault: true,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function baseInvoice(): Invoice {
  // Bare felt som faktisk leses i pdf.ts trenger å være riktige —
  // resten castes for å unngå å duplisere hele Invoice-typen.
  return {
    currency: "NOK",
  } as Invoice;
}

function baseInput(
  overrides: Partial<InvoicePdfInput> = {},
): InvoicePdfInput {
  return {
    invoice: baseInvoice(),
    invoiceNumber: "2026-0001",
    kid: "12345678901",
    vatBreakdown: [{ rate: 25, base: 80000, vat: 20000 }],
    totalIncVat: 100000,
    freeTextNote: "",
    dueAt: new Date("2026-04-29T00:00:00.000Z"),
    issuedAt: NOW,
    company: baseCompany(),
    customer: {
      name: "Ola Nordmann",
      address: "Kundegata 2",
      zipCode: "0151",
      city: "Oslo",
      country: "NO",
      email: "ola@example.com",
    },
    lines: [
      { description: "Ditt Produkt abonnement", qty: 1, unitPrice: 80000, vatRate: 25, sum: 100000 },
    ],
    ...overrides,
  };
}

// Samler all tekst som rendres via doc.text(...) i én streng.
// PDFKit kan kjede kall (.text(a).text(b)), så vi må wrappe instans-
// metoden i tillegg til prototype-spien (text() er definert på selve
// instansen via mixin).
function captureRenderedText(): { read: () => string; restore: () => void } {
  const original = (PDFDocument.prototype as { text: unknown }).text as
    (this: PDFDocument, ...args: unknown[]) => PDFDocument;
  const collected: string[] = [];
  (PDFDocument.prototype as { text: unknown }).text = function patched(
    this: PDFDocument,
    ...args: unknown[]
  ): PDFDocument {
    if (typeof args[0] === "string") collected.push(args[0]);
    else if (args[0] != null) collected.push(String(args[0]));
    return original.apply(this, args);
  };
  return {
    read: () => collected.join("\n"),
    restore: () => {
      (PDFDocument.prototype as { text: unknown }).text = original;
    },
  };
}

test("generateInvoicePdf: rendrer Kurs-linje med eksakt rate, dato og kilde når displayRate er satt", async () => {
  const cap = captureRenderedText();
  try {
    await generateInvoicePdf(baseInput({
      displayCurrency: "EUR",
      displayRate: {
        base: "NOK",
        quote: "EUR",
        rate: "0.0875321",
        effectiveDate: "2026-04-15",
        source: "norges-bank",
        isExactDate: true,
        orderDate: "2026-04-15",
      },
    }));
  } finally {
    cap.restore();
  }
  const text = cap.read();
  // Faktor avrundes til 4 desimaler i pdf.ts (rateNum.toFixed(4)).
  assert.match(text, /Kurs: 1 NOK = 0\.0875 EUR/);
  // Effective_date + kilde skal komme på samme linje, separert med " · ".
  assert.match(text, /2026-04-15 · norges-bank/);
  // Eksakt-dato-casen skal IKKE inneholde fallback-formuleringen.
  assert.doesNotMatch(text, /nærmeste tidligere/);
  assert.doesNotMatch(text, /ingen kurs registrert/);
});

test("generateInvoicePdf: bruker fallback-tekst når isExactDate=false", async () => {
  const cap = captureRenderedText();
  try {
    await generateInvoicePdf(baseInput({
      displayCurrency: "USD",
      displayRate: {
        base: "NOK",
        quote: "USD",
        rate: "0.094000",
        effectiveDate: "2026-04-12",
        source: "ecb",
        isExactDate: false,
        orderDate: "2026-04-15",
      },
    }));
  } finally {
    cap.restore();
  }
  const text = cap.read();
  assert.match(text, /Kurs: 1 NOK = 0\.0940 USD/);
  assert.match(text, /nærmeste tidligere 2026-04-12 · ecb/);
  assert.match(text, /\(ingen kurs registrert 2026-04-15\)/);
});

test("generateInvoicePdf: rendrer ikke Kurs-linje når displayRate er null", async () => {
  const cap = captureRenderedText();
  try {
    await generateInvoicePdf(baseInput({
      displayCurrency: "EUR",
      displayRate: null,
    }));
  } finally {
    cap.restore();
  }
  const text = cap.read();
  assert.doesNotMatch(text, /^Kurs:/m);
  assert.doesNotMatch(text, /Kurs: 1 /);
});

test("generateInvoicePdf: rendrer ikke Kurs-linje når displayRate er utelatt", async () => {
  const cap = captureRenderedText();
  try {
    await generateInvoicePdf(baseInput());
  } finally {
    cap.restore();
  }
  const text = cap.read();
  assert.doesNotMatch(text, /Kurs: 1 /);
});

test("generateInvoicePdf: bevarer ikke-numerisk rate som-er hvis Number(rate) ikke er endelig", async () => {
  // Defensiv path i pdf.ts: hvis rate ikke kan parses til et tall,
  // skal vi falle tilbake til original-strengen — ellers vil vi
  // sende "NaN" inn i PDF-en for revisor.
  const cap = captureRenderedText();
  try {
    await generateInvoicePdf(baseInput({
      displayCurrency: "EUR",
      displayRate: {
        base: "NOK",
        quote: "EUR",
        rate: "ikke-et-tall",
        effectiveDate: "2026-04-15",
        source: "manual",
        isExactDate: true,
        orderDate: "2026-04-15",
      },
    }));
  } finally {
    cap.restore();
  }
  const text = cap.read();
  assert.match(text, /Kurs: 1 NOK = ikke-et-tall EUR/);
  assert.doesNotMatch(text, /NaN/);
});
