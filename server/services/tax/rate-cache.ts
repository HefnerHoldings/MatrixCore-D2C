// Task #2493 — Tax-rate-cache. Refresher built-in EU/UK/NO-rater inn i
// `tax_rates`-tabellen så admin-UI kan vise dem. Eksterne providers
// (Avalara/TaxJar) cacher per-call siden satser kan variere på ZIP-nivå.

import { db } from "../../db";
import { and, eq, isNull, lte, sql } from "drizzle-orm";
import { taxRates, type TaxProductCategory } from "@shared/schema/tax";
import { logger } from "../../logger";
import { US_STATE_RATES } from "./built-in-us-sales-tax";

const TAG = "TaxEngine/RateCache";

export interface RefreshResult {
  inserted: number;
  updated: number;
  version: number;
}

export async function refreshTaxRates(): Promise<RefreshResult> {
  // Bump versjon — alle nye rader får samme versjon, gamle rader beholder sin.
  const verRow = await db.execute<{ max: number | null }>(sql`SELECT MAX(version)::int AS max FROM tax_rates`);
  const currentVersion = (verRow.rows[0]?.max ?? 0) + 1;

  let inserted = 0;
  let updated = 0;

  for (const seed of BUILT_IN_SEEDS) {
    const regionFilter = seed.region
      ? eq(taxRates.region, seed.region)
      : isNull(taxRates.region);
    const existing = await db
      .select()
      .from(taxRates)
      .where(and(
        eq(taxRates.countryCode, seed.countryCode),
        eq(taxRates.productCategory, seed.productCategory),
        eq(taxRates.providerId, seed.providerId),
        regionFilter,
        isNull(taxRates.postalCode),
      ))
      .orderBy(sql`valid_from DESC`)
      .limit(1);

    if (existing[0] && existing[0].rateBasisPoints === seed.rateBasisPoints) {
      // Allerede oppdatert — bump bare versjonsnummer.
      await db.update(taxRates)
        .set({ version: currentVersion })
        .where(eq(taxRates.id, existing[0].id));
      updated += 1;
      continue;
    }
    // Lukk evt. eksisterende sats.
    if (existing[0] && existing[0].validUntil === null) {
      await db.update(taxRates)
        .set({ validUntil: new Date() })
        .where(eq(taxRates.id, existing[0].id));
    }
    await db.insert(taxRates).values({
      countryCode: seed.countryCode,
      region: seed.region ?? null,
      productCategory: seed.productCategory,
      rateBasisPoints: seed.rateBasisPoints,
      providerId: seed.providerId,
      version: currentVersion,
      label: seed.label,
    });
    inserted += 1;
  }

  logger.info(TAG, `tax-rate refresh: inserted=${inserted}, updated=${updated}, version=${currentVersion}`);
  return { inserted, updated, version: currentVersion };
}

export async function getCachedRate(args: {
  countryCode: string;
  productCategory: TaxProductCategory;
  providerId?: string;
  region?: string | null;
}): Promise<number | null> {
  const regionFilter = args.region
    ? eq(taxRates.region, args.region)
    : isNull(taxRates.region);
  const rows = await db
    .select()
    .from(taxRates)
    .where(and(
      eq(taxRates.countryCode, args.countryCode.toUpperCase()),
      eq(taxRates.productCategory, args.productCategory),
      regionFilter,
      lte(taxRates.validFrom, new Date()),
    ))
    .orderBy(sql`valid_from DESC`)
    .limit(1);
  return rows[0]?.rateBasisPoints ?? null;
}

interface Seed {
  countryCode: string;
  region?: string | null;
  productCategory: TaxProductCategory;
  rateBasisPoints: number;
  providerId: string;
  label: string;
}

const EU_STANDARD: Record<string, number> = {
  AT: 2000, BE: 2100, BG: 2000, HR: 2500, CY: 1900, CZ: 2100, DK: 2500,
  EE: 2200, FI: 2550, FR: 2000, DE: 1900, GR: 2400, HU: 2700, IE: 2300,
  IT: 2200, LV: 2100, LT: 2100, LU: 1700, MT: 1800, NL: 2100, PL: 2300,
  PT: 2300, RO: 1900, SK: 2300, SI: 2200, ES: 2100, SE: 2500,
};

const BUILT_IN_SEEDS: Seed[] = [
  // NO
  { countryCode: "NO", productCategory: "standard", rateBasisPoints: 2500, providerId: "built-in-no-vat", label: "Norsk MVA standard" },
  { countryCode: "NO", productCategory: "food", rateBasisPoints: 1500, providerId: "built-in-no-vat", label: "Norsk MVA mat" },
  { countryCode: "NO", productCategory: "ebook", rateBasisPoints: 0, providerId: "built-in-no-vat", label: "Norsk MVA e-bok" },
  // GB
  { countryCode: "GB", productCategory: "standard", rateBasisPoints: 2000, providerId: "built-in-uk-vat", label: "UK VAT standard" },
  { countryCode: "GB", productCategory: "reduced", rateBasisPoints: 500, providerId: "built-in-uk-vat", label: "UK VAT redusert" },
  { countryCode: "GB", productCategory: "food", rateBasisPoints: 0, providerId: "built-in-uk-vat", label: "UK VAT mat 0 %" },
  // EU — kun standardrate her, kategorier overstyres i koden.
  ...["AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE"].map((c): Seed => ({
    countryCode: c,
    productCategory: "standard",
    rateBasisPoints: EU_STANDARD[c] ?? 2000,
    providerId: "built-in-eu-vat",
    label: `EU VAT standard (${c})`,
  })),
  // US — Task #2530. 50 stater + DC, state-rater i basis-punkter.
  // Region lagres som ISO 3166-2 (US-XX). Lokal tax (county/city)
  // håndteres av Avalara/TaxJar når tenanten har konfigurert det.
  ...Object.entries(US_STATE_RATES).map(([state, rate]): Seed => ({
    countryCode: "US",
    region: `US-${state}`,
    productCategory: "standard",
    rateBasisPoints: rate,
    providerId: "built-in-us-sales-tax",
    label: `US sales tax state (${state})`,
  })),
];
