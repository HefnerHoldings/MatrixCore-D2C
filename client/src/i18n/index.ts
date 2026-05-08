// Task #1668 — Admin i18n (Norwegian + English).
//
// react-i18next setup. The instance is admin-only: it is initialised lazily
// when the admin shell or any admin page renders. Storefront, customer
// portal and the public status page do NOT mount this provider — they keep
// their own (existing) language pipeline untouched.
//
// Source-of-truth locale codes used across the admin:
//   - "nb"  — Norwegian (bokmål) — DEFAULT
//   - "en"  — English
//
// Persistence:
//   1. localStorage key `admin_locale` → instant, per-browser.
//   2. PATCH /api/admin/me/preferred-locale → per-user, follows on every
//      device. The admin profile (`useAdminMe`) returns `preferredLocale`,
//      which `LocaleSync` (in App.tsx) feeds back into i18n on login.
//
// Number, date and currency formatting STAYS in `nb-NO` regardless of the
// chosen UI language — this is an explicit product requirement (see
// `client/src/components/admin/shared/formatters.ts`). i18next is therefore
// configured *without* an automatic Intl format fallback.
import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import LanguageDetector from "i18next-browser-languagedetector";
import nb from "./locales/nb.json";
import en from "./locales/en.json";
import { installAdminAutoTranslator } from "./auto-translate";

export const SUPPORTED_ADMIN_LOCALES = ["nb", "en"] as const;
export type AdminLocale = (typeof SUPPORTED_ADMIN_LOCALES)[number];
export const DEFAULT_ADMIN_LOCALE: AdminLocale = "nb";
export const ADMIN_LOCALE_STORAGE_KEY = "admin_locale";

let initialised = false;

export function initAdminI18n(): typeof i18n {
  if (initialised) return i18n;
  initialised = true;

  i18n
    .use(LanguageDetector)
    .use(initReactI18next)
    .init({
      resources: {
        nb: { translation: nb },
        en: { translation: en },
      },
      fallbackLng: DEFAULT_ADMIN_LOCALE,
      supportedLngs: SUPPORTED_ADMIN_LOCALES as unknown as string[],
      load: "languageOnly",
      nonExplicitSupportedLngs: true,
      interpolation: {
        escapeValue: false,
      },
      detection: {
        order: ["localStorage", "navigator"],
        lookupLocalStorage: ADMIN_LOCALE_STORAGE_KEY,
        caches: ["localStorage"],
      },
      react: {
        useSuspense: false,
      },
    });

  installAdminAutoTranslator();
  return i18n;
}

export function setAdminLocale(locale: AdminLocale): void {
  initAdminI18n();
  if (i18n.language !== locale) {
    void i18n.changeLanguage(locale);
  }
  try {
    localStorage.setItem(ADMIN_LOCALE_STORAGE_KEY, locale);
  } catch {
    // Private mode etc. — i18n still updates in memory.
  }
}

export function getCurrentAdminLocale(): AdminLocale {
  const lng = (i18n.language || DEFAULT_ADMIN_LOCALE).slice(0, 2);
  return (SUPPORTED_ADMIN_LOCALES as readonly string[]).includes(lng)
    ? (lng as AdminLocale)
    : DEFAULT_ADMIN_LOCALE;
}

export default i18n;
