// Task #2374 — Adapter mellom annonse-publisering (Meta/Google/TikTok) og
// profit-engine sin `evaluatePricingRules`. Eksporterer en tynn shim som
// publisher-laget kan kalle uten å kjenne `ProfitScenario`.
//
// Returnerer `{ block, reason }` der `block=true` betyr at minst én aktiv
// pricing-regel med `severity='block'` ble brutt — annonsen skal IKKE
// publiseres. Warn-rules logges men blokkerer ikke.
import { sql } from "drizzle-orm";
import { db } from "../../db";
import { adCreatives } from "@shared/schema";
import { evaluatePricingRules, type PricingRuleEvaluation } from "./index";
import { logger } from "../../logger";

export interface PricingRuleVerdict {
  block: boolean;
  reason?: string;
  evaluations: PricingRuleEvaluation[];
}

export async function evaluatePricingRulesForCreative(
  creativeId: string,
  platform: string,
): Promise<PricingRuleVerdict> {
  // Forsøk å hente koblet produkt + pris fra creative-raden. Hvis vi ikke
  // har en konkret pris vi annonserer (rabatt-prosent, dynamic), faller
  // vi tilbake til base-pris og bruker den som referanse.
  // Vi henter produkt-id via studio_project (`ad_creative_studio_projects.product_id`)
  // hvis tilgjengelig, ellers prøver vi å matche `landing_page_url` mot
  // products.slug. Gracefully no-op hvis ingen produkt kan utledes.
  const rows = await db.execute(sql`
    SELECT ac.id, ac.studio_project_id, ac.landing_page_url, ac.generation_context,
           p.id as product_id, p.base_price_ore
    FROM ad_creatives ac
    LEFT JOIN products p ON (
      (ac.generation_context->>'productId') = p.id
      OR (ac.landing_page_url IS NOT NULL AND ac.landing_page_url ILIKE '%' || p.slug || '%')
    )
    WHERE ac.id = ${creativeId}
    LIMIT 1
  `);
  type Row = {
    id: string;
    product_id: string | null;
    base_price_ore: number | null;
  };
  const r = ((rows as { rows?: Row[] }).rows ?? (rows as unknown as Row[]))[0];
  if (!r || !r.product_id || !r.base_price_ore) {
    return { block: false, evaluations: [] };
  }
  // Task #2410 — Konsulter unified-resolveren først (bak
  // UNIFIED_PRICING_ENABLED). channel="campaign" så kampanje-spesifikke
  // prislister/kontrakter kan stramme inn referanseprisen vi sjekker
  // pricing-rules mot. Faller tilbake til base_price_ore ved null.
  const channel: "b2c" | "all" =
    platform === "tiktok" || platform === "meta" || platform === "google" ? "b2c" : "all";
  let priceOre = r.base_price_ore;
  try {
    const { tryResolveUnifiedPrice } = await import("./unified-pricing-shim");
    const unified = await tryResolveUnifiedPrice({
      productId: r.product_id,
      quantity: 1,
      channel: "campaign",
    });
    if (unified) priceOre = unified.unitPriceOre;
  } catch (err) {
    logger.warn("ProfitEngine", "Unified-resolver feilet for creative pricing-rule-eval; bruker base", {
      creativeId,
      error: String(err),
    });
  }
  const evaluations = await evaluatePricingRules(
    r.product_id,
    { channel: platform === "tiktok" || platform === "meta" || platform === "google" ? "b2c" : "all", fulfillmentMethod: "all" },
    priceOre,
  );
  const blocked = evaluations.find((e) => e.violated && e.rule.severity === "block");
  if (blocked) {
    logger.warn("ProfitEngine", "Pricing-rule blokkerte creative-publisering", {
      creativeId,
      platform,
      ruleId: blocked.rule.id,
      reason: blocked.reason,
    });
    return { block: true, reason: blocked.reason, evaluations };
  }
  return { block: false, evaluations };
}
