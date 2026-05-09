// Task #1863 — tester for sentral valuta-formatter (øre→kroner, multi-currency).
import { describe, it, expect } from "vitest";
import { formatCurrency } from "@/hooks/useAdminApi";

const stripNbsp = (s: string) => s.replace(/\u00a0/g, " ");

describe("formatCurrency", () => {
  it("konverterer ØRE → kroner (189000 øre = 1 890,00 kr)", () => {
    const out = stripNbsp(formatCurrency(189000, "NOK"));
    expect(out).toContain("1 890");
    expect(out).toMatch(/[,.]00/);
    expect(out.toLowerCase()).toMatch(/kr|nok/);
  });

  it("defaulter til NOK når currency mangler", () => {
    const out = stripNbsp(formatCurrency(48900));
    expect(out).toContain("489,00");
    expect(out.toLowerCase()).toMatch(/kr|nok/);
  });

  it("respekterer currency-parameteren (EUR/USD)", () => {
    const eur = stripNbsp(formatCurrency(48900, "EUR"));
    expect(eur).toMatch(/€|EUR/);
    expect(eur).toContain("489,00");

    const usd = stripNbsp(formatCurrency(48900, "USD"));
    expect(usd).toMatch(/\$|USD/);
    expect(usd).toContain("489,00");
  });

  it("returnerer '—' for null/undefined/NaN (ikke '0' eller 'NaN kr')", () => {
    expect(formatCurrency(null)).toBe("—");
    expect(formatCurrency(undefined)).toBe("—");
    expect(formatCurrency(Number.NaN)).toBe("—");
    expect(formatCurrency(Number.POSITIVE_INFINITY)).toBe("—");
  });

  it("bevarer brøk-øre (19999 øre → 199,99 kr, ikke 200)", () => {
    const out = stripNbsp(formatCurrency(19999, "NOK"));
    expect(out).toContain("199,99");
    expect(out).not.toMatch(/^200\b/);
  });

  it("faller tilbake til NOK-stil med kode-suffiks for ukjent valuta-kode", () => {
    const out = stripNbsp(formatCurrency(10000, "ZZZ"));
    expect(out).toContain("100,00");
    expect(out).toContain("ZZZ");
  });

  it("bruker nb-NO-format (mellomrom som tusenskille, komma som desimal)", () => {
    const out = stripNbsp(formatCurrency(123456789, "NOK"));
    // 1 234 567,89 kr — sjekk komma-desimal og mellomrom-tusenskille
    expect(out).toMatch(/1\s234\s567,89/);
  });

  it("integrasjons-stil: speiler Ordre.tsx-bruken (formatCurrency(orderValue, displayCurrency ?? currency))", () => {
    type AdminOrderRowLite = {
      orderValue: number;
      currency: string | null;
      displayCurrency: string | null;
    };
    const renderBelop = (o: AdminOrderRowLite) =>
      stripNbsp(formatCurrency(o.orderValue, o.displayCurrency ?? o.currency));

    const nok: AdminOrderRowLite = { orderValue: 189000, currency: "NOK", displayCurrency: null };
    const sek: AdminOrderRowLite = { orderValue: 189000, currency: "NOK", displayCurrency: "SEK" };
    const eur: AdminOrderRowLite = { orderValue: 50000, currency: "EUR", displayCurrency: "EUR" };
    const ukjent: AdminOrderRowLite = { orderValue: 100000, currency: null, displayCurrency: null };

    expect(renderBelop(nok)).toMatch(/1 890,00.*kr/);
    // NOK-ordre presentert i SEK i kassen → må vise SEK, ikke NOK
    expect(renderBelop(sek)).toMatch(/SEK|kr/i);
    expect(renderBelop(sek)).toContain("1 890,00");
    expect(renderBelop(eur)).toMatch(/€|EUR/);
    expect(renderBelop(eur)).toContain("500,00");
    // Mangler valuta → faller tilbake til NOK
    expect(renderBelop(ukjent)).toMatch(/1 000,00.*kr/);
  });

  it("snapshot — referanse-utdata for typiske beløp", () => {
    const cases = {
      "189000 NOK": stripNbsp(formatCurrency(189000, "NOK")),
      "0 NOK": stripNbsp(formatCurrency(0, "NOK")),
      "1 NOK": stripNbsp(formatCurrency(1, "NOK")),
      "999900 NOK": stripNbsp(formatCurrency(999900, "NOK")),
      "null": formatCurrency(null),
      "undefined": formatCurrency(undefined),
    };
    expect(cases).toMatchInlineSnapshot(`
      {
        "0 NOK": "0,00 kr",
        "1 NOK": "0,01 kr",
        "189000 NOK": "1 890,00 kr",
        "999900 NOK": "9 999,00 kr",
        "null": "—",
        "undefined": "—",
      }
    `);
  });
});
