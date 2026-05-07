// Task #821 — Storage-laget for valuta og locale.
//
// Tynne CRUD-funksjoner over Drizzle. `ensureI18nColumns()` legger til
// `display_currency` på orders og oppretter de tre nye tabellene hvis de
// mangler — kalles fra `registerRoutes()` ved oppstart, idempotent.
import { db } from "../db";
import { eq, and, sql, isNull, desc, gte, lte, type SQL } from "drizzle-orm";
import {
  currencyRates, type CurrencyRate, type InsertCurrencyRate,
  frontLocales, type FrontLocaleRow, type InsertFrontLocale,
  i18nStrings, type I18nString, type InsertI18nString,
  frontLocaleConfigSchema, type FrontLocaleConfig,
  DEFAULT_FRONT_LOCALE_CONFIG,
} from "@shared/schema";

let columnsEnsured = false;

export async function ensureI18nColumns(): Promise<void> {
  if (columnsEnsured) return;
  // Idempotente DDL-statements. Vi bruker raw SQL fordi push-skjema
  // ikke alltid kjører før første request i en allerede-deployet repl.
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS currency_rates (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      base_currency text NOT NULL,
      quote_currency text NOT NULL,
      rate text NOT NULL,
      source text NOT NULL DEFAULT 'ecb',
      fetched_at timestamp NOT NULL DEFAULT now(),
      effective_date text NOT NULL,
      created_at timestamp NOT NULL DEFAULT now()
    );
  `);
  await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS currency_rates_pair_date_idx ON currency_rates (base_currency, quote_currency, effective_date);`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS currency_rates_pair_idx ON currency_rates (base_currency, quote_currency);`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS front_locales (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      front_id varchar NOT NULL REFERENCES fronts(id) ON DELETE CASCADE,
      config jsonb NOT NULL,
      updated_at timestamp NOT NULL DEFAULT now(),
      updated_by text
    );
  `);
  await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS front_locales_front_idx ON front_locales (front_id);`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS i18n_strings (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      front_id varchar REFERENCES fronts(id) ON DELETE CASCADE,
      locale text NOT NULL,
      key text NOT NULL,
      value text NOT NULL,
      updated_at timestamp NOT NULL DEFAULT now(),
      updated_by text
    );
  `);
  // Per-front: ikke-partiell unik index på (front_id, locale, key) — slik at
  // Drizzle `onConflictDoUpdate({ target: [...] })` kan inferere constraintet.
  // (NULL-frontId blir likevel betraktet som distinkt av Postgres her, så
  //  vi enforced unikhet for global-rader via en separat partiell index.)
  await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS i18n_strings_front_locale_key_idx ON i18n_strings (front_id, locale, key);`);
  // Global (front_id IS NULL) unik på (locale, key) — partiell index for
  // global-fallback-radene.
  await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS i18n_strings_global_locale_key_idx ON i18n_strings (locale, key) WHERE front_id IS NULL;`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS i18n_strings_locale_key_idx ON i18n_strings (locale, key);`);

  // orders.display_currency — valutaen kunden så i checkout. Eksisterende
  // `currency`-kolonne tolkes nå som order_currency (autoritativ).
  await db.execute(sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS display_currency text;`);
  // Task #881 — locale kunden så i checkout (nb-NO/en-GB/…). Brukes av
  // kvittering-e-poster til å formattere display-valutaen etter samme
  // språk som kunden valgte i storefronten.
  await db.execute(sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS display_locale text;`);

  columnsEnsured = true;
}

// ---- currency_rates ------------------------------------------------------

export async function getLatestRate(base: string, quote: string): Promise<CurrencyRate | null> {
  const [row] = await db.select().from(currencyRates)
    .where(and(eq(currencyRates.baseCurrency, base), eq(currencyRates.quoteCurrency, quote)))
    .orderBy(desc(currencyRates.effectiveDate))
    .limit(1);
  return row ?? null;
}

// Task #883 — den nyeste `fetched_at` på tvers av alle kursene. Brukes
// av `ensureFreshEcbRates` for å avgjøre om en ny ECB-pull er nødvendig
// og av `/storefront/v1/locales` for å eksponere én samlet "sist
// oppdatert"-markør til fronten. Returnerer `null` for tom tabell.
export async function getNewestRateFetchedAt(): Promise<Date | null> {
  const [row] = await db.select({ fetchedAt: currencyRates.fetchedAt }).from(currencyRates)
    .orderBy(desc(currencyRates.fetchedAt))
    .limit(1);
  return row?.fetchedAt ?? null;
}

// Task #1438 — Slå opp kursen som var aktiv på en gitt dato for et
// (base, quote)-par. Returnerer raden med eksakt match på effective_date,
// eller — hvis ingen — den nyeste tidligere raden. `null` hvis paret aldri
// har hatt en registrert kurs. `date` er på YYYY-MM-DD-format.
export async function getRateAtDate(
  base: string,
  quote: string,
  date: string,
): Promise<CurrencyRate | null> {
  const [row] = await db.select().from(currencyRates)
    .where(and(
      eq(currencyRates.baseCurrency, base),
      eq(currencyRates.quoteCurrency, quote),
      lte(currencyRates.effectiveDate, date),
    ))
    .orderBy(desc(currencyRates.effectiveDate), desc(currencyRates.fetchedAt))
    .limit(1);
  return row ?? null;
}

export async function listLatestRates(base?: string): Promise<CurrencyRate[]> {
  // Henter siste rad per (base, quote). Bruker DISTINCT ON for ytelse.
  const where = base ? sql`WHERE base_currency = ${base}` : sql``;
  const result = await db.execute<CurrencyRate>(sql`
    SELECT DISTINCT ON (base_currency, quote_currency) *
    FROM currency_rates
    ${where}
    ORDER BY base_currency, quote_currency, effective_date DESC
  `);
  return (result.rows ?? result) as unknown as CurrencyRate[];
}

// Task #942 — Historikk-listing for revisjon. Returnerer alle rader i
// `currency_rates` filtrert på (base, quote, dato-intervall). Sortert
// nyeste først (effective_date desc, fetched_at desc) slik at finansteamet
// ser den siste raden for en gitt dag øverst når de blar bakover. Tar
// `limit` for å unngå at en åpen spørring drar ned hele tabellen.
export interface RatesHistoryFilter {
  base?: string;
  quote?: string;
  from?: string;  // YYYY-MM-DD inklusiv
  to?: string;    // YYYY-MM-DD inklusiv
  limit?: number;
}

export async function listRatesHistory(filter: RatesHistoryFilter = {}): Promise<CurrencyRate[]> {
  const conditions: SQL[] = [];
  if (filter.base) conditions.push(eq(currencyRates.baseCurrency, filter.base));
  if (filter.quote) conditions.push(eq(currencyRates.quoteCurrency, filter.quote));
  if (filter.from) conditions.push(gte(currencyRates.effectiveDate, filter.from));
  if (filter.to) conditions.push(lte(currencyRates.effectiveDate, filter.to));
  const limit = Math.min(Math.max(filter.limit ?? 1000, 1), 10000);
  const where = conditions.length ? and(...conditions) : sql`true`;
  return db.select().from(currencyRates)
    .where(where)
    .orderBy(desc(currencyRates.effectiveDate), desc(currencyRates.fetchedAt))
    .limit(limit);
}

// Task #1439 — Beriker hver historikk-rad med antall + (woo)ordrenummer for
// ordrene som faktisk brukte denne kursen, slik at regnskapsteamet kan se
// nøyaktig hvilke ordre som ble berørt da kursen endret seg. En kurs er
// "aktiv" fra `effective_date` (inklusiv) fram til neste rad for samme
// (base, quote) — beregnet via LEAD() over (base, quote, effective_date asc).
// Match mot ordrer skjer på `display_currency = quote_currency` og
// `created_at::date` i intervallet.
export interface RateHistoryWithOrdersRow extends CurrencyRate {
  validUntil: string | null;
  orderCount: number;
  orderNumbers: string[];
}

export async function listRatesHistoryWithOrders(
  filter: RatesHistoryFilter = {},
): Promise<RateHistoryWithOrdersRow[]> {
  const conditions: SQL[] = [];
  if (filter.base) conditions.push(eq(currencyRates.baseCurrency, filter.base));
  if (filter.quote) conditions.push(eq(currencyRates.quoteCurrency, filter.quote));
  if (filter.from) conditions.push(gte(currencyRates.effectiveDate, filter.from));
  if (filter.to) conditions.push(lte(currencyRates.effectiveDate, filter.to));
  const limit = Math.min(Math.max(filter.limit ?? 1000, 1), 10000);
  const where = conditions.length ? and(...conditions) : sql`true`;

  // Vi vil at LEAD() skal se hele tidsserien for paret, ikke bare det
  // filtrerte vinduet — ellers ville siste rad i vinduet feilaktig se ut
  // som "fortsatt aktiv". Derfor: finn pairs i filteret, hent hele
  // historikken for de pairs, beregn valid_until, deretter filtrér til
  // det opprinnelige vinduet og join mot orders.
  const result = await db.execute<{
    id: string;
    base_currency: string;
    quote_currency: string;
    rate: string;
    source: string;
    fetched_at: Date | string;
    effective_date: string;
    created_at: Date | string;
    valid_until: string | null;
    order_count: number;
    order_numbers: string[] | null;
  }>(sql`
    WITH filtered AS (
      SELECT id FROM currency_rates WHERE ${where}
    ),
    pairs AS (
      SELECT DISTINCT cr.base_currency, cr.quote_currency
      FROM currency_rates cr
      JOIN filtered f ON f.id = cr.id
    ),
    full_series AS (
      SELECT cr.*,
        LEAD(cr.effective_date) OVER (
          PARTITION BY cr.base_currency, cr.quote_currency
          ORDER BY cr.effective_date ASC, cr.fetched_at ASC
        ) AS valid_until
      FROM currency_rates cr
      JOIN pairs p
        ON p.base_currency = cr.base_currency
       AND p.quote_currency = cr.quote_currency
    )
    SELECT fs.id, fs.base_currency, fs.quote_currency, fs.rate, fs.source,
           fs.fetched_at, fs.effective_date, fs.created_at, fs.valid_until,
           COALESCE(o.cnt, 0)::int AS order_count,
           o.numbers AS order_numbers
    FROM full_series fs
    JOIN filtered f ON f.id = fs.id
    LEFT JOIN LATERAL (
      SELECT COUNT(*) AS cnt,
             ARRAY_AGG(COALESCE(NULLIF(ord.woo_order_id, ''), ord.id)
                       ORDER BY ord.created_at ASC) AS numbers
      FROM orders ord
      WHERE UPPER(ord.display_currency) = UPPER(fs.quote_currency)
        AND ord.created_at::date >= fs.effective_date::date
        AND (fs.valid_until IS NULL OR ord.created_at::date < fs.valid_until::date)
    ) o ON true
    ORDER BY fs.effective_date DESC, fs.fetched_at DESC
    LIMIT ${limit}
  `);
  const rows = (result.rows ?? result) as unknown as Array<{
    id: string;
    base_currency: string;
    quote_currency: string;
    rate: string;
    source: string;
    fetched_at: Date | string;
    effective_date: string;
    created_at: Date | string;
    valid_until: string | null;
    order_count: number;
    order_numbers: string[] | null;
  }>;
  return rows.map(r => ({
    id: r.id,
    baseCurrency: r.base_currency,
    quoteCurrency: r.quote_currency,
    rate: r.rate,
    source: r.source,
    fetchedAt: r.fetched_at instanceof Date ? r.fetched_at : new Date(r.fetched_at),
    effectiveDate: r.effective_date,
    createdAt: r.created_at instanceof Date ? r.created_at : new Date(r.created_at),
    validUntil: r.valid_until,
    orderCount: Number(r.order_count) || 0,
    orderNumbers: r.order_numbers ?? [],
  }));
}

export async function upsertRate(input: InsertCurrencyRate): Promise<CurrencyRate> {
  const [row] = await db.insert(currencyRates).values(input)
    .onConflictDoUpdate({
      target: [currencyRates.baseCurrency, currencyRates.quoteCurrency, currencyRates.effectiveDate],
      set: { rate: input.rate, source: input.source ?? "ecb", fetchedAt: new Date() },
    })
    .returning();
  return row;
}

// Task #821 — ECB-jobben skal aldri overstyre en manuell override for
// samme par + dato. Returnerer true hvis det allerede finnes en rad med
// source='manual' for (base, quote, date).
export async function hasManualOverride(base: string, quote: string, date: string): Promise<boolean> {
  const [row] = await db.select({ id: currencyRates.id }).from(currencyRates)
    .where(and(
      eq(currencyRates.baseCurrency, base),
      eq(currencyRates.quoteCurrency, quote),
      eq(currencyRates.effectiveDate, date),
      eq(currencyRates.source, "manual"),
    ))
    .limit(1);
  return !!row;
}

// ---- front_locales -------------------------------------------------------

export async function getFrontLocaleConfig(frontId: string): Promise<FrontLocaleConfig> {
  const [row] = await db.select().from(frontLocales).where(eq(frontLocales.frontId, frontId)).limit(1);
  if (!row) return DEFAULT_FRONT_LOCALE_CONFIG;
  const parsed = frontLocaleConfigSchema.safeParse(row.config);
  return parsed.success ? parsed.data : DEFAULT_FRONT_LOCALE_CONFIG;
}

export async function setFrontLocaleConfig(
  frontId: string,
  config: FrontLocaleConfig,
  updatedBy: string | null,
): Promise<FrontLocaleRow> {
  const validated = frontLocaleConfigSchema.parse(config);
  const [existing] = await db.select().from(frontLocales).where(eq(frontLocales.frontId, frontId)).limit(1);
  if (existing) {
    const [row] = await db.update(frontLocales)
      .set({ config: validated, updatedAt: new Date(), updatedBy })
      .where(eq(frontLocales.frontId, frontId))
      .returning();
    return row;
  }
  const [row] = await db.insert(frontLocales)
    .values({ frontId, config: validated, updatedBy })
    .returning();
  return row;
}

// ---- i18n_strings --------------------------------------------------------

export async function listI18nStrings(frontId: string | null, locale?: string): Promise<I18nString[]> {
  const conditions = [
    frontId ? eq(i18nStrings.frontId, frontId) : isNull(i18nStrings.frontId),
  ];
  if (locale) conditions.push(eq(i18nStrings.locale, locale));
  return db.select().from(i18nStrings).where(and(...conditions)).orderBy(i18nStrings.key);
}

export async function upsertI18nString(input: InsertI18nString): Promise<I18nString> {
  // Splitter sti for global vs per-front fordi `front_id IS NULL` håndteres
  // av en partiell unik index (front_id IS NULL) — kan ikke matches pålitelig
  // av en composite ON CONFLICT-target som inkluderer front_id.
  if (input.frontId == null) {
    const existing = await db.select().from(i18nStrings).where(and(
      isNull(i18nStrings.frontId),
      eq(i18nStrings.locale, input.locale),
      eq(i18nStrings.key, input.key),
    )).limit(1);
    if (existing[0]) {
      const [row] = await db.update(i18nStrings)
        .set({ value: input.value, updatedAt: new Date(), updatedBy: input.updatedBy ?? null })
        .where(eq(i18nStrings.id, existing[0].id))
        .returning();
      return row;
    }
    const [row] = await db.insert(i18nStrings).values(input).returning();
    return row;
  }
  const [row] = await db.insert(i18nStrings).values(input)
    .onConflictDoUpdate({
      target: [i18nStrings.frontId, i18nStrings.locale, i18nStrings.key],
      set: { value: input.value, updatedAt: new Date(), updatedBy: input.updatedBy ?? null },
    })
    .returning();
  return row;
}

// Slå opp én rad — brukes for ownership/scope-check før delete.
export async function getI18nStringById(id: string): Promise<I18nString | null> {
  const [row] = await db.select().from(i18nStrings).where(eq(i18nStrings.id, id)).limit(1);
  return row ?? null;
}

export async function deleteI18nString(id: string): Promise<boolean> {
  const result = await db.delete(i18nStrings).where(eq(i18nStrings.id, id));
  return (result.rowCount ?? 0) > 0;
}

// Task #927 — bulk import. Tar inn en liste {locale, key, value} for én
// scope (frontId eller NULL=global). Tom/whitespace value betyr "slett
// override" (faller tilbake til DEFAULT). Returnerer counts pr. operasjon.
export async function bulkApplyI18nStrings(
  frontId: string | null,
  entries: Array<{ locale: string; key: string; value: string }>,
  updatedBy: string | null,
): Promise<{ upserted: number; deleted: number; skipped: number }> {
  let upserted = 0;
  let deleted = 0;
  let skipped = 0;
  // Last eksisterende rader for scope én gang så vi kan finne IDer for
  // sletting uten å spørre per rad.
  const existing = await listI18nStrings(frontId);
  const existingByKey = new Map<string, I18nString>();
  for (const r of existing) existingByKey.set(`${r.locale}|${r.key}`, r);

  for (const entry of entries) {
    const trimmed = (entry.value ?? "").trim();
    const compositeKey = `${entry.locale}|${entry.key}`;
    if (trimmed === "") {
      const existingRow = existingByKey.get(compositeKey);
      if (existingRow) {
        await deleteI18nString(existingRow.id);
        deleted += 1;
      } else {
        skipped += 1;
      }
      continue;
    }
    await upsertI18nString({
      frontId,
      locale: entry.locale,
      key: entry.key,
      value: trimmed,
      updatedBy,
    });
    upserted += 1;
  }
  return { upserted, deleted, skipped };
}

// Slå sammen DEFAULT_I18N_STRINGS + global (frontId=NULL) + per-front
// overrides til én flat map. Brukes av storefront /i18n-endepunktet.
export async function resolveI18nForFront(
  frontId: string,
  locale: string,
): Promise<Record<string, string>> {
  const [globalRows, frontRows] = await Promise.all([
    listI18nStrings(null, locale),
    listI18nStrings(frontId, locale),
  ]);
  const out: Record<string, string> = {};
  for (const r of globalRows) out[r.key] = r.value;
  for (const r of frontRows) out[r.key] = r.value; // overrides global
  return out;
}
