// Task #919 — tester for CurrencyPill.
//
// Bekrefter:
//   * Render-gating: skjult før front-konfig er lastet og når fronten
//     kun støtter én valuta.
//   * Synkronisering med I18nProvider: endring oppdaterer
//     `useI18n().currency` og persisteres i localStorage (samme nøkkel
//     som <LocalePicker /> så header/kasse oppdateres samtidig).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen, waitFor, cleanup } from "@testing-library/react";

const getLocalesMock = vi.fn();
const getI18nStringsMock = vi.fn();

vi.mock("@/lib/sdk", () => ({
  sdk: {
    getLocales: (...args: unknown[]) => getLocalesMock(...args),
    getI18nStrings: (...args: unknown[]) => getI18nStringsMock(...args),
  },
}));

import { I18nProvider } from "@/lib/i18n";
import { CurrencyPill } from "./CurrencyPill";

const MULTI = {
  defaultLocale: "nb-NO",
  baseCurrency: "NOK",
  supportedLocales: ["nb-NO", "en-GB"],
  supportedCurrencies: ["NOK", "EUR", "SEK"],
  priceSuffix: {},
  rates: [
    { base: "NOK", quote: "EUR", rate: 0.085, fetchedAt: "2026-05-04T12:00:00.000Z" },
  ],
  ratesFetchedAt: "2026-05-04T12:00:00.000Z",
};

const SINGLE = {
  defaultLocale: "nb-NO",
  baseCurrency: "NOK",
  supportedLocales: ["nb-NO"],
  supportedCurrencies: ["NOK"],
  priceSuffix: {},
  rates: [],
  ratesFetchedAt: null,
};

beforeEach(() => {
  window.localStorage.clear();
  getLocalesMock.mockReset();
  getI18nStringsMock.mockReset();
  getI18nStringsMock.mockResolvedValue({ locale: "nb-NO", strings: {} });
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe("<CurrencyPill />", () => {
  it("rendrer ikke før front-konfig er lastet (unngår NOK-only flicker)", () => {
    let resolve: (v: typeof MULTI) => void = () => {};
    getLocalesMock.mockReturnValueOnce(
      new Promise<typeof MULTI>((r) => {
        resolve = r;
      }),
    );
    render(
      <I18nProvider>
        <CurrencyPill testIdSuffix="product" />
      </I18nProvider>,
    );
    expect(screen.queryByTestId("currency-pill-product")).not.toBeInTheDocument();
    resolve(MULTI);
  });

  it("er skjult når fronten kun støtter én valuta", async () => {
    getLocalesMock.mockResolvedValueOnce(SINGLE);
    render(
      <I18nProvider>
        <CurrencyPill testIdSuffix="product" />
      </I18nProvider>,
    );
    await waitFor(() => expect(getLocalesMock).toHaveBeenCalled());
    expect(screen.queryByTestId("currency-pill-product")).not.toBeInTheDocument();
  });

  it("viser nåværende valuta og alle valgmuligheter", async () => {
    getLocalesMock.mockResolvedValueOnce(MULTI);
    render(
      <I18nProvider>
        <CurrencyPill testIdSuffix="product" />
      </I18nProvider>,
    );
    await waitFor(() =>
      expect(screen.getByTestId("currency-pill-product")).toBeInTheDocument(),
    );
    expect(screen.getByTestId("text-currency-pill-current-product").textContent).toBe("NOK");
    expect(screen.getByTestId("option-currency-pill-product-EUR")).toBeInTheDocument();
    expect(screen.getByTestId("option-currency-pill-product-SEK")).toBeInTheDocument();
  });

  it("støtter valgfri label foran pillen", async () => {
    getLocalesMock.mockResolvedValueOnce(MULTI);
    render(
      <I18nProvider>
        <CurrencyPill testIdSuffix="category" label="Vis priser i" />
      </I18nProvider>,
    );
    await screen.findByTestId("currency-pill-category");
    expect(screen.getByTestId("currency-pill-label-category").textContent).toBe("Vis priser i");
  });

  it("endring synkes mot useI18n() (persisteres i mc_currency)", async () => {
    getLocalesMock.mockResolvedValueOnce(MULTI);
    render(
      <I18nProvider>
        <CurrencyPill testIdSuffix="product" />
      </I18nProvider>,
    );
    const select = await screen.findByTestId("select-currency-pill-product");
    fireEvent.change(select, { target: { value: "EUR" } });
    await waitFor(() =>
      expect(window.localStorage.getItem("mc_currency")).toBe("EUR"),
    );
  });
});
