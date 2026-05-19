// Task #2493 — Tax-engine for utland.
// Public API for skatte-motoren. Adapter-mønster der hver provider
// implementerer `TaxProvider`-interfacet. Service-laget velger provider
// basert på `tenant_tax_configs.country_code` for ordrens leveringsland,
// faller tilbake til built-in EU/UK/NO når intet er konfigurert.
//
// Sequential checkout-pipeline kaller `calculateTaxesForOrder` ETTER at
// ordren er opprettet og linjene er skrevet — vi snapshotter resultatet
// til `tax_calculations`. Resultatet endrer ikke `orders.order_value`
// (det er allerede inkludert MVA fra storefront-prisene), men gir
// regnskap/audit/OSS-rapport et eksakt spor.

import { db } from "../../db";
import { and, eq, sql } from "drizzle-orm";
import {
  taxRates,
  tenantTaxConfigs,
  tenantTaxRateOverrides,
  taxCalculations,
  type TaxProductCategory,
  type TaxProviderId,
  type InsertTaxCalculation,
  type TenantTaxRateOverride,
} from "@shared/schema/tax";
import { logger } from "../../logger";
import { builtInEuVatProvider } from "./built-in-eu-vat";
import { builtInUkVatProvider } from "./built-in-uk-vat";
import { builtInNoVatProvider } from "./built-in-no-vat";
import { builtInUsSalesTaxProvider } from "./built-in-us-sales-tax";
import { avalaraProvider } from "./avalara-adapter";
import { taxJarProvider } from "./taxjar-adapter";
import { validateVatNumber } from "./hmrc-vat-validation";

const TAG = "TaxEngine";

// ---------- Felles types ----------

export interface TaxAddress {
  countryCode: string;
  region?: string | null;
  postalCode?: string | null;
  city?: string | null;
}

export interface TaxLineRequest {
  orderItemId?: string | null;
  productCategory?: TaxProductCategory;
  // ØRE — beløp eks. MVA som satsen skal anvendes på.
  taxableAmountOre: number;
  quantity?: number;
  // For B2B reverse-charge: kundens validerte VAT-nr.
  customerVatNumber?: string | null;
}

export interface TaxLineResult {
  orderItemId?: string | null;
  productCategory: TaxProductCategory;
  taxableAmountOre: number;
  rateBasisPoints: number;
  taxAmountOre: number;
  reverseCharge: boolean;
  reportingScheme: string;
  providerResponse?: unknown;
}

export interface TaxCalculationResult {
  providerId: TaxProviderId;
  rateTableVersion: number;
  reportingScheme: string;
  lines: TaxLineResult[];
  totalTaxOre: number;
}

export interface TaxProvider {
  readonly id: TaxProviderId;
  readonly supportedCountries: ReadonlyArray<string> | "*";
  calculate(args: {
    address: TaxAddress;
    lines: TaxLineRequest[];
    isB2B: boolean;
    customerVatNumber?: string | null;
  }): Promise<TaxCalculationResult>;
}

// ---------- Provider-registry ----------

const REGISTRY: Record<TaxProviderId, TaxProvider> = {
  "built-in-eu-vat": builtInEuVatProvider,
  "built-in-uk-vat": builtInUkVatProvider,
  "built-in-no-vat": builtInNoVatProvider,
  "built-in-us-sales-tax": builtInUsSalesTaxProvider,
  avalara: avalaraProvider,
  taxjar: taxJarProvider,
  manual: {
    id: "manual",
    supportedCountries: "*",
    async calculate({ lines }) {
      // "Manual" provider — tar ikke standpunkt; admin satte sats på
      // ordren eller via tenant_tax_configs.manualOverrideBasisPoints.
      return {
        providerId: "manual",
        rateTableVersion: 1,
        reportingScheme: "none",
        lines: lines.map((l) => ({
          orderItemId: l.orderItemId ?? null,
          productCategory: l.productCategory ?? "standard",
          taxableAmountOre: l.taxableAmountOre,
          rateBasisPoints: 0,
          taxAmountOre: 0,
          reverseCharge: false,
          reportingScheme: "none",
        })),
        totalTaxOre: 0,
      };
    },
  },
};

export function getTaxProvider(id: TaxProviderId): TaxProvider {
  return REGISTRY[id] ?? REGISTRY["built-in-eu-vat"];
}

// ---------- Provider-valg per ordre ----------

export async function resolveProviderForCountry(args: {
  tenantId: string | null;
  countryCode: string;
}): Promise<{ provider: TaxProvider; manualOverrideBasisPoints: number | null; config: { id: string; registrationNumber: string | null } | null }> {
  const country = args.countryCode.toUpperCase();
  if (args.tenantId) {
    const cfgRows = await db
      .select()
      .from(tenantTaxConfigs)
      .where(and(eq(tenantTaxConfigs.tenantId, args.tenantId), eq(tenantTaxConfigs.countryCode, country)))
      .limit(1);
    const cfg = cfgRows[0];
    if (cfg && cfg.isEnabled) {
      return {
        provider: getTaxProvider(cfg.providerId as TaxProviderId),
        manualOverrideBasisPoints: cfg.manualOverrideBasisPoints ?? null,
        config: { id: cfg.id, registrationNumber: cfg.registrationNumber ?? null },
      };
    }
  }
  // Fallback: kjør built-in basert på land.
  if (country === "NO") return { provider: REGISTRY["built-in-no-vat"], manualOverrideBasisPoints: null, config: null };
  if (country === "GB") return { provider: REGISTRY["built-in-uk-vat"], manualOverrideBasisPoints: null, config: null };
  if (country === "US") return { provider: REGISTRY["built-in-us-sales-tax"], manualOverrideBasisPoints: null, config: null };
  if (EU_COUNTRIES.has(country)) return { provider: REGISTRY["built-in-eu-vat"], manualOverrideBasisPoints: null, config: null };
  // Ut-av-EØS uten konfig: 0 % MVA, regnes som eksport.
  return { provider: REGISTRY.manual, manualOverrideBasisPoints: null, config: null };
}

// ---------- Beregning + persist ----------

export async function calculateAndPersistTaxes(args: {
  orderId: string;
  tenantId: string | null;
  address: TaxAddress;
  lines: TaxLineRequest[];
  isB2B?: boolean;
  customerVatNumber?: string | null;
}): Promise<TaxCalculationResult> {
  const result = await calculateTaxes({
    tenantId: args.tenantId,
    address: args.address,
    lines: args.lines,
    isB2B: args.isB2B ?? false,
    customerVatNumber: args.customerVatNumber ?? null,
  });

  // Snapshot til tax_calculations.
  const inserts: InsertTaxCalculation[] = result.lines.map((l) => ({
    orderId: args.orderId,
    orderItemId: l.orderItemId ?? null,
    tenantId: args.tenantId ?? null,
    countryCode: args.address.countryCode.toUpperCase(),
    region: args.address.region ?? null,
    postalCode: args.address.postalCode ?? null,
    productCategory: l.productCategory,
    taxableAmountOre: l.taxableAmountOre,
    rateBasisPoints: l.rateBasisPoints,
    taxAmountOre: l.taxAmountOre,
    providerId: result.providerId,
    rateTableVersion: result.rateTableVersion,
    reportingScheme: l.reportingScheme,
    reverseCharge: l.reverseCharge,
    providerResponse: l.providerResponse as Record<string, unknown> | null,
  }));
  if (inserts.length > 0) {
    try {
      await db.insert(taxCalculations).values(inserts);
    } catch (err) {
      logger.error(TAG, "kunne ikke snapshot tax_calculations", { orderId: args.orderId, error: String(err) });
    }
  }

  return result;
}

export async function calculateTaxes(args: {
  tenantId: string | null;
  address: TaxAddress;
  lines: TaxLineRequest[];
  isB2B?: boolean;
  customerVatNumber?: string | null;
}): Promise<TaxCalculationResult> {
  const country = args.address.countryCode.toUpperCase();
  const { provider, manualOverrideBasisPoints } = await resolveProviderForCountry({
    tenantId: args.tenantId,
    countryCode: country,
  });

  // Task #2872 — Per-tenant per-kategori-overstyringer vinner over alt
  // annet. Hentes som map pr. (country, region, category) og brukes
  // til å erstatte rateBasisPoints på matchede linjer; ikke-matchede
  // linjer faller videre til provider-beregningen under.
  const categoryOverrides = await loadTenantRateOverrides({
    tenantId: args.tenantId,
    countryCode: country,
    region: args.address.region ?? null,
  });

  // Manuell overstyring fra tenant-config har høyest prioritet.
  if (manualOverrideBasisPoints !== null) {
    const lines = args.lines.map((l) => {
      const cat = (l.productCategory ?? "standard") as TaxProductCategory;
      // Per-kategori-override vinner over country-level manual override.
      const override = categoryOverrides.get(cat);
      const rate = override?.rateBasisPoints ?? manualOverrideBasisPoints;
      const scheme = override?.reportingScheme ?? (country === "NO" ? "no_vat" : "manual");
      return {
        orderItemId: l.orderItemId ?? null,
        productCategory: cat,
        taxableAmountOre: l.taxableAmountOre,
        rateBasisPoints: rate,
        taxAmountOre: Math.round((l.taxableAmountOre * rate) / 10_000),
        reverseCharge: false,
        reportingScheme: scheme,
      };
    });
    const version = await currentRateTableVersion(country, "manual");
    return {
      providerId: "manual",
      rateTableVersion: version,
      reportingScheme: country === "NO" ? "no_vat" : "manual",
      lines,
      totalTaxOre: lines.reduce((s, l) => s + l.taxAmountOre, 0),
    };
  }

  // B2B reverse-charge krever validert VAT-nummer (HMRC for UK, VIES for EU).
  // Hvis validering feiler eller ikke er tilgjengelig — fail-closed: vi
  // sender IKKE vat-nummeret videre til provideren, så reverse-charge
  // blir ikke gitt og normal MVA blir beregnet.
  let trustedVat: string | null = null;
  if (args.isB2B && args.customerVatNumber && args.customerVatNumber.trim().length > 0) {
    try {
      const v = await validateVatNumber({ countryCode: country, vatNumber: args.customerVatNumber });
      if (v.isValid) trustedVat = args.customerVatNumber;
      else logger.info(TAG, "B2B reverse-charge avvist — VAT-nr ikke gyldig", { country });
    } catch (err) {
      logger.warn(TAG, "VAT-validering feilet — fail-closed (ingen reverse-charge)", {
        country, error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  const result = await provider.calculate({
    address: args.address,
    lines: args.lines,
    isB2B: args.isB2B ?? false,
    customerVatNumber: trustedVat,
  });

  // Task #2872 — Påfør per-tenant per-kategori-overstyringer på matchede
  // linjer. Reverse-charge-linjer (B2B med validert VAT) lar vi være —
  // de skal være 0 % uavhengig av tenant-overstyring.
  if (categoryOverrides.size > 0) {
    let total = 0;
    const adjusted = result.lines.map((l) => {
      if (l.reverseCharge) {
        total += l.taxAmountOre;
        return l;
      }
      const ov = categoryOverrides.get(l.productCategory);
      if (!ov) {
        total += l.taxAmountOre;
        return l;
      }
      const taxAmountOre = Math.round((l.taxableAmountOre * ov.rateBasisPoints) / 10_000);
      total += taxAmountOre;
      return {
        ...l,
        rateBasisPoints: ov.rateBasisPoints,
        taxAmountOre,
        reportingScheme: ov.reportingScheme ?? l.reportingScheme,
      };
    });
    result.lines = adjusted;
    result.totalTaxOre = total;
  }

  // Overstyr rateTableVersion fra faktisk aktiv versjon i tax_rates.
  const liveVersion = await currentRateTableVersion(country, result.providerId);
  return liveVersion === null ? result : { ...result, rateTableVersion: liveVersion };
}

// Hent per-tenant per-kategori-overstyringer for (country, region).
// Region-spesifikke rader vinner over country-bare-rader (region IS NULL).
async function loadTenantRateOverrides(args: {
  tenantId: string | null;
  countryCode: string;
  region: string | null;
}): Promise<Map<TaxProductCategory, { rateBasisPoints: number; reportingScheme: string }>> {
  const out = new Map<TaxProductCategory, { rateBasisPoints: number; reportingScheme: string }>();
  if (!args.tenantId) return out;
  try {
    const rows = await db
      .select()
      .from(tenantTaxRateOverrides)
      .where(and(
        eq(tenantTaxRateOverrides.tenantId, args.tenantId),
        eq(tenantTaxRateOverrides.countryCode, args.countryCode.toUpperCase()),
      ));
    // To-pass: skriv først country-level (region NULL), så region-spesifikke
    // overskriver der de matcher.
    for (const r of rows as TenantTaxRateOverride[]) {
      if (r.region) continue;
      out.set(r.productCategory as TaxProductCategory, {
        rateBasisPoints: r.rateBasisPoints,
        reportingScheme: r.reportingScheme,
      });
    }
    if (args.region) {
      for (const r of rows as TenantTaxRateOverride[]) {
        if (r.region !== args.region) continue;
        out.set(r.productCategory as TaxProductCategory, {
          rateBasisPoints: r.rateBasisPoints,
          reportingScheme: r.reportingScheme,
        });
      }
    }
  } catch (err) {
    logger.warn(TAG, "kunne ikke lese tenant_tax_rate_overrides — fortsetter uten override", {
      tenantId: args.tenantId, country: args.countryCode, error: String(err),
    });
  }
  return out;
}

// Slår opp gjeldende max(version) i tax_rates for (country, provider).
// Returnerer null hvis ingen rader finnes (vi beholder da provider-default).
async function currentRateTableVersion(
  country: string,
  providerId: string,
): Promise<number | null> {
  try {
    const r = await db.execute<{ v: number | null }>(sql`
      SELECT MAX(version)::int AS v
        FROM tax_rates
       WHERE country_code = ${country.toUpperCase()}
         AND provider_id = ${providerId}
    `);
    const v = r.rows?.[0]?.v;
    return typeof v === "number" && v > 0 ? v : null;
  } catch {
    return null;
  }
}

// ---------- EU-medlemmer (sannhetskilde for OSS-routing) ----------

export const EU_COUNTRIES = new Set([
  "AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR",
  "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK",
  "SI", "ES", "SE",
]);

export const EEA_COUNTRIES = new Set([
  ...EU_COUNTRIES,
  "NO", "IS", "LI",
]);

export function isEu(country: string): boolean {
  return EU_COUNTRIES.has(country.toUpperCase());
}

export function isEea(country: string): boolean {
  return EEA_COUNTRIES.has(country.toUpperCase());
}

export function requiresCustomsDeclaration(destination: string, origin = "NO"): boolean {
  // Norge er ikke i EU-tollunion. Pakker ut av Norge til EU/UK/USA krever
  // CN22/CN23. Innen-Norge eller mellom EU-land som origin er IKKE
  // dekket av denne motoren.
  const o = origin.toUpperCase();
  const d = destination.toUpperCase();
  if (o === d) return false;
  if (o === "NO") return d !== "NO";
  if (isEu(o) && isEu(d)) return false;
  return true;
}

// ---------- Re-eksport av rate-cache helpers ----------

export { refreshTaxRates, getCachedRate } from "./rate-cache";
export { validateVatNumber } from "./hmrc-vat-validation";
export { generateOssReport } from "./oss-report";
export { renderOssReportCsv } from "./oss-report-csv";
export { generateCustomsDeclaration } from "./customs-declaration";

// Drizzle re-eksport for bekvemmelighet.
export { taxRates, tenantTaxConfigs, tenantTaxRateOverrides, taxCalculations };
