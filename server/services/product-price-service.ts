// Task #1882 — Pris-mutasjons-tjeneste. Alle endringer av
// `products.base_price_ore` / `compare_at_price_ore` / `cost_price_ore`
// MÅ gå gjennom `updateProductPrice` slik at vi får en pris-historikk-rad
// pr. mutasjon. Historikken brukes til margin-trend-grafen i drawer'en
// og som revisjons-spor for hvem som endret pris og hvorfor.

import { db } from "../db";
import { products, productPriceHistory } from "@shared/schema/intelligence";
import { eq } from "drizzle-orm";
import { logger } from "../logger";
import { invalidateStorefrontProductsCache } from "../storage/storefront";

const TAG = "ProductPriceService";

export interface PriceUpdateInput {
  productId: string;
  basePriceOre?: number | null;
  compareAtPriceOre?: number | null;
  costPriceOre?: number | null;
  costBasisSource?: "manual" | "po_weighted_avg" | "import";
  actorId?: string;
  actorEmail?: string;
  reason?: string;
}

export interface PriceUpdateResult {
  changed: boolean;
  before: { basePriceOre: number | null; compareAtPriceOre: number | null; costPriceOre: number | null };
  after: { basePriceOre: number | null; compareAtPriceOre: number | null; costPriceOre: number | null };
}

/** Oppdater pris-feltene på et produkt og insert en historikk-rad
 *  hvis (og bare hvis) noen av de tre øre-verdiene faktisk endret seg.
 *  Idempotent: kall to ganger med samme input gir kun én history-rad. */
export async function updateProductPrice(input: PriceUpdateInput): Promise<PriceUpdateResult> {
  const [existing] = await db.select().from(products).where(eq(products.id, input.productId)).limit(1);
  if (!existing) {
    throw new Error(`updateProductPrice: produkt ${input.productId} finnes ikke`);
  }

  const before = {
    basePriceOre: existing.basePriceOre,
    compareAtPriceOre: existing.compareAtPriceOre,
    costPriceOre: existing.costPriceOre,
  };

  const next = {
    basePriceOre: input.basePriceOre === undefined ? before.basePriceOre : input.basePriceOre,
    compareAtPriceOre: input.compareAtPriceOre === undefined ? before.compareAtPriceOre : input.compareAtPriceOre,
    costPriceOre: input.costPriceOre === undefined ? before.costPriceOre : input.costPriceOre,
  };

  const changed =
    next.basePriceOre !== before.basePriceOre ||
    next.compareAtPriceOre !== before.compareAtPriceOre ||
    next.costPriceOre !== before.costPriceOre;

  if (!changed && !input.costBasisSource) {
    return { changed: false, before, after: next };
  }

  await db.update(products).set({
    basePriceOre: next.basePriceOre,
    compareAtPriceOre: next.compareAtPriceOre,
    costPriceOre: next.costPriceOre,
    ...(input.costBasisSource ? { costBasisSource: input.costBasisSource } : {}),
    updatedAt: new Date(),
  }).where(eq(products.id, input.productId));

  if (changed) {
    // Storefront-list-cachen (60s TTL) inkluderer pris pr. produkt — uten
    // invalidering her ville en pris-endring i admin trigget en stale visning
    // i opp til ett minutt. Cache-invalidation-lint
    // (`scripts/check-cache-invalidation.mjs`) håndhever dette kallet.
    invalidateStorefrontProductsCache();
    await db.insert(productPriceHistory).values({
      productId: input.productId,
      basePriceOre: next.basePriceOre,
      compareAtPriceOre: next.compareAtPriceOre,
      costPriceOre: next.costPriceOre,
      actorId: input.actorId,
      actorEmail: input.actorEmail,
      reason: input.reason,
    });
    logger.info(
      TAG,
      `updateProductPrice ${input.productId}: base ${before.basePriceOre}→${next.basePriceOre}, compareAt ${before.compareAtPriceOre}→${next.compareAtPriceOre}, cost ${before.costPriceOre}→${next.costPriceOre} (${input.reason ?? "no-reason"})`,
    );
  }

  return { changed, before, after: next };
}

/** Beregn margin (i prosent) for gitt produkt. Returnerer null når
 *  basis- eller kost-pris mangler. */
export function computeMarginPct(basePriceOre: number | null, costPriceOre: number | null): number | null {
  if (basePriceOre === null || costPriceOre === null) return null;
  if (basePriceOre <= 0) return null;
  return Number((((basePriceOre - costPriceOre) / basePriceOre) * 100).toFixed(1));
}
