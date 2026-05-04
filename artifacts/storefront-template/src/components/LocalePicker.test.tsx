// Task #828 — tester for LocalePicker.
//
// Bekrefter:
//   * Render-gating: ikke synlig før front-konfig er lastet, og skjult
//     når fronten kun støtter én locale + én valuta.
//   * Endring av valg propagerer via I18nProvider og blir persistert i
//     localStorage (testet via etter-tilstand).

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
import { LocalePicker } from "./LocalePicker";

const MULTI_LOCALES = {
  defaultLocale: "nb-NO",
  baseCurrency: "NOK",
  supportedLocales: ["nb-NO", "en-GB", "sv-SE"],
  supportedCurrencies: ["NOK", "EUR", "SEK"],
  priceSuffix: {},
  rates: [
    { base: "NOK", quote: "EUR", rate: 0.085, fetchedAt: "2026-05-04T12:00:00.000Z" },
    { base: "NOK", quote: "SEK", rate: 1.02, fetchedAt: "2026-05-04T12:00:00.000Z" },
  ],
  ratesFetchedAt: "2026-05-04T12:00:00.000Z",
};

const SINGLE_LOCALES = {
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

describe("<LocalePicker />", () => {
  it("rendrer ikke før front-konfig er lastet (unngår NOK-only flicker)", () => {
    let resolve: (v: typeof MULTI_LOCALES) => void = () => {};
    getLocalesMock.mockReturnValueOnce(
      new Promise<typeof MULTI_LOCALES>((r) => {
        resolve = r;
      }),
    );
    render(
      <I18nProvider>
        <LocalePicker />
      </I18nProvider>,
    );
    expect(screen.queryByTestId("locale-picker")).not.toBeInTheDocument();
    resolve(MULTI_LOCALES);
  });

  it("er skjult når fronten kun støtter én locale + én valuta", async () => {
    getLocalesMock.mockResolvedValueOnce(SINGLE_LOCALES);
    render(
      <I18nProvider>
        <LocalePicker />
      </I18nProvider>,
    );
    // Vent til ready=true ved at vi gir hendelses-loopen et øyeblikk.
    await waitFor(() => expect(getLocalesMock).toHaveBeenCalled());
    // Picker forblir skjult.
    expect(screen.queryByTestId("locale-picker")).not.toBeInTheDocument();
  });

  it("viser begge dropdowns med alle støttede valg", async () => {
    getLocalesMock.mockResolvedValueOnce(MULTI_LOCALES);
    render(
      <I18nProvider>
        <LocalePicker />
      </I18nProvider>,
    );
    await waitFor(() =>
      expect(screen.getByTestId("locale-picker")).toBeInTheDocument(),
    );
    expect(screen.getByTestId("select-locale")).toBeInTheDocument();
    expect(screen.getByTestId("select-currency")).toBeInTheDocument();
    expect(screen.getByTestId("option-locale-en-GB")).toBeInTheDocument();
    expect(screen.getByTestId("option-locale-sv-SE")).toBeInTheDocument();
    expect(screen.getByTestId("option-currency-EUR")).toBeInTheDocument();
    expect(screen.getByTestId("option-currency-SEK")).toBeInTheDocument();
  });

  it("endring av locale persisteres i localStorage", async () => {
    getLocalesMock.mockResolvedValueOnce(MULTI_LOCALES);
    render(
      <I18nProvider>
        <LocalePicker />
      </I18nProvider>,
    );
    const select = await screen.findByTestId("select-locale");
    fireEvent.change(select, { target: { value: "en-GB" } });
    await waitFor(() =>
      expect(window.localStorage.getItem("mc_locale")).toBe("en-GB"),
    );
  });

  it("endring av valuta persisteres i localStorage", async () => {
    getLocalesMock.mockResolvedValueOnce(MULTI_LOCALES);
    render(
      <I18nProvider>
        <LocalePicker />
      </I18nProvider>,
    );
    const select = await screen.findByTestId("select-currency");
    fireEvent.change(select, { target: { value: "EUR" } });
    await waitFor(() =>
      expect(window.localStorage.getItem("mc_currency")).toBe("EUR"),
    );
  });

  // Task #883 — pille + tooltip skal vise "sist oppdatert"-tid kun når
  // kunden ser på en ikke-base-valuta (kursen er da relevant). Tooltipen
  // ligger på <label>, <select> og pilla slik at uansett hvor kunden
  // peker får de samme info.
  it("viser sist-oppdatert pille og tooltip når kunden bytter valuta", async () => {
    window.localStorage.setItem("mc_currency", "EUR");
    getLocalesMock.mockResolvedValueOnce(MULTI_LOCALES);
    render(
      <I18nProvider>
        <LocalePicker />
      </I18nProvider>,
    );
    const pill = await screen.findByTestId("text-rates-fetched-at");
    expect(pill.textContent).toMatch(/Kurs/);
    expect(pill.getAttribute("title")).toMatch(/sist oppdatert/i);
    expect(screen.getByTestId("label-currency").getAttribute("title")).toMatch(/sist oppdatert/i);
  });

  it("skjuler sist-oppdatert pille når kunden ser på base-valuta (NOK)", async () => {
    getLocalesMock.mockResolvedValueOnce(MULTI_LOCALES);
    render(
      <I18nProvider>
        <LocalePicker />
      </I18nProvider>,
    );
    await screen.findByTestId("select-currency");
    expect(screen.queryByTestId("text-rates-fetched-at")).not.toBeInTheDocument();
  });

  it("skjuler sist-oppdatert pille når serveren ikke returnerer ratesFetchedAt", async () => {
    window.localStorage.setItem("mc_currency", "EUR");
    getLocalesMock.mockResolvedValueOnce({ ...MULTI_LOCALES, ratesFetchedAt: null });
    render(
      <I18nProvider>
        <LocalePicker />
      </I18nProvider>,
    );
    await screen.findByTestId("select-currency");
    expect(screen.queryByTestId("text-rates-fetched-at")).not.toBeInTheDocument();
  });
});

describe("formatRelativeFetched", () => {
  // Importert lazy for å holde test-modulens topplinjer pene.
  const now = new Date("2026-05-04T12:00:00.000Z");
  it("returnerer 'nå nettopp' for under ett minutt", async () => {
    const { formatRelativeFetched } = await import("./LocalePicker");
    expect(formatRelativeFetched("2026-05-04T11:59:30.000Z", now)).toBe("nå nettopp");
  });
  it("formatterer minutter, timer og dager med korrekt entall/flertall", async () => {
    const { formatRelativeFetched } = await import("./LocalePicker");
    expect(formatRelativeFetched("2026-05-04T11:48:00.000Z", now)).toBe("12 min siden");
    expect(formatRelativeFetched("2026-05-04T11:00:00.000Z", now)).toBe("1 time siden");
    expect(formatRelativeFetched("2026-05-04T08:00:00.000Z", now)).toBe("4 timer siden");
    expect(formatRelativeFetched("2026-05-03T12:00:00.000Z", now)).toBe("1 dag siden");
    expect(formatRelativeFetched("2026-05-01T12:00:00.000Z", now)).toBe("3 dager siden");
  });
  it("håndterer ugyldig dato uten å kaste", async () => {
    const { formatRelativeFetched } = await import("./LocalePicker");
    expect(formatRelativeFetched("ikke-en-dato", now)).toBe("ukjent");
  });
});
