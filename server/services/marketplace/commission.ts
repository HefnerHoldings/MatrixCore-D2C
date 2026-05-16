// Task #2492 — Marketplace MVP-1: kommisjons-motor.
// Beregner per-line splitt mellom vendor og plattform basert på regler i
// `vendor_commission_rules`. Mest spesifikk regel vinner: kategori-match
// foran vendor-default, faller til `vendors.default_commission_bps`.

import { and, eq } from "drizzle-orm";
import { db } from "../../db";
import { vendors, vendorCommissionRules } from "@shared/schema";

export interface CommissionInput {
  tenantId: string;
  vendorId: string;
  /** Optional category slug for spesifikk regel-oppslag. */
  categorySlug?: string | null;
  /** Brutto linje-beløp i øre (unit_price * quantity). */
  lineTotalOre: number;
}

export interface CommissionSplit {
  vendorAmountOre: number;
  platformCommissionOre: number;
  commissionBps: number;
  ruleSource: "category" | "vendor_default" | "fallback";
}

/**
 * Resolve commission for a single line item. Always returns a split
 * (faller til 1500 bps = 15 % hvis vendor mangler — defensivt slik at
 * checkout aldri blokkeres på manglende konfig).
 */
export async function resolveCommission(input: CommissionInput): Promise<CommissionSplit> {
  const lineTotal = Math.max(0, Math.round(input.lineTotalOre));
  let bps: number | null = null;
  let source: CommissionSplit["ruleSource"] = "fallback";

  if (input.categorySlug) {
    const rows = await db.select().from(vendorCommissionRules).where(and(
      eq(vendorCommissionRules.tenantId, input.tenantId),
      eq(vendorCommissionRules.vendorId, input.vendorId),
      eq(vendorCommissionRules.categorySlug, input.categorySlug),
      eq(vendorCommissionRules.isActive, true),
    )).limit(1);
    if (rows[0]) { bps = rows[0].commissionBps; source = "category"; }
  }

  if (bps === null) {
    const vRows = await db.select({ d: vendors.defaultCommissionBps })
      .from(vendors).where(eq(vendors.id, input.vendorId)).limit(1);
    if (vRows[0]) { bps = vRows[0].d; source = "vendor_default"; }
  }

  if (bps === null) bps = 1500;

  const platformCommissionOre = Math.round((lineTotal * bps) / 10000);
  const vendorAmountOre = lineTotal - platformCommissionOre;
  return { vendorAmountOre, platformCommissionOre, commissionBps: bps, ruleSource: source };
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
      categorySlug: l.categorySlug ?? null,
      lineTotalOre: l.lineTotalOre,
    });
    result.set(l.lineId, split);
  }));
  return result;
}
