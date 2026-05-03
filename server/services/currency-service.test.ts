// Task #821 — Enhetstester for valuta-tjenesten og money-helperen.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseEcbXml } from "./currency-service";
import { formatPrice, convertMinor, buildRatesTable, getRate } from "../../shared/lib/money";

describe("parseEcbXml", () => {
  it("plukker ut dato og kurser fra ECB-feed-formatet", () => {
    const xml = `
      <Cube>
        <Cube time='2026-05-02'>
          <Cube currency='USD' rate='1.0823'/>
          <Cube currency='NOK' rate='11.5500'/>
          <Cube currency='SEK' rate='11.6420'/>
          <Cube currency='DKK' rate='7.4598'/>
        </Cube>
      </Cube>`;
    const result = parseEcbXml(xml)!;
    assert.equal(result.date, "2026-05-02");
    assert.equal(result.rates.EUR, 1);
    assert.equal(result.rates.USD, 1.0823);
    assert.equal(result.rates.NOK, 11.55);
  });

  it("returnerer null når feeden mangler dato", () => {
    assert.equal(parseEcbXml("<Cube></Cube>"), null);
  });
});

describe("money helpers", () => {
  const rates = buildRatesTable([
    { baseCurrency: "NOK", quoteCurrency: "EUR", rate: "0.085" },
    { baseCurrency: "EUR", quoteCurrency: "USD", rate: "1.08" },
  ]);

  it("getRate finner direkte og inverse kvoter", () => {
    assert.equal(getRate(rates, "NOK", "EUR"), 0.085);
    // inverse
    const inverse = getRate(rates, "EUR", "NOK");
    assert.ok(inverse && Math.abs(inverse - 1 / 0.085) < 1e-9);
    assert.equal(getRate(rates, "NOK", "JPY"), null);
  });

  it("convertMinor runder til nærmeste minor unit", () => {
    // 12345 NOK-øre × 0.085 = 1049.325 → 1049 cent EUR
    assert.equal(convertMinor({ amountMinor: 12345, fromCurrency: "NOK", toCurrency: "EUR", rates }), 1049);
  });

  it("formatPrice viser i valutaen kunden velger og faller tilbake ved manglende kurs", () => {
    // 1_990_000 minor NOK = 19 900 kr.
    const a = formatPrice({ amountMinor: 1_990_000, currency: "NOK", locale: "nb-NO" });
    assert.match(a, /19[\s\u00A0]?900/);
    const b = formatPrice({ amountMinor: 1_990_000, currency: "NOK", locale: "nb-NO", displayCurrency: "EUR", rates });
    // 19 900 NOK × 0.085 ≈ 1 691 EUR.
    assert.ok(/1[\s\u00A0]?6\d\d|1[\s\u00A0]?69\d/.test(b), `forventet EUR-format ~1690, fikk: ${b}`);
    // Manglende kurs → fall tilbake til original NOK-streng.
    const c = formatPrice({ amountMinor: 1_990_000, currency: "NOK", locale: "nb-NO", displayCurrency: "JPY", rates });
    assert.match(c, /19[\s\u00A0]?900/);
  });
});
