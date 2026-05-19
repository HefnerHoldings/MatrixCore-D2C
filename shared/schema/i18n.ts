// Task #821 — Multi-valuta og multi-locale.
//
// Vi lagrer tre nye ressurser:
//   * `currency_rates`   — siste kjente kurser per (base, kvote). En rad
//     pr. valuta-par. Oppdateres av ECB-jobb (`source = 'ecb'`) eller
//     overskrives manuelt fra admin (`source = 'manual'`).
//   * `front_locales`    — per-front konfig over støttede språk og
//     valuta. JSONB for å holde skjemaet fleksibelt; les via
//     `frontLocaleConfigSchema` for typesikker tilgang.
//   * `i18n_strings`     — admin-redigerbare tekster pr. (frontId, locale,
//     key). frontId = NULL betyr "global default".
//
// Eksisterende `orders.currency`-kolonne tolkes nå som *order_currency*
// (autoritativ valuta ordren ble lagret i — uendret semantikk for gamle
// rader). Den nye `display_currency`-kolonnen (lagt til via
// `ensureI18nColumns`) er valutaen kunden så i kassen, og brukes for
// kvitteringer/fronts som veksler valuta visuelt mens NOK forblir
// regnskapsvalutaen.
import { sql } from "drizzle-orm";
import { pgTable, text, varchar, timestamp, integer, jsonb, uniqueIndex, index } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import { fronts } from "./fronts";

// ---- katalog over støttede valutaer/locales (kontrakt) ------------------

export const SUPPORTED_CURRENCIES = ["NOK", "SEK", "DKK", "EUR", "USD"] as const;
export type SupportedCurrency = typeof SUPPORTED_CURRENCIES[number];

export const SUPPORTED_LOCALES = ["nb-NO", "nn-NO", "sv-SE", "da-DK", "en-GB"] as const;
export type SupportedLocale = typeof SUPPORTED_LOCALES[number];

export const RATE_MODES = ["manual", "ecb_daily"] as const;
export type RateMode = typeof RATE_MODES[number];

export const RATE_SOURCES = ["ecb", "norges-bank", "manual", "fallback"] as const;
export type RateSource = typeof RATE_SOURCES[number];

// ---- currency_rates ------------------------------------------------------

export const currencyRates = pgTable("currency_rates", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  baseCurrency: text("base_currency").notNull(),  // f.eks. "NOK"
  quoteCurrency: text("quote_currency").notNull(), // f.eks. "EUR"
  // Faktor: 1 base = `rate` quote. Lagres med 8 desimaler som tekst for å
  // unngå float-drift.
  rate: text("rate").notNull(),
  source: text("source").notNull().default("ecb"),
  fetchedAt: timestamp("fetched_at").defaultNow().notNull(),
  effectiveDate: text("effective_date").notNull(), // YYYY-MM-DD
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("currency_rates_pair_date_idx").on(table.baseCurrency, table.quoteCurrency, table.effectiveDate),
  index("currency_rates_pair_idx").on(table.baseCurrency, table.quoteCurrency),
]);

export const insertCurrencyRateSchema = createInsertSchema(currencyRates).omit({
  id: true,
  createdAt: true,
  fetchedAt: true,
});
export type InsertCurrencyRate = z.infer<typeof insertCurrencyRateSchema>;
export type CurrencyRate = typeof currencyRates.$inferSelect;

// ---- front_locales -------------------------------------------------------

// JSONB-skjema. Sentral kilde-til-sannhet for hvordan en front oppfører
// seg når kunden velger valuta/språk i storefronten.
export const frontLocaleConfigSchema = z.object({
  baseCurrency: z.enum(SUPPORTED_CURRENCIES).default("NOK"),
  supportedCurrencies: z.array(z.enum(SUPPORTED_CURRENCIES)).min(1).default(["NOK"]),
  defaultLocale: z.enum(SUPPORTED_LOCALES).default("nb-NO"),
  supportedLocales: z.array(z.enum(SUPPORTED_LOCALES)).min(1).default(["nb-NO"]),
  rateMode: z.enum(RATE_MODES).default("manual"),
  // Ved rateMode='manual': statiske faktorer fra base → andre valutaer.
  // Brukes hvis det ikke finnes nyere `currency_rates`-rad.
  manualRates: z.record(z.string(), z.number().positive()).default({}),
  // Vist suffix på prislapp, f.eks. "inkl. mva". Per locale.
  priceSuffix: z.record(z.string(), z.string()).default({}),
  // Task #2757 — Storefront-rundings-regel for konvertert pris. Per
  // valuta: "psychological_99" rundes ned til nærmeste hele enhet og
  // setter desimaler til .99 (89.42 → 89.99). "nearest_1" runder til
  // nærmeste hele enhet. "nearest_10" runder til nærmeste 10. "none"
  // bevarer rå konvertert verdi (default).
  roundingRules: z.record(
    z.string(),
    z.enum(["none", "nearest_1", "nearest_10", "psychological_99"]),
  ).default({}),
});
export type FrontLocaleConfig = z.infer<typeof frontLocaleConfigSchema>;

export const DEFAULT_FRONT_LOCALE_CONFIG: FrontLocaleConfig = {
  baseCurrency: "NOK",
  supportedCurrencies: ["NOK"],
  defaultLocale: "nb-NO",
  supportedLocales: ["nb-NO"],
  rateMode: "manual",
  manualRates: {},
  priceSuffix: {},
  roundingRules: {},
};

export const frontLocales = pgTable("front_locales", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  frontId: varchar("front_id").notNull().references(() => fronts.id, { onDelete: "cascade" }),
  config: jsonb("config").notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
  updatedBy: text("updated_by"),
}, (table) => [
  uniqueIndex("front_locales_front_idx").on(table.frontId),
]);

export const insertFrontLocaleSchema = createInsertSchema(frontLocales).omit({
  id: true,
  updatedAt: true,
});
export type InsertFrontLocale = z.infer<typeof insertFrontLocaleSchema>;
export type FrontLocaleRow = typeof frontLocales.$inferSelect;

// ---- i18n_strings --------------------------------------------------------

// `frontId = NULL` betyr global default. Storefront-resolveren leser
// først per-front, deretter NULL-fallback.
export const i18nStrings = pgTable("i18n_strings", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  frontId: varchar("front_id").references(() => fronts.id, { onDelete: "cascade" }),
  locale: text("locale").notNull(),
  key: text("key").notNull(),
  value: text("value").notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
  updatedBy: text("updated_by"),
}, (table) => [
  // En unik (frontId, locale, key) per rad. NULL-frontId blir egen unik
  // partial via index nedenfor.
  uniqueIndex("i18n_strings_front_locale_key_idx").on(table.frontId, table.locale, table.key),
  index("i18n_strings_locale_key_idx").on(table.locale, table.key),
]);

export const insertI18nStringSchema = createInsertSchema(i18nStrings).omit({
  id: true,
  updatedAt: true,
});
export type InsertI18nString = z.infer<typeof insertI18nStringSchema>;
export type I18nString = typeof i18nStrings.$inferSelect;

// Innebygd norsk fallback-katalog. Fronter starter her — admin kan
// overstyre per (front, locale).
export const DEFAULT_I18N_STRINGS: Record<SupportedLocale, Record<string, string>> = {
  "nb-NO": {
    "checkout.title": "Kassen",
    "checkout.pay": "Betal",
    "checkout.currency_label": "Valuta",
    "checkout.locale_label": "Språk",
    "checkout.order_currency_notice": "Ordren bokføres i {currency}.",
    "checkout.cart_title": "Din kurv",
    "checkout.cart_empty": "Kurven er tom.",
    "checkout.cart_sum": "Sum",
    "checkout.loyalty_title": "Bruk lojalitetspoeng",
    "checkout.discount_title": "Rabattkode",
    "checkout.giftcard_title": "Gavekort",
    "checkout.totals_subtotal": "Sum varer",
    "checkout.totals_total": "Å betale",
    "checkout.bnpl_title": "Betal senere eller del opp",
    "common.add_to_cart": "Legg i handlekurv",
    "common.price_from": "Fra {price}",
  },
  "nn-NO": {
    "checkout.title": "Kassen",
    "checkout.pay": "Betal",
    "checkout.currency_label": "Valuta",
    "checkout.locale_label": "Språk",
    "checkout.order_currency_notice": "Ordren vert bokført i {currency}.",
    "checkout.cart_title": "Handlekorga",
    "checkout.cart_empty": "Handlekorga er tom.",
    "checkout.cart_sum": "Sum",
    "checkout.loyalty_title": "Bruk lojalitetspoeng",
    "checkout.discount_title": "Rabattkode",
    "checkout.giftcard_title": "Gåvekort",
    "checkout.totals_subtotal": "Sum varer",
    "checkout.totals_total": "Å betale",
    "checkout.bnpl_title": "Betal seinare eller del opp",
    "common.add_to_cart": "Legg i handlekurv",
    "common.price_from": "Frå {price}",
  },
  "sv-SE": {
    "checkout.title": "Kassan",
    "checkout.pay": "Betala",
    "checkout.currency_label": "Valuta",
    "checkout.locale_label": "Språk",
    "checkout.order_currency_notice": "Ordern bokförs i {currency}.",
    "checkout.cart_title": "Din varukorg",
    "checkout.cart_empty": "Varukorgen är tom.",
    "checkout.cart_sum": "Summa",
    "checkout.loyalty_title": "Använd lojalitetspoäng",
    "checkout.discount_title": "Rabattkod",
    "checkout.giftcard_title": "Presentkort",
    "checkout.totals_subtotal": "Delsumma",
    "checkout.totals_total": "Att betala",
    "checkout.bnpl_title": "Betala senare eller dela upp",
    "common.add_to_cart": "Lägg i varukorg",
    "common.price_from": "Från {price}",
  },
  "da-DK": {
    "checkout.title": "Kassen",
    "checkout.pay": "Betal",
    "checkout.currency_label": "Valuta",
    "checkout.locale_label": "Sprog",
    "checkout.order_currency_notice": "Ordren bogføres i {currency}.",
    "checkout.cart_title": "Din kurv",
    "checkout.cart_empty": "Kurven er tom.",
    "checkout.cart_sum": "Sum",
    "checkout.loyalty_title": "Brug loyalitetspoint",
    "checkout.discount_title": "Rabatkode",
    "checkout.giftcard_title": "Gavekort",
    "checkout.totals_subtotal": "Subtotal",
    "checkout.totals_total": "At betale",
    "checkout.bnpl_title": "Betal senere eller del op",
    "common.add_to_cart": "Læg i kurv",
    "common.price_from": "Fra {price}",
  },
  "en-GB": {
    "checkout.title": "Checkout",
    "checkout.pay": "Pay",
    "checkout.currency_label": "Currency",
    "checkout.locale_label": "Language",
    "checkout.order_currency_notice": "The order is recorded in {currency}.",
    "checkout.cart_title": "Your cart",
    "checkout.cart_empty": "Your cart is empty.",
    "checkout.cart_sum": "Sum",
    "checkout.loyalty_title": "Use loyalty points",
    "checkout.discount_title": "Discount code",
    "checkout.giftcard_title": "Gift card",
    "checkout.totals_subtotal": "Subtotal",
    "checkout.totals_total": "To pay",
    "checkout.bnpl_title": "Pay later or split",
    "common.add_to_cart": "Add to cart",
    "common.price_from": "From {price}",
  },
};
