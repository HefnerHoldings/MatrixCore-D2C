// Task #2297 — Daglig volum-aggregering for kontrakts-priser.
//
// Slår opp solgt volum (sum quantity) per (account, product, year) fra
// `orders` + linje-snapshots. Oppdaterer `contract_pricing_agreements`
// med ny `current_volume` og `current_tier_min_volume` så pris-resolveren
// kan bruke korrekt trinn ved neste ordre.
//
// Best-effort: hvis order-line-tabellen ikke eksisterer, hopper jobben
// over uten å feile.

import { sql } from "drizzle-orm";
import { db } from "../../db";
import { contractPricingAgreements, type ContractTier } from "@shared/schema";
import { eq } from "drizzle-orm";
import { logger } from "../../logger";

function pickTier(tiers: ContractTier[], volume: number): number {
  const eligible = tiers.filter((t) => t.minVolume <= volume).sort((a, b) => b.minVolume - a.minVolume);
  return eligible[0]?.minVolume ?? 0;
}

export async function recomputeContractVolumes(): Promise<{ updated: number }> {
  let updated = 0;
  const agreements = await db.select().from(contractPricingAgreements).where(eq(contractPricingAgreements.status, "active"));
  for (const a of agreements) {
    let volume = 0;
    try {
      const result = await db.execute<{ qty: number | string | null }>(sql`
        SELECT COALESCE(SUM(quantity), 0)::int AS qty
          FROM order_items
          JOIN orders ON orders.id = order_items.order_id
         WHERE (orders.metadata->>'business_account_id') = ${a.businessAccountId}
           AND order_items.product_id = ${a.productId}
           AND EXTRACT(YEAR FROM orders.created_at)::int = ${a.year}
      `);
      volume = Number(result.rows?.[0]?.qty ?? 0);
    } catch (err) {
      logger.warn("[B2B/volume] recompute skipped (likely missing order_items)", { err: (err as Error).message });
      return { updated };
    }
    const tierMin = pickTier((a.tiers as ContractTier[]) ?? [], volume);
    if (volume !== a.currentVolume || tierMin !== a.currentTierMinVolume) {
      await db.update(contractPricingAgreements)
        .set({ currentVolume: volume, currentTierMinVolume: tierMin, updatedAt: new Date() })
        .where(eq(contractPricingAgreements.id, a.id));
      updated++;
    }
  }
  return { updated };
}
