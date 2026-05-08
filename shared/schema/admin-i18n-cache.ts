// Auto-translate cache for admin i18n.
//
// Lagrer maskin-oversatte strenger pr. (key, locale) slik at samme nøkkel
// bare oversettes via LLM én gang. `sourceText` lagres for å invalideres
// hvis kilden (norsk tekst) endres.
import { sql } from "drizzle-orm";
import { pgTable, text, timestamp, primaryKey } from "drizzle-orm/pg-core";

export const adminI18nTranslations = pgTable(
  "admin_i18n_translations",
  {
    key: text("key").notNull(),
    locale: text("locale").notNull(),
    sourceText: text("source_text").notNull(),
    translatedText: text("translated_text").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.key, t.locale] })],
);

export type AdminI18nTranslation = typeof adminI18nTranslations.$inferSelect;
export type InsertAdminI18nTranslation = typeof adminI18nTranslations.$inferInsert;

export const ADMIN_I18N_TABLE_DDL = sql`
  CREATE TABLE IF NOT EXISTS admin_i18n_translations (
    key text NOT NULL,
    locale text NOT NULL,
    source_text text NOT NULL,
    translated_text text NOT NULL,
    created_at timestamp NOT NULL DEFAULT NOW(),
    updated_at timestamp NOT NULL DEFAULT NOW(),
    PRIMARY KEY (key, locale)
  );
`;
