// Task #946 — Sikrer at variabel-substitusjon støtter Norske tegn (ø, æ, å)
// slik at malen `{utløpsdato}` faktisk byttes ut, ikke vises bokstavelig.

import { test } from "node:test";
import assert from "node:assert/strict";
import { renderTemplate, renderTemplateHtml } from "./gift-card-email";

test("renderTemplate: substituerer variabel med norsk tegn (utløpsdato)", () => {
  const out = renderTemplate("Gyldig til {utløpsdato}.", { utløpsdato: "1. juli 2026" });
  assert.equal(out, "Gyldig til 1. juli 2026.");
});

test("renderTemplate: substituerer flere variabler i samme streng", () => {
  const out = renderTemplate(
    "Hei {mottakerNavn}, kort {kortKode} har {saldo} kr igjen ({dagerIgjen} dager til {utløpsdato}).",
    {
      mottakerNavn: "Kari",
      kortKode: "GC-1234",
      saldo: "250,00",
      dagerIgjen: "7",
      utløpsdato: "1. juli 2026",
    },
  );
  assert.equal(
    out,
    "Hei Kari, kort GC-1234 har 250,00 kr igjen (7 dager til 1. juli 2026).",
  );
});

test("renderTemplate: ukjent plassholder beholdes som-er for synlig feilsøking", () => {
  const out = renderTemplate("Ukjent: {finnesIkke}", { kortKode: "X" });
  assert.equal(out, "Ukjent: {finnesIkke}");
});

test("renderTemplate: ASCII-alias utlopsdato fungerer fortsatt parallelt", () => {
  const out = renderTemplate("{utlopsdato} / {utløpsdato}", {
    utlopsdato: "2026-07-01",
    utløpsdato: "1. juli 2026",
  });
  assert.equal(out, "2026-07-01 / 1. juli 2026");
});

test("renderTemplateHtml: escaper HTML i variabel-verdier (ingen XSS)", () => {
  const out = renderTemplateHtml("<p>Hei {mottakerNavn}</p>", {
    mottakerNavn: '<script>alert("xss")</script>',
  });
  assert.equal(
    out,
    "<p>Hei &lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;</p>",
  );
});

test("renderTemplateHtml: bevarer mal-strukturen (admin-kontrollert HTML)", () => {
  const out = renderTemplateHtml(
    '<a href="https://x.example/?k={kortKode}">Bruk koden</a>',
    { kortKode: "GC&1234" },
  );
  assert.equal(
    out,
    '<a href="https://x.example/?k=GC&amp;1234">Bruk koden</a>',
  );
});

test("renderTemplateHtml: escaper apostrof + ampersand i mottakerNavn", () => {
  const out = renderTemplateHtml("<b>{mottakerNavn}</b>", {
    mottakerNavn: "O'Brien & Co",
  });
  assert.equal(out, "<b>O&#39;Brien &amp; Co</b>");
});
