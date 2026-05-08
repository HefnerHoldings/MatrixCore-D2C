import { describe, it, expect } from "vitest";
import { formatProductPrice } from "../format";

describe("formatProductPrice", () => {
  it("viser '—' når basePrice er null/undefined (uimportert)", () => {
    expect(formatProductPrice(null, "NOK")).toBe("—");
    expect(formatProductPrice(undefined, null)).toBe("—");
  });

  it("faller tilbake til NOK når currency er null", () => {
    const out = formatProductPrice(48900, null);
    expect(out).toContain("kr");
    expect(out).toContain("489");
  });

  it("bruker valutaen fra raden — ikke hardkodet NOK", () => {
    const eur = formatProductPrice(489, "EUR");
    expect(eur).toMatch(/€|EUR/);
    const usd = formatProductPrice(489, "USD");
    expect(usd).toMatch(/\$|USD/);
  });

  it("bevarer desimaler for brøk-øre (19999 → 199,99 kr, ikke 200)", () => {
    const out = formatProductPrice(19999, "NOK");
    expect(out).toContain("199");
    expect(out).toMatch(/[,.]99/);
    expect(out).not.toMatch(/^200\b/);
  });

  it("viser heltall uten desimaler for runde øre-beløp", () => {
    const out = formatProductPrice(48900, "NOK");
    expect(out).not.toMatch(/[,.]00/);
    expect(out).toContain("489");
  });
});
