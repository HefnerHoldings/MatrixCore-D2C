// Task #2492 / #2873 — Marketplace: kommisjons-motor.
// Beregner per-line splitt mellom vendor og plattform basert på regler i
// `vendor_commission_rules`. Mest spesifikk regel vinner:
//   product > category > vendor_default > 1500 bps fallback.
//
// Task #2873 utvider regelen med:
//   - `minAmountOre`: gulv pr. linje for plattform-kommisjon (sikrer
//     minimums-inntekt pr. lavpris-vare).
//   - `tierRules`:  staffing — [{thresholdOre, bps}] hvor bps som matcher
//     høyeste threshold <= lineTotal velges. Tillater f.eks 15 % under
//     10 000 NOK og 10 % over. Hvis tier-array er satt overstyrer den
//     regelens `commissionBps`.

import { and, eq } from "drizzle-orm";
import { db } from "../../db";
import { vendors, vendorCommissionRules } from "@shared/schema";

export interface CommissionInput {
  tenantId: string;
  vendorId: string;
  /** Optional category slug for spesifikk regel-oppslag. */
  categorySlug?: string | null;
  /** Optional product id for produkt-spesifikk regel. */
  productId?: string | null;
  /** Brutto linje-beløp i øre (unit_price * quantity). */
  lineTotalOre: number;
}

export interface CommissionSplit {
  vendorAmountOre: number;
  platformCommissionOre: number;
  commissionBps: number;
  ruleSource: "product" | "category" | "vendor_default" | "fallback";
  /** Audit-trail-fields: hvilken regel som ble valgt + om floor traff. */
  ruleId?: string;
  appliedTier?: { thresholdOre: number; bps: number } | null;
  flooredToMin?: boolean;
}

interface TierRule { thresholdOre: number; bps: number }

function parseTierRules(raw: unknown): TierRule[] | null {
  if (!Array.isArray(raw)) return null;
  const out: TierRule[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const t = (item as Record<string, unknown>).thresholdOre;
    const b = (item as Record<string, unknown>).bps;
    if (typeof t !== "number" || typeof b !== "number") continue;
    out.push({ thresholdOre: Math.max(0, Math.round(t)), bps: Math.max(0, Math.round(b)) });
  }
  if (out.length === 0) return null;
  out.sort((a, b) => a.thresholdOre - b.thresholdOre);
  return out;
}

function pickTierBps(tiers: TierRule[], lineTotalOre: number): TierRule | null {
  let chosen: TierRule | null = null;
  for (const t of tiers) {
    if (t.thresholdOre <= lineTotalOre) chosen = t; else break;
  }
  return chosen;
}

interface ResolvedRule {
  source: CommissionSplit["ruleSource"];
  bps: number;
  minAmountOre: number;
  tiers: TierRule[] | null;
  ruleId?: string;
}

async function pickRule(input: CommissionInput): Promise<ResolvedRule | null> {
  // 1) Produkt-spesifikk regel.
  if (input.productId) {
    const rows = await db.select().from(vendorCommissionRules).where(and(
      eq(vendorCommissionRules.tenantId, input.tenantId),
      eq(vendorCommissionRules.vendorId, input.vendorId),
      eq(vendorCommissionRules.productId, input.productId),
      eq(vendorCommissionRules.isActive, true),
    )).limit(1);
    if (rows[0]) {
      return {
        source: "product",
        bps: rows[0].commissionBps,
        minAmountOre: rows[0].minAmountOre ?? 0,
        tiers: parseTierRules(rows[0].tierRules),
        ruleId: rows[0].id,
      };
    }
  }
  // 2) Kategori-regel.
  if (input.categorySlug) {
    const rows = await db.select().from(vendorCommissionRules).where(and(
      eq(vendorCommissionRules.tenantId, input.tenantId),
      eq(vendorCommissionRules.vendorId, input.vendorId),
      eq(vendorCommissionRules.categorySlug, input.categorySlug),
      eq(vendorCommissionRules.isActive, true),
    )).limit(1);
    if (rows[0]) {
      return {
        source: "category",
        bps: rows[0].commissionBps,
        minAmountOre: rows[0].minAmountOre ?? 0,
        tiers: parseTierRules(rows[0].tierRules),
        ruleId: rows[0].id,
      };
    }
  }
  // 3) Vendor-default (fra vendors-tabellen).
  const vRows = await db.select({ d: vendors.defaultCommissionBps })
    .from(vendors).where(eq(vendors.id, input.vendorId)).limit(1);
  if (vRows[0]) {
    return { source: "vendor_default", bps: vRows[0].d, minAmountOre: 0, tiers: null };
  }
  return null;
}

/**
 * Resolve commission for a single line item. Returns en split selv om
 * vendor mangler — faller til 1500 bps slik at checkout aldri blokkeres
 * på manglende konfig.
 */
export async function resolveCommission(input: CommissionInput): Promise<CommissionSplit> {
  const lineTotal = Math.max(0, Math.round(input.lineTotalOre));
  const rule = await pickRule(input);
  let bps = rule?.bps ?? 1500;
  let source: CommissionSplit["ruleSource"] = rule?.source ?? "fallback";
  let appliedTier: TierRule | null = null;
  if (rule?.tiers) {
    const tier = pickTierBps(rule.tiers, lineTotal);
    if (tier) { bps = tier.bps; appliedTier = tier; }
  }
  let platformCommissionOre = Math.round((lineTotal * bps) / 10000);
  let flooredToMin = false;
  const min = rule?.minAmountOre ?? 0;
  if (min > 0 && platformCommissionOre < min && lineTotal > 0) {
    platformCommissionOre = Math.min(lineTotal, min);
    flooredToMin = true;
  }
  const vendorAmountOre = lineTotal - platformCommissionOre;
  return {
    vendorAmountOre,
    platformCommissionOre,
    commissionBps: bps,
    ruleSource: source,
    ruleId: rule?.ruleId,
    appliedTier,
    flooredToMin,
  };
}

/**
 * Helper for checkout-pipeline: tar et sett med linjer og returnerer
 * splittene parallelt. Linjer uten vendorId returneres med null-splitt.
 */
export async function resolveCommissionsForCart(
  tenantId: string,
  lines: Array<{
    lineId: string;
    vendorId: string | null;
    productId?: string | null;
    categorySlug?: string | null;
    lineTotalOre: number;
  }>,
): Promise<Map<string, CommissionSplit | null>> {
  const result = new Map<string, CommissionSplit | null>();
  await Promise.all(lines.map(async (l) => {
    if (!l.vendorId) { result.set(l.lineId, null); return; }
    const split = await resolveCommission({
      tenantId,
      vendorId: l.vendorId,
      productId: l.productId ?? null,
      categorySlug: l.categorySlug ?? null,
      lineTotalOre: l.lineTotalOre,
    });
    result.set(l.lineId, split);
  }));
  return result;
}
