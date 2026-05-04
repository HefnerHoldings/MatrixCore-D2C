// Task #828 — Språk- og valuta-velger på storefronten.
//
// I18nProvider er én sentral kontekst som:
//   * Henter `/api/storefront/v1/locales` (støttede språk + valutaer +
//     kurs-tabell) når appen starter.
//   * Henter `/api/storefront/v1/i18n?locale=…` (admin-redigerbar
//     tekst-katalog) når valgt språk endrer seg.
//   * Persisterer kundens valg i localStorage (`mc_locale`, `mc_currency`)
//     så det overlever sidereload.
//   * Eksponerer `t(key, vars)` for tekster (med `{var}`-substitusjon)
//     og `formatPrice(amountMinor, fromCurrency?)` som vekslingsoversetter
//     priser fra base-valuta (NOK) til valgt visnings-valuta vha. den
//     felles helperen i `shared/lib/money.ts`.
//
// Konteksten har en innebygd no-op default slik at komponenter som testes
// uten provider (jf. eksisterende side-tester) faller tilbake til
// `nb-NO`/`NOK` uten å kaste.
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  formatPrice as formatPriceShared,
  rateKey,
  type RatesTable,
} from "@shared/lib/money";
import {
  DEFAULT_I18N_STRINGS,
  SUPPORTED_LOCALES,
  type SupportedLocale,
} from "@shared/schema/i18n";
import type {
  I18nStringsResponse,
  LocalesResponse,
} from "@matrixcore/storefront-sdk";

const LS_LOCALE = "mc_locale";
const LS_CURRENCY = "mc_currency";

export interface I18nState {
  locale: string;
  currency: string;
  baseCurrency: string;
  supportedLocales: string[];
  supportedCurrencies: string[];
  priceSuffix: string;
  rates: RatesTable;
  /** Task #883 — ISO-tidspunkt for nyeste kurs-fetch fra ECB. `null` for
   *  fronter med rateMode='manual' (admin-konfigurerte faktorer har
   *  ingen hente-tid). Brukes av `LocalePicker` til å vise en "sist
   *  oppdatert"-tooltip slik at kunden vet hvor ferske valutakursene
   *  er når de bytter visnings-valuta. */
  ratesFetchedAt: string | null;
  ready: boolean;
  setLocale: (locale: string) => void;
  setCurrency: (currency: string) => void;
  t: (key: string, vars?: Record<string, string | number>) => string;
  /** Formatterer et beløp i `fromCurrency` (defaults til base-valutaen)
   *  og veksler til kundens valgte visnings-valuta. */
  formatPrice: (amountMinor: number, fromCurrency?: string) => string;
}

function fallbackStrings(locale: string): Record<string, string> {
  const isKnown = (SUPPORTED_LOCALES as readonly string[]).includes(locale);
  const key = (isKnown ? locale : "nb-NO") as SupportedLocale;
  return DEFAULT_I18N_STRINGS[key] ?? DEFAULT_I18N_STRINGS["nb-NO"];
}

function interpolate(
  template: string,
  vars?: Record<string, string | number>,
): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (_match, key: string) => {
    const value = vars[key];
    return value == null ? `{${key}}` : String(value);
  });
}

function readStored(key: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStored(key: string, value: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* privacy-mode / quota — stille fail er greit, valget gjelder for
       økten uansett. */
  }
}

const DEFAULT_STATE: I18nState = {
  locale: "nb-NO",
  currency: "NOK",
  baseCurrency: "NOK",
  supportedLocales: ["nb-NO"],
  supportedCurrencies: ["NOK"],
  priceSuffix: "",
  rates: {},
  ratesFetchedAt: null,
  ready: false,
  setLocale: () => {},
  setCurrency: () => {},
  t: (key, vars) => interpolate(fallbackStrings("nb-NO")[key] ?? key, vars),
  formatPrice: (amountMinor, fromCurrency) =>
    formatPriceShared({
      amountMinor,
      currency: fromCurrency ?? "NOK",
      locale: "nb-NO",
    }),
};

const I18nCtx = createContext<I18nState>(DEFAULT_STATE);

interface SdkWithI18n {
  getLocales?: () => Promise<LocalesResponse>;
  getI18nStrings?: (locale?: string) => Promise<I18nStringsResponse>;
}

// Vi laster sdk-modulen lazy slik at i18n-modulen ikke kaster ved
// import når tester rendrer komponenter uten å mocke `@/lib/sdk`
// (sdk-init kaster hvis VITE_MATRIXCORE_BASE_URL ikke er satt).
async function loadSdk(): Promise<SdkWithI18n | null> {
  try {
    const mod = (await import("@/lib/sdk")) as { sdk?: unknown };
    return (mod.sdk ?? null) as SdkWithI18n | null;
  } catch {
    return null;
  }
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<string>(
    () => readStored(LS_LOCALE) ?? "nb-NO",
  );
  const [currency, setCurrencyState] = useState<string>(
    () => readStored(LS_CURRENCY) ?? "NOK",
  );
  const [baseCurrency, setBaseCurrency] = useState<string>("NOK");
  const [supportedLocales, setSupportedLocales] = useState<string[]>(["nb-NO"]);
  const [supportedCurrencies, setSupportedCurrencies] = useState<string[]>(["NOK"]);
  const [priceSuffixMap, setPriceSuffixMap] = useState<Record<string, string>>({});
  const [rates, setRates] = useState<RatesTable>({});
  const [ratesFetchedAt, setRatesFetchedAt] = useState<string | null>(null);
  const [strings, setStrings] = useState<Record<string, string>>(() =>
    fallbackStrings(locale),
  );
  const [ready, setReady] = useState(false);

  // Last front-konfig én gang og reconciler lagrede valg mot serverens
  // støttede liste (kunden kan ha lagret noe som siden ble fjernet).
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const client = await loadSdk();
      if (cancelled) return;
      if (!client || typeof client.getLocales !== "function") {
        setReady(true);
        return;
      }
      try {
        const cfg = await client.getLocales();
        if (cancelled) return;
        setBaseCurrency(cfg.baseCurrency);
        setSupportedLocales(cfg.supportedLocales);
        setSupportedCurrencies(cfg.supportedCurrencies);
        setPriceSuffixMap(cfg.priceSuffix);
        const tbl: RatesTable = {};
        for (const r of cfg.rates) {
          tbl[rateKey(r.base, r.quote)] = r.rate;
        }
        setRates(tbl);
        // Task #883 — `ratesFetchedAt` på response-nivå er den nyeste
        // hente-tiden på tvers av kursene. `null` for manuell rateMode.
        setRatesFetchedAt(cfg.ratesFetchedAt ?? null);
        if (!cfg.supportedLocales.includes(locale)) {
          setLocaleState(cfg.defaultLocale);
        }
        if (!cfg.supportedCurrencies.includes(currency)) {
          setCurrencyState(cfg.baseCurrency);
        }
      } catch {
        /* serveren svarer ikke / fronten har ikke i18n-feature: vi
           beholder NOK/nb-NO defaults og gjemmer pickeren. */
      } finally {
        if (!cancelled) setReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
    // Vi kjører bare én gang ved mount — locale/currency leses bare som
    // initial-verdi for reconcile-logikken.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Last tekst-katalog når valgt språk endres.
  useEffect(() => {
    let cancelled = false;
    setStrings(fallbackStrings(locale));
    void (async () => {
      const client = await loadSdk();
      if (cancelled || !client || typeof client.getI18nStrings !== "function") {
        return;
      }
      try {
        const res = await client.getI18nStrings(locale);
        if (cancelled || !res) return;
        // Slå sammen serverens overrides på toppen av default-katalogen
        // så ukjente nøkler fortsatt har en fornuftig fallback.
        setStrings({ ...fallbackStrings(locale), ...res.strings });
      } catch {
        /* behold fallback */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [locale]);

  const setLocale = useCallback((next: string) => {
    setLocaleState(next);
    writeStored(LS_LOCALE, next);
  }, []);

  const setCurrency = useCallback((next: string) => {
    setCurrencyState(next);
    writeStored(LS_CURRENCY, next);
  }, []);

  const t = useCallback(
    (key: string, vars?: Record<string, string | number>) => {
      const raw = strings[key] ?? key;
      return interpolate(raw, vars);
    },
    [strings],
  );

  const formatPrice = useCallback(
    (amountMinor: number, fromCurrency?: string) =>
      formatPriceShared({
        amountMinor,
        currency: fromCurrency ?? baseCurrency,
        locale,
        displayCurrency: currency,
        rates,
      }),
    [baseCurrency, locale, currency, rates],
  );

  const priceSuffix = priceSuffixMap[locale] ?? "";

  const value = useMemo<I18nState>(
    () => ({
      locale,
      currency,
      baseCurrency,
      supportedLocales,
      supportedCurrencies,
      priceSuffix,
      rates,
      ratesFetchedAt,
      ready,
      setLocale,
      setCurrency,
      t,
      formatPrice,
    }),
    [
      locale,
      currency,
      baseCurrency,
      supportedLocales,
      supportedCurrencies,
      priceSuffix,
      rates,
      ratesFetchedAt,
      ready,
      setLocale,
      setCurrency,
      t,
      formatPrice,
    ],
  );

  return <I18nCtx.Provider value={value}>{children}</I18nCtx.Provider>;
}

export function useI18n(): I18nState {
  return useContext(I18nCtx);
}
