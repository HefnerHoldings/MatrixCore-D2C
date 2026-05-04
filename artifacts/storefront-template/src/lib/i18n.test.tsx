// Task #828 — tester for I18nProvider.
//
// Verifiserer:
//   * Default-state (uten provider) faller tilbake til nb-NO + NOK med
//     formatPrice fra shared/lib/money (NOK → 0 desimaler, "kr"-symbol).
//   * Provider henter `/v1/locales` + `/v1/i18n` via SDK-en, persisterer
//     valg i localStorage, og veksler valuta vha kurs-tabellen.
//   * Lagrede valg som ikke lenger er støttet av fronten reconciles til
//     serverens default.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";

const getLocalesMock = vi.fn();
const getI18nStringsMock = vi.fn();

vi.mock("@/lib/sdk", () => ({
  sdk: {
    getLocales: (...args: unknown[]) => getLocalesMock(...args),
    getI18nStrings: (...args: unknown[]) => getI18nStringsMock(...args),
  },
}));

import { I18nProvider, useI18n } from "./i18n";

const SAMPLE_LOCALES = {
  defaultLocale: "nb-NO",
  baseCurrency: "NOK",
  supportedLocales: ["nb-NO", "en-GB"],
  supportedCurrencies: ["NOK", "EUR"],
  priceSuffix: { "nb-NO": "inkl. mva", "en-GB": "incl. VAT" },
  rates: [
    { base: "NOK", quote: "EUR", rate: 0.085, fetchedAt: "2026-05-04T12:00:00.000Z" },
  ],
  ratesFetchedAt: "2026-05-04T12:00:00.000Z",
};

const SAMPLE_STRINGS = {
  locale: "nb-NO",
  strings: {
    "checkout.title": "Til kassen",
    "checkout.locale_label": "Språk",
    "checkout.currency_label": "Valuta",
  },
};

beforeEach(() => {
  window.localStorage.clear();
  getLocalesMock.mockReset();
  getI18nStringsMock.mockReset();
  getLocalesMock.mockResolvedValue(SAMPLE_LOCALES);
  getI18nStringsMock.mockResolvedValue(SAMPLE_STRINGS);
});

afterEach(() => {
  window.localStorage.clear();
});

function withProvider({ children }: { children: ReactNode }) {
  return <I18nProvider>{children}</I18nProvider>;
}

describe("useI18n() default-state (uten provider)", () => {
  it("faller tilbake til nb-NO + NOK og formatterer pris med kr-symbol (0 desimaler)", () => {
    const { result } = renderHook(() => useI18n());
    expect(result.current.locale).toBe("nb-NO");
    expect(result.current.currency).toBe("NOK");
    // NOK er null-desimal-default → "499 kr" (med non-breaking space)
    expect(result.current.formatPrice(49900)).toMatch(/499\s*kr/);
    // Ukjente nøkler returnerer key-en uendret.
    expect(result.current.t("ukjent.nokkel")).toBe("ukjent.nokkel");
  });
});

describe("<I18nProvider />", () => {
  it("henter locales via sdk og signaliserer ready=true", async () => {
    const { result } = renderHook(() => useI18n(), { wrapper: withProvider });
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(getLocalesMock).toHaveBeenCalledTimes(1);
    expect(result.current.supportedLocales).toEqual(["nb-NO", "en-GB"]);
    expect(result.current.supportedCurrencies).toEqual(["NOK", "EUR"]);
    expect(result.current.baseCurrency).toBe("NOK");
  });

  it("setLocale + setCurrency persisteres i localStorage og endrer formatPrice-output", async () => {
    const { result } = renderHook(() => useI18n(), { wrapper: withProvider });
    await waitFor(() => expect(result.current.ready).toBe(true));

    act(() => result.current.setLocale("en-GB"));
    act(() => result.current.setCurrency("EUR"));

    await waitFor(() => expect(result.current.locale).toBe("en-GB"));
    expect(result.current.currency).toBe("EUR");
    expect(window.localStorage.getItem("mc_locale")).toBe("en-GB");
    expect(window.localStorage.getItem("mc_currency")).toBe("EUR");

    // 49900 NOK → 49900 * 0.085 ≈ 4242 minor → ca. €42,42 (EUR vises med 2 desimaler).
    const formatted = result.current.formatPrice(49900);
    expect(formatted).toMatch(/42[.,]42/);
    expect(formatted).toMatch(/€|EUR/);
  });

  it("leser tidligere lagrede valg fra localStorage ved mount", async () => {
    window.localStorage.setItem("mc_locale", "en-GB");
    window.localStorage.setItem("mc_currency", "EUR");
    const { result } = renderHook(() => useI18n(), { wrapper: withProvider });
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.locale).toBe("en-GB");
    expect(result.current.currency).toBe("EUR");
  });

  it("reconciler lagrede valg som ikke lenger støttes til serverens default", async () => {
    window.localStorage.setItem("mc_locale", "fr-FR");
    window.localStorage.setItem("mc_currency", "GBP");
    const { result } = renderHook(() => useI18n(), { wrapper: withProvider });
    await waitFor(() => expect(result.current.ready).toBe(true));
    await waitFor(() => expect(result.current.locale).toBe("nb-NO"));
    expect(result.current.currency).toBe("NOK");
  });

  it("server-overrides legges på toppen av default-katalogen for t()", async () => {
    const { result } = renderHook(() => useI18n(), { wrapper: withProvider });
    await waitFor(() => expect(result.current.ready).toBe(true));
    await waitFor(() =>
      expect(result.current.t("checkout.title")).toBe("Kassen"),
    );
  });

  it("når sdk.getLocales feiler — beholder NOK/nb-NO defaults og setter ready", async () => {
    getLocalesMock.mockRejectedValueOnce(new Error("offline"));
    const { result } = renderHook(() => useI18n(), { wrapper: withProvider });
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.locale).toBe("nb-NO");
    expect(result.current.currency).toBe("NOK");
  });

  it("rendrer barn umiddelbart selv om sdk-callene er pending", () => {
    let resolve: (v: typeof SAMPLE_LOCALES) => void = () => {};
    getLocalesMock.mockReturnValueOnce(
      new Promise<typeof SAMPLE_LOCALES>((r) => {
        resolve = r;
      }),
    );
    const { getByTestId } = render(
      <I18nProvider>
        <div data-testid="child">hei</div>
      </I18nProvider>,
    );
    expect(getByTestId("child")).toBeInTheDocument();
    resolve(SAMPLE_LOCALES);
  });
});
