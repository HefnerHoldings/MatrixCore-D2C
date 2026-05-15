// Task #2372 — Lønnsomhetsmotor Fase 1: read-only resolver.
//
// Resolusjons-prinsipp: mest spesifikke match vinner. For hver komponent-type
// rangeres kandidatene etter (product+channel+method+cycle) > (product+channel+method)
// > (product+channel) > (product) > arvet fra category/brand >
// product_economics-shim. Første treff per komponent-type vinner.
//
// Alle øre-felter er ØRE. amount_pct er prosent (12.5 = 12,5 %).
import { sql } from "drizzle-orm";
import { db } from "../../db";
import {
  productCostComponents,
  shippingRateCards,
  pspFeeSchedules,
  pricingRules,
  type CostComponentType,
  type ProfitChannel,
  type FulfillmentMethod,
  type PricingRule,
} from "@shared/schema";
import { products } from "@shared/schema";
import { productEconomics } from "@shared/schema";
import { eq } from "drizzle-orm";

export interface ProfitScenario {
  channel: ProfitChannel;
  fulfillmentMethod: FulfillmentMethod;
  cycleIndex?: number | null;
  quantity?: number;
  paymentMethod?: { provider: string; scheme: string; currency?: string };
  shippingZone?: string;
  originWarehouseId?: string | null;
  originCountry?: string | null;
  segment?: string | null;
}

export interface CostStackLine {
  componentType: CostComponentType | "psp_fee_resolved" | "shipping_resolved";
  amountOre: number;
  source: string;
  detail?: string;
  componentId?: string | null;
  fromFallback?: boolean;
}

export interface CostStack {
  productId: string;
  scenario: ProfitScenario;
  lines: CostStackLine[];
  totalCostOre: number;
  fellBackToProductEconomics: boolean;
  warnings: string[];
}

interface ScoredComponent {
  row: typeof productCostComponents.$inferSelect;
  score: number;
}

// Match-score: høyere = mer spesifikk. Returner null om ingen match.
function scoreComponent(
  row: typeof productCostComponents.$inferSelect,
  productId: string,
  scenario: ProfitScenario,
  productCategoryId: string | null,
  productBrandId: string | null,
): number | null {
  let score = 0;

  // Scope: product > category > brand > tenant-wide.
  if (row.productId === productId) score += 1000;
  else if (row.categoryId && productCategoryId && row.categoryId === productCategoryId) score += 500;
  else if (row.brandId && productBrandId && row.brandId === productBrandId) score += 250;
  else if (!row.productId && !row.categoryId && !row.brandId) score += 100;
  else return null;

  // Channel.
  if (row.channel === scenario.channel) score += 80;
  else if (row.channel === "all") score += 10;
  else return null;

  // Fulfillment.
  if (row.fulfillmentMethod === scenario.fulfillmentMethod) score += 40;
  else if (row.fulfillmentMethod === "all") score += 5;
  else return null;

  // Cycle.
  const cycle = scenario.cycleIndex ?? null;
  if (row.cycleIndex !== null && row.cycleIndex !== undefined) {
    if (cycle !== null && cycle === row.cycleIndex) score += 30;
    else return null;
  } else if (row.cycleIndexMin !== null && row.cycleIndexMin !== undefined) {
    if (cycle === null) return null;
    if (cycle < row.cycleIndexMin) return null;
    if (row.cycleIndexMax != null && cycle > row.cycleIndexMax) return null;
    score += 20;
  } else {
    score += 1;
  }

  // Effective dates: today must be inside [from, to].
  const today = new Date().toISOString().slice(0, 10);
  if (row.effectiveFrom && row.effectiveFrom > today) return null;
  if (row.effectiveTo && row.effectiveTo < today) return null;

  return score;
}

interface ProductLookup {
  id: string;
  brandId: string | null;
  category: string | null;
  tenantId: string | null;
  weightGrams: number | null;
  costPriceOre: number | null;
  basePriceOre: number | null;
  slug: string;
}

async function loadProduct(productId: string): Promise<ProductLookup | null> {
  const rows = await db
    .select({
      id: products.id,
      brandId: products.brandId,
      category: products.category,
      tenantId: products.tenantId,
      weightGrams: products.weightGrams,
      costPriceOre: products.costPriceOre,
      basePriceOre: products.basePriceOre,
      slug: products.slug,
    })
    .from(products)
    .where(eq(products.id, productId))
    .limit(1);
  return rows[0] ?? null;
}

function pctOf(amountOre: number, pct: number): number {
  return Math.round(amountOre * (pct / 100));
}

// Pure helpers — eksportert for unit-tester. Ingen DB-tilgang.
export function computePspFeeOre(
  amountOre: number,
  fixedFeeOre: number,
  percentFee: number,
  minFeeOre?: number | null,
  maxFeeOre?: number | null,
): number {
  let fee = fixedFeeOre + Math.round(amountOre * (percentFee / 100));
  if (minFeeOre != null && fee < minFeeOre) fee = minFeeOre;
  if (maxFeeOre != null && fee > maxFeeOre) fee = maxFeeOre;
  return fee;
}

export function computeShippingOre(
  weightGrams: number,
  baseCostOre: number,
  perKgOre: number,
  fuelSurchargePct: number,
): number {
  const weightCost = Math.round((weightGrams / 1000) * perKgOre);
  const subtotal = baseCostOre + weightCost;
  const fuel = Math.round(subtotal * (fuelSurchargePct / 100));
  return subtotal + fuel;
}

export function priceForTargetMarginOre(totalCostOre: number, targetMarginPct: number): number {
  const marginFraction = targetMarginPct / 100;
  if (marginFraction >= 1) return totalCostOre * 10; // sikkerhets-cap
  if (marginFraction <= -10) return Math.max(0, totalCostOre);
  return Math.round(totalCostOre / (1 - marginFraction));
}

export async function resolveCostStack(
  productId: string,
  scenario: ProfitScenario,
  options: { priceForPctOre?: number } = {},
): Promise<CostStack> {
  const product = await loadProduct(productId);
  if (!product) {
    return {
      productId,
      scenario,
      lines: [],
      totalCostOre: 0,
      fellBackToProductEconomics: false,
      warnings: [`Produkt ${productId} finnes ikke`],
    };
  }

  const tenantId = product.tenantId;
  const candidates = await db
    .select()
    .from(productCostComponents)
    .where(
      tenantId
        ? sql`(${productCostComponents.tenantId} = ${tenantId} OR ${productCostComponents.tenantId} IS NULL)`
        : sql`1=1`,
    );

  // Ranger pr. component-type.
  const byType = new Map<string, ScoredComponent>();
  for (const row of candidates) {
    const score = scoreComponent(row, productId, scenario, null, product.brandId);
    if (score === null) continue;
    const existing = byType.get(row.componentType);
    if (!existing || score > existing.score) {
      byType.set(row.componentType, { row, score });
    }
  }

  const lines: CostStackLine[] = [];
  const warnings: string[] = [];
  const priceForPct = options.priceForPctOre ?? product.basePriceOre ?? 0;

  for (const { row } of Array.from(byType.values())) {
    let amount = 0;
    if (row.amountOre != null) {
      amount = row.amountOre;
    } else if (row.amountPct != null) {
      amount = pctOf(priceForPct, Number(row.amountPct));
    }
    lines.push({
      componentType: row.componentType as CostComponentType,
      amountOre: amount,
      source: row.source,
      componentId: row.id,
      detail: row.notes ?? undefined,
    });
  }

  // Resolved shipping (rate-card) lagres separat fra eventuell fulfillment-rad.
  if (scenario.shippingZone) {
    const ship = await resolveShipping(scenario, product.weightGrams ?? 0, tenantId);
    if (ship) {
      lines.push(ship);
    }
  }

  // PSP-fee fra schedule når paymentMethod er gitt.
  if (scenario.paymentMethod) {
    const psp = await resolvePspFee(priceForPct, scenario.paymentMethod, tenantId);
    if (psp) {
      lines.push(psp);
    }
  }

  // Fall-back: hvis ingen cogs ble funnet, bruk products.cost_price_ore.
  let fellBack = false;
  if (!byType.has("cogs") && product.costPriceOre != null && product.costPriceOre > 0) {
    lines.push({
      componentType: "cogs",
      amountOre: product.costPriceOre,
      source: "products.cost_price_ore",
      fromFallback: true,
      detail: "Fallback — ingen cost-component definert",
    });
    fellBack = true;
  }

  // Fall-back fra product_economics for abo når kanalen er subscription
  // og vi ikke har subscription-spesifikke komponenter.
  if (scenario.channel === "subscription" && !byType.has("fulfillment")) {
    const econ = await db.select().from(productEconomics).where(eq(productEconomics.productSlug, product.slug)).limit(1);
    if (econ[0]) {
      const isCycle1 = (scenario.cycleIndex ?? 1) === 1;
      const shipping = isCycle1 ? econ[0].shippingCostIntro : econ[0].shippingCostRecurring;
      lines.push({
        componentType: "fulfillment",
        amountOre: shipping,
        source: "product_economics",
        fromFallback: true,
        detail: isCycle1 ? "Abo-intro frakt (fallback)" : "Abo-recurring frakt (fallback)",
      });
      if (!byType.has("cogs") && econ[0].cogsPerUnit > 0) {
        // Erstatt evt. tidligere fallback-cogs med øko-versjonen.
        const prevCogs = lines.findIndex((l) => l.componentType === "cogs");
        const cogsLine: CostStackLine = {
          componentType: "cogs",
          amountOre: econ[0].cogsPerUnit,
          source: "product_economics",
          fromFallback: true,
          detail: "Cogs fra product_economics (fallback)",
        };
        if (prevCogs >= 0) lines[prevCogs] = cogsLine;
        else lines.push(cogsLine);
      }
      fellBack = true;
    }
  }

  const totalCostOre = lines.reduce((sum, l) => sum + l.amountOre, 0);

  return {
    productId,
    scenario,
    lines,
    totalCostOre,
    fellBackToProductEconomics: fellBack,
    warnings,
  };
}

export async function resolveShipping(
  scenario: ProfitScenario,
  weightGrams: number,
  tenantId: string | null,
): Promise<CostStackLine | null> {
  if (!scenario.shippingZone) return null;
  const rows = await db.select().from(shippingRateCards).where(
    tenantId
      ? sql`(${shippingRateCards.tenantId} = ${tenantId} OR ${shippingRateCards.tenantId} IS NULL)`
      : sql`1=1`,
  );

  const today = new Date().toISOString().slice(0, 10);
  const candidates = rows.filter((r) => {
    if (r.destinationZone !== scenario.shippingZone) return false;
    if (weightGrams < r.weightMinGrams || weightGrams > r.weightMaxGrams) return false;
    if (r.effectiveFrom && r.effectiveFrom > today) return false;
    if (r.effectiveTo && r.effectiveTo < today) return false;
    return true;
  });

  // Score: opprinnelse-match veier tyngst.
  let best: { row: typeof shippingRateCards.$inferSelect; score: number } | null = null;
  for (const row of candidates) {
    let score = 1;
    if (scenario.originWarehouseId && row.originWarehouseId === scenario.originWarehouseId) score += 100;
    if (scenario.originCountry && row.originCountry === scenario.originCountry) score += 50;
    if (!best || score > best.score) best = { row, score };
  }

  if (!best) return null;
  const r = best.row;
  const weightCost = Math.round((weightGrams / 1000) * r.perKgOre);
  const subtotal = r.baseCostOre + weightCost;
  const fuel = Math.round(subtotal * (Number(r.fuelSurchargePct) / 100));
  const total = subtotal + fuel;
  return {
    componentType: "shipping_resolved",
    amountOre: total,
    source: "rate_card",
    detail: `${r.carrier}/${r.serviceCode} sone ${r.destinationZone}, ${weightGrams} g`,
    componentId: r.id,
  };
}

export async function resolvePspFee(
  amountOre: number,
  payment: { provider: string; scheme: string; currency?: string },
  tenantId: string | null,
): Promise<CostStackLine | null> {
  const currency = payment.currency ?? "NOK";
  const today = new Date().toISOString().slice(0, 10);
  const rows = await db
    .select()
    .from(pspFeeSchedules)
    .where(sql`
      ${pspFeeSchedules.provider} = ${payment.provider}
      AND ${pspFeeSchedules.scheme} = ${payment.scheme}
      AND ${pspFeeSchedules.currency} = ${currency}
      AND (${pspFeeSchedules.tenantId} = ${tenantId ?? null} OR ${pspFeeSchedules.tenantId} IS NULL)
      AND (${pspFeeSchedules.effectiveFrom} IS NULL OR ${pspFeeSchedules.effectiveFrom} <= ${today})
      AND (${pspFeeSchedules.effectiveTo} IS NULL OR ${pspFeeSchedules.effectiveTo} >= ${today})
    `)
    .limit(1);
  if (!rows[0]) return null;
  const r = rows[0];
  let fee = r.fixedFeeOre + Math.round(amountOre * (Number(r.percentFee) / 100));
  if (r.minFeeOre != null && fee < r.minFeeOre) fee = r.minFeeOre;
  if (r.maxFeeOre != null && fee > r.maxFeeOre) fee = r.maxFeeOre;
  return {
    componentType: "psp_fee_resolved",
    amountOre: fee,
    source: "psp_schedule",
    detail: `${r.provider}/${r.scheme} ${r.fixedFeeOre} øre + ${r.percentFee}%`,
    componentId: r.id,
  };
}

export async function computePriceForMargin(
  productId: string,
  scenario: ProfitScenario,
  targetMarginPct: number,
): Promise<{ recommendedPriceOre: number; costStack: CostStack; warnings: PricingRuleEvaluation[] }> {
  // Iterer 2 ganger fordi pct-baserte komponenter (PSP, % fees) avhenger av prisen.
  let price = 0;
  let stack: CostStack | null = null;
  for (let i = 0; i < 3; i++) {
    stack = await resolveCostStack(productId, scenario, { priceForPctOre: price || undefined });
    const marginFraction = targetMarginPct / 100;
    if (marginFraction >= 1) {
      price = stack.totalCostOre * 10;
    } else {
      price = Math.round(stack.totalCostOre / (1 - marginFraction));
    }
  }
  const warnings = await evaluatePricingRules(productId, scenario, price);
  return { recommendedPriceOre: price, costStack: stack!, warnings };
}

export async function computeMarginAtPrice(
  productId: string,
  scenario: ProfitScenario,
  priceOre: number,
): Promise<{ marginOre: number; marginPct: number; costStack: CostStack; warnings: PricingRuleEvaluation[] }> {
  const costStack = await resolveCostStack(productId, scenario, { priceForPctOre: priceOre });
  const marginOre = priceOre - costStack.totalCostOre;
  const marginPct = priceOre > 0 ? (marginOre / priceOre) * 100 : 0;
  const warnings = await evaluatePricingRules(productId, scenario, priceOre);
  return { marginOre, marginPct, costStack, warnings };
}

export async function previewSubscriptionLifecycle(
  productId: string,
  scenario: ProfitScenario,
  cycles: number,
): Promise<Array<{ cycleIndex: number; costStack: CostStack; suggestedPriceOre: number; marginOre: number }>> {
  const product = await loadProduct(productId);
  const out: Array<{ cycleIndex: number; costStack: CostStack; suggestedPriceOre: number; marginOre: number }> = [];
  for (let c = 1; c <= cycles; c++) {
    const cycleScenario: ProfitScenario = { ...scenario, channel: "subscription", cycleIndex: c };
    const price = product?.basePriceOre ?? 0;
    const stack = await resolveCostStack(productId, cycleScenario, { priceForPctOre: price });
    out.push({
      cycleIndex: c,
      costStack: stack,
      suggestedPriceOre: price,
      marginOre: price - stack.totalCostOre,
    });
  }
  return out;
}

export interface PricingRuleEvaluation {
  rule: PricingRule;
  violated: boolean;
  reason: string;
}

// Aggregerer en liste av evaluations til boolske flagg som kallere
// (kampanje-publisering, B2B-quote-lagring) bruker for å gate.
export function summarizePricingRules(evaluations: PricingRuleEvaluation[]): {
  mustBlock: boolean;
  hasWarn: boolean;
  blockReasons: string[];
  warnReasons: string[];
} {
  const blockReasons: string[] = [];
  const warnReasons: string[] = [];
  for (const e of evaluations) {
    if (!e.violated) continue;
    if (e.rule.severity === "block") blockReasons.push(e.reason);
    else warnReasons.push(e.reason);
  }
  return {
    mustBlock: blockReasons.length > 0,
    hasWarn: warnReasons.length > 0,
    blockReasons,
    warnReasons,
  };
}

export async function evaluatePricingRules(
  productId: string,
  scenario: ProfitScenario,
  priceOre: number,
): Promise<PricingRuleEvaluation[]> {
  const product = await loadProduct(productId);
  if (!product) return [];
  const rules = await db
    .select()
    .from(pricingRules)
    .where(sql`${pricingRules.active} = true`);

  const today = new Date().toISOString().slice(0, 10);
  const stack = await resolveCostStack(productId, scenario, { priceForPctOre: priceOre });
  const marginOre = priceOre - stack.totalCostOre;
  const marginPct = priceOre > 0 ? (marginOre / priceOre) * 100 : 0;

  const out: PricingRuleEvaluation[] = [];
  for (const rule of rules) {
    if (rule.effectiveFrom && rule.effectiveFrom > today) continue;
    if (rule.effectiveTo && rule.effectiveTo < today) continue;
    // Scope-match.
    let scopeMatch = false;
    if (rule.scope === "tenant") scopeMatch = true;
    else if (rule.scope === "product" && rule.scopeId === productId) scopeMatch = true;
    else if (rule.scope === "brand" && rule.scopeId === product.brandId) scopeMatch = true;
    else if (rule.scope === "category" && rule.scopeId === product.category) scopeMatch = true;
    if (!scopeMatch) continue;
    if (rule.channel !== "all" && rule.channel !== scenario.channel) continue;
    if (rule.fulfillmentMethod !== "all" && rule.fulfillmentMethod !== scenario.fulfillmentMethod) continue;
    const cycle = scenario.cycleIndex ?? null;
    if (rule.cycleIndexMin != null && (cycle == null || cycle < rule.cycleIndexMin)) continue;
    if (rule.cycleIndexMax != null && (cycle == null || cycle > rule.cycleIndexMax)) continue;

    let violated = false;
    const reasons: string[] = [];
    if (rule.minMarginPct != null && marginPct < Number(rule.minMarginPct)) {
      violated = true;
      reasons.push(`Margin ${marginPct.toFixed(1)}% < min ${rule.minMarginPct}%`);
    }
    if (rule.minPriceOre != null && priceOre < rule.minPriceOre) {
      violated = true;
      reasons.push(`Pris ${priceOre} øre < min ${rule.minPriceOre} øre`);
    }
    out.push({ rule, violated, reason: reasons.join("; ") || "OK" });
  }
  return out;
}

// Task #2374 — Validering av kampanje-rabatt før publisering. Henter alle
// produkter som annonseres av kampanjen, og kjører pricing-rules pr.
// (produkt, kanal). Returnerer per-produkt-status så UI kan vise
// "ekskluder ulønnsomme"-knapp.
export interface CampaignDiscountValidation {
  campaignId: string;
  perProduct: Array<{
    productId: string;
    priceOre: number;
    marginOre: number;
    marginPct: number;
    evaluations: PricingRuleEvaluation[];
    mustBlock: boolean;
    hasWarn: boolean;
  }>;
  mustBlock: boolean;
  hasWarn: boolean;
}

export async function validateCampaignDiscount(
  campaignId: string,
  channel: ProfitChannel = "b2c",
): Promise<CampaignDiscountValidation> {
  // Hent alle creatives knyttet til kampanjen. Produkt utledes via
  // generation_context.productId eller landing_page_url ↔ products.slug.
  const rows = await db.execute(sql`
    SELECT ac.id, p.id as product_id, p.base_price_ore
    FROM ad_creatives ac
    LEFT JOIN products p ON (
      (ac.generation_context->>'productId') = p.id
      OR (ac.landing_page_url IS NOT NULL AND ac.landing_page_url ILIKE '%' || p.slug || '%')
    )
    WHERE ac.campaign_id = ${campaignId}
  `);
  type Row = {
    id: string;
    product_id: string | null;
    base_price_ore: number | null;
  };
  const list = ((rows as { rows?: Row[] }).rows ?? (rows as unknown as Row[])) || [];
  const perProduct: CampaignDiscountValidation["perProduct"] = [];
  for (const r of list) {
    if (!r.product_id || !r.base_price_ore) continue;
    const priceOre = r.base_price_ore;
    const stack = await resolveCostStack(r.product_id, { channel, fulfillmentMethod: "all" }, { priceForPctOre: priceOre });
    const marginOre = priceOre - stack.totalCostOre;
    const marginPct = priceOre > 0 ? (marginOre / priceOre) * 100 : 0;
    const evaluations = await evaluatePricingRules(r.product_id, { channel, fulfillmentMethod: "all" }, priceOre);
    const summary = summarizePricingRules(evaluations);
    perProduct.push({
      productId: r.product_id,
      priceOre,
      marginOre,
      marginPct,
      evaluations,
      mustBlock: summary.mustBlock,
      hasWarn: summary.hasWarn,
    });
  }
  return {
    campaignId,
    perProduct,
    mustBlock: perProduct.some((p) => p.mustBlock),
    hasWarn: perProduct.some((p) => p.hasWarn),
  };
}
