// Task #812 — Vitest setup for klient-suiten. Plugger inn jest-dom-matchere
// (toBeInTheDocument, toHaveTextContent, …) på Vitest sitt expect.
import "@testing-library/jest-dom/vitest";

// Task #1753 — Initialiser admin-i18n før tester rendrer admin-komponenter
// som bruker `useTranslation()`. Uten dette returnerer fallback-`t` den rå
// nøkkelen ("funksjoner.togglesTversScopeR") i stedet for den oversatte teksten,
// og tester som asserter på menneskelig tekst (f.eks. "3 toggles") feiler.
// Vi initialiserer i nb (default) — samme som produksjon — uten å kalle
// `installAdminAutoTranslator` (som POSTer til /api/admin/i18n/auto-translate
// og ikke gir mening i jsdom).
import i18nInstance from "i18next";
import { initReactI18next } from "react-i18next";
import nbTranslations from "../i18n/locales/nb.json";
import enTranslations from "../i18n/locales/en.json";

if (!i18nInstance.isInitialized) {
  void i18nInstance.use(initReactI18next).init({
    resources: {
      nb: { translation: nbTranslations },
      en: { translation: enTranslations },
    },
    lng: "nb",
    fallbackLng: "nb",
    interpolation: { escapeValue: false },
    react: { useSuspense: false },
  });
}

// Task #1072 — jsdom-polyfill for `Element.scrollIntoView`. jsdom
// implementerer ikke metoden, og admin-sider som `Integrasjoner.tsx`
// (deep-link til alarm-rad) kaller den fra en setTimeout etter render.
// Uten polyfill bobler det opp som en uhåndtert exception som feiler
// hele test-runen — selv om selve test-asserts allerede har passert.
// No-op er trygt: ingen av admin-testene asserter på scroll-effekten.
if (typeof Element !== "undefined" && !Element.prototype.scrollIntoView) {
  Element.prototype.scrollIntoView = function scrollIntoViewNoop() {
    /* jsdom-polyfill */
  };
}
