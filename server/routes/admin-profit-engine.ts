// Task #2372 — Admin-API for Lønnsomhetsmotoren (Fase 1).
//
// Tenant-scopet via req.tenantContext. CRUD for komponenter, rate-cards,
// PSP-fees og pricing-rules. Read-only beregnings-endepunkter for kalkulator-
// UI og ekstern bruk (Sales Engine Fase 3 vil kalle disse).
import type { Express, Request, Response } from "express";
import { z } from "zod";
import { sql, eq, and } from "drizzle-orm";
import { db } from "../db";
import {
  productCostComponents,
  shippingRateCards,
  pspFeeSchedules,
  pricingRules,
  insertProductCostComponentSchema,
  insertShippingRateCardSchema,
  insertPspFeeScheduleSchema,
  insertPricingRuleSchema,
  COST_COMPONENT_TYPES,
  PROFIT_CHANNELS,
  FULFILLMENT_METHODS,
  COST_COMPONENT_SOURCES,
  PRICING_RULE_SCOPES,
  PRICING_RULE_SEVERITIES,
} from "@shared/schema";
import { requireAdmin } from "../auth";
import { tenantScopeMiddleware } from "../middleware/tenant-scope";
import { logAudit } from "../audit";
import { logger } from "../logger";
import {
  resolveCostStack,
  computePriceForMargin,
  computeMarginAtPrice,
  previewSubscriptionLifecycle,
  evaluatePricingRules,
  validateCampaignDiscount,
  type ProfitScenario,
} from "../services/profit-engine";
import {
  computeLtvAdjustedCac,
  validateSubscriptionPrice,
  listLtvSegments,
  recomputeLtvSegments,
  setProductSegmentOverride,
  deleteProductSegmentOverride,
  DEFAULT_LTV_SEGMENTS,
} from "../services/profit-engine/ltv";

const scenarioSchema = z.object({
  channel: z.enum(PROFIT_CHANNELS),
  fulfillmentMethod: z.enum(FULFILLMENT_METHODS),
  cycleIndex: z.number().int().nullable().optional(),
  quantity: z.number().int().min(1).optional(),
  paymentMethod: z.object({
    provider: z.string(),
    scheme: z.string(),
    currency: z.string().optional(),
  }).optional(),
  shippingZone: z.string().optional(),
  originWarehouseId: z.string().nullable().optional(),
  originCountry: z.string().nullable().optional(),
  segment: z.string().nullable().optional(),
});

function parseScenario(q: Request["query"]): ProfitScenario {
  return {
    channel: (q.channel as ProfitScenario["channel"]) ?? "b2c",
    fulfillmentMethod: (q.fulfillmentMethod as ProfitScenario["fulfillmentMethod"]) ?? "own_warehouse",
    cycleIndex: q.cycleIndex ? parseInt(String(q.cycleIndex), 10) : null,
    shippingZone: q.shippingZone ? String(q.shippingZone) : undefined,
    originWarehouseId: q.originWarehouseId ? String(q.originWarehouseId) : null,
    originCountry: q.originCountry ? String(q.originCountry) : null,
    paymentMethod: q.pspProvider
      ? {
          provider: String(q.pspProvider),
          scheme: String(q.pspScheme ?? "card"),
          currency: q.pspCurrency ? String(q.pspCurrency) : "NOK",
        }
      : undefined,
  };
}

// ---------------------------------------------------------------------------
// Beregnings-endepunkter (read-only).
// ---------------------------------------------------------------------------
async function getCostStack(req: Request, res: Response) {
  try {
    const productId = String(req.query.productId ?? "");
    if (!productId) return res.status(400).json({ error: "productId mangler" });
    const stack = await resolveCostStack(productId, parseScenario(req.query));
    res.json({ costStack: stack });
  } catch (err) {
    logger.error("ProfitEngine", "getCostStack failed", { error: String(err) });
    res.status(500).json({ error: "Kunne ikke beregne kost-stack" });
  }
}

const priceSuggestSchema = z.object({
  productId: z.string().min(1),
  scenario: scenarioSchema,
  targetMarginPct: z.number().min(-100).max(99),
});
async function postPriceSuggest(req: Request, res: Response) {
  try {
    const parsed = priceSuggestSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.errors[0]?.message });
    const result = await computePriceForMargin(parsed.data.productId, parsed.data.scenario, parsed.data.targetMarginPct);
    res.json(result);
  } catch (err) {
    logger.error("ProfitEngine", "priceSuggest failed", { error: String(err) });
    res.status(500).json({ error: "Kunne ikke foreslå pris" });
  }
}

const marginAtPriceSchema = z.object({
  productId: z.string().min(1),
  scenario: scenarioSchema,
  priceOre: z.number().int().min(0),
});
async function postMarginAtPrice(req: Request, res: Response) {
  try {
    const parsed = marginAtPriceSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.errors[0]?.message });
    const result = await computeMarginAtPrice(parsed.data.productId, parsed.data.scenario, parsed.data.priceOre);
    res.json(result);
  } catch (err) {
    logger.error("ProfitEngine", "marginAtPrice failed", { error: String(err) });
    res.status(500).json({ error: "Kunne ikke beregne margin" });
  }
}

async function getSubscriptionPreview(req: Request, res: Response) {
  try {
    const productId = String(req.query.productId ?? "");
    if (!productId) return res.status(400).json({ error: "productId mangler" });
    const cycles = Math.min(24, Math.max(1, parseInt(String(req.query.cycles ?? "12"), 10) || 12));
    const result = await previewSubscriptionLifecycle(productId, parseScenario(req.query), cycles);
    res.json({ cycles: result });
  } catch (err) {
    logger.error("ProfitEngine", "subscriptionPreview failed", { error: String(err) });
    res.status(500).json({ error: "Kunne ikke generere abo-forhåndsvisning" });
  }
}

// ---------------------------------------------------------------------------
// CRUD — product_cost_components.
// ---------------------------------------------------------------------------
async function listCostComponents(req: Request, res: Response) {
  const ctx = req.tenantContext;
  const productId = req.query.productId ? String(req.query.productId) : null;
  const tenantId = ctx?.tenantId ?? null;
  const where = productId
    ? sql`${productCostComponents.productId} = ${productId}`
    : sql`(${productCostComponents.tenantId} = ${tenantId} OR ${productCostComponents.tenantId} IS NULL)`;
  const rows = await db.select().from(productCostComponents).where(where).limit(500);
  res.json({ components: rows });
}

const createComponentSchema = insertProductCostComponentSchema.extend({
  componentType: z.enum(COST_COMPONENT_TYPES),
  channel: z.enum(PROFIT_CHANNELS).default("all"),
  fulfillmentMethod: z.enum(FULFILLMENT_METHODS).default("all"),
  source: z.enum(COST_COMPONENT_SOURCES).default("manual"),
});
async function createCostComponent(req: Request, res: Response) {
  try {
    const parsed = createComponentSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.errors[0]?.message });
    const ctx = req.tenantContext;
    const data = { ...parsed.data, tenantId: parsed.data.tenantId ?? ctx?.tenantId ?? null };
    if (data.amountOre != null && data.amountPct != null) {
      return res.status(400).json({ error: "Bruk enten amountOre eller amountPct, ikke begge" });
    }
    const [row] = await db.insert(productCostComponents).values(data).returning();
    logAudit(req, "create", "product_cost_component", row.id, { type: row.componentType });
    res.json({ component: row });
  } catch (err) {
    logger.error("ProfitEngine", "createCostComponent failed", { error: String(err) });
    res.status(500).json({ error: "Kunne ikke opprette komponent" });
  }
}

async function updateCostComponent(req: Request, res: Response) {
  try {
    const parsed = createComponentSchema.partial().safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.errors[0]?.message });
    const [row] = await db
      .update(productCostComponents)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(productCostComponents.id, req.params.id))
      .returning();
    if (!row) return res.status(404).json({ error: "Komponent ikke funnet" });
    logAudit(req, "update", "product_cost_component", row.id, {});
    res.json({ component: row });
  } catch (err) {
    logger.error("ProfitEngine", "updateCostComponent failed", { error: String(err) });
    res.status(500).json({ error: "Kunne ikke oppdatere komponent" });
  }
}

async function deleteCostComponent(req: Request, res: Response) {
  try {
    await db.delete(productCostComponents).where(eq(productCostComponents.id, req.params.id));
    logAudit(req, "delete", "product_cost_component", req.params.id, {});
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: "Kunne ikke slette komponent" });
  }
}

// ---------------------------------------------------------------------------
// CRUD — shipping_rate_cards.
// ---------------------------------------------------------------------------
async function listRateCards(req: Request, res: Response) {
  const ctx = req.tenantContext;
  const tenantId = ctx?.tenantId ?? null;
  const rows = await db.select().from(shippingRateCards).where(
    sql`(${shippingRateCards.tenantId} = ${tenantId} OR ${shippingRateCards.tenantId} IS NULL)`,
  ).limit(500);
  res.json({ rateCards: rows });
}

async function createRateCard(req: Request, res: Response) {
  try {
    const parsed = insertShippingRateCardSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.errors[0]?.message });
    const ctx = req.tenantContext;
    const [row] = await db.insert(shippingRateCards).values({
      ...parsed.data,
      tenantId: parsed.data.tenantId ?? ctx?.tenantId ?? null,
    }).returning();
    logAudit(req, "create", "shipping_rate_card", row.id, {});
    res.json({ rateCard: row });
  } catch (err) {
    logger.error("ProfitEngine", "createRateCard failed", { error: String(err) });
    res.status(500).json({ error: "Kunne ikke opprette rate-card" });
  }
}

async function deleteRateCard(req: Request, res: Response) {
  await db.delete(shippingRateCards).where(eq(shippingRateCards.id, req.params.id));
  logAudit(req, "delete", "shipping_rate_card", req.params.id, {});
  res.json({ ok: true });
}

// ---------------------------------------------------------------------------
// CRUD — psp_fee_schedules.
// ---------------------------------------------------------------------------
async function listPspFees(req: Request, res: Response) {
  const ctx = req.tenantContext;
  const tenantId = ctx?.tenantId ?? null;
  const rows = await db.select().from(pspFeeSchedules).where(
    sql`(${pspFeeSchedules.tenantId} = ${tenantId} OR ${pspFeeSchedules.tenantId} IS NULL)`,
  ).limit(500);
  res.json({ schedules: rows });
}

async function createPspFee(req: Request, res: Response) {
  try {
    const parsed = insertPspFeeScheduleSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.errors[0]?.message });
    const ctx = req.tenantContext;
    const [row] = await db.insert(pspFeeSchedules).values({
      ...parsed.data,
      tenantId: parsed.data.tenantId ?? ctx?.tenantId ?? null,
    }).returning();
    logAudit(req, "create", "psp_fee_schedule", row.id, {});
    res.json({ schedule: row });
  } catch (err) {
    logger.error("ProfitEngine", "createPspFee failed", { error: String(err) });
    res.status(500).json({ error: "Kunne ikke opprette PSP-gebyr" });
  }
}

async function deletePspFee(req: Request, res: Response) {
  await db.delete(pspFeeSchedules).where(eq(pspFeeSchedules.id, req.params.id));
  logAudit(req, "delete", "psp_fee_schedule", req.params.id, {});
  res.json({ ok: true });
}

// ---------------------------------------------------------------------------
// CRUD — pricing_rules.
// ---------------------------------------------------------------------------
async function listPricingRules(req: Request, res: Response) {
  const ctx = req.tenantContext;
  const tenantId = ctx?.tenantId ?? null;
  const rows = await db.select().from(pricingRules).where(
    sql`(${pricingRules.tenantId} = ${tenantId} OR ${pricingRules.tenantId} IS NULL)`,
  ).limit(500);
  res.json({ rules: rows });
}

const createRuleSchema = insertPricingRuleSchema.extend({
  scope: z.enum(PRICING_RULE_SCOPES),
  channel: z.enum(PROFIT_CHANNELS).default("all"),
  fulfillmentMethod: z.enum(FULFILLMENT_METHODS).default("all"),
  severity: z.enum(PRICING_RULE_SEVERITIES).default("warn"),
});
async function createPricingRule(req: Request, res: Response) {
  try {
    const parsed = createRuleSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.errors[0]?.message });
    const ctx = req.tenantContext;
    const [row] = await db.insert(pricingRules).values({
      ...parsed.data,
      tenantId: parsed.data.tenantId ?? ctx?.tenantId ?? null,
      createdBy: ctx?.userId ?? null,
    }).returning();
    logAudit(req, "create", "pricing_rule", row.id, {});
    res.json({ rule: row });
  } catch (err) {
    logger.error("ProfitEngine", "createPricingRule failed", { error: String(err) });
    res.status(500).json({ error: "Kunne ikke opprette regel" });
  }
}

async function deletePricingRule(req: Request, res: Response) {
  await db.delete(pricingRules).where(eq(pricingRules.id, req.params.id));
  logAudit(req, "delete", "pricing_rule", req.params.id, {});
  res.json({ ok: true });
}

// ---------------------------------------------------------------------------
// Task #2374 — Fase 3: LTV-segmenter, abo-pris-validering og kampanje-gate.
// ---------------------------------------------------------------------------
const ltvAdjustedSchema = z.object({
  productId: z.string().min(1),
  segmentKey: z.string().min(1),
  scenario: scenarioSchema,
  targetMarginPct: z.number().min(0).max(99).optional(),
});
async function postLtvAdjustedCac(req: Request, res: Response) {
  try {
    const parsed = ltvAdjustedSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.errors[0]?.message });
    const result = await computeLtvAdjustedCac(
      parsed.data.productId,
      parsed.data.segmentKey,
      parsed.data.scenario,
      parsed.data.targetMarginPct ?? 50,
    );
    res.json(result);
  } catch (err) {
    logger.error("ProfitEngine", "ltvAdjustedCac failed", { error: String(err) });
    res.status(500).json({ error: "Kunne ikke beregne LTV-justert CAC" });
  }
}

const validateSubscriptionSchema = z.object({
  productId: z.string().min(1),
  priceOre: z.number().int().min(0),
  segmentKey: z.string().min(1),
  estimatedCacOre: z.number().int().min(0).optional(),
});
async function postValidateSubscription(req: Request, res: Response) {
  try {
    const parsed = validateSubscriptionSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.errors[0]?.message });
    const result = await validateSubscriptionPrice(
      parsed.data.productId,
      parsed.data.priceOre,
      parsed.data.segmentKey,
      parsed.data.estimatedCacOre ?? 0,
    );
    res.json(result);
  } catch (err) {
    logger.error("ProfitEngine", "validateSubscription failed", { error: String(err) });
    res.status(500).json({ error: "Kunne ikke validere abo-pris" });
  }
}

const validateCampaignSchema = z.object({
  campaignId: z.string().min(1),
  channel: z.enum(PROFIT_CHANNELS).optional(),
});
async function postValidateCampaign(req: Request, res: Response) {
  try {
    const parsed = validateCampaignSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.errors[0]?.message });
    const result = await validateCampaignDiscount(parsed.data.campaignId, parsed.data.channel ?? "b2c");
    res.json(result);
  } catch (err) {
    logger.error("ProfitEngine", "validateCampaign failed", { error: String(err) });
    res.status(500).json({ error: "Kunne ikke validere kampanje" });
  }
}

async function getLtvSegments(req: Request, res: Response) {
  try {
    const tenantId = req.tenantContext?.tenantId ?? null;
    const segments = await listLtvSegments(tenantId);
    res.json({ segments, defaults: DEFAULT_LTV_SEGMENTS });
  } catch (err) {
    logger.error("ProfitEngine", "listLtvSegments failed", { error: String(err) });
    res.status(500).json({ error: "Kunne ikke hente LTV-segmenter" });
  }
}

async function postRecomputeLtvSegments(req: Request, res: Response) {
  try {
    const tenantId = req.tenantContext?.tenantId ?? null;
    const result = await recomputeLtvSegments(tenantId);
    logAudit(req, "recompute", "ltv_segments", tenantId ?? "all", { upserted: result.upserted });
    res.json(result);
  } catch (err) {
    logger.error("ProfitEngine", "recomputeLtvSegments failed", { error: String(err) });
    res.status(500).json({ error: "Kunne ikke recompute LTV-segmenter" });
  }
}

const overrideSchema = z.object({
  productId: z.string().min(1),
  segmentKey: z.string().min(1),
  notes: z.string().optional(),
});
async function postSegmentOverride(req: Request, res: Response) {
  try {
    const parsed = overrideSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.errors[0]?.message });
    const tenantId = req.tenantContext?.tenantId ?? null;
    await setProductSegmentOverride(tenantId, parsed.data.productId, parsed.data.segmentKey, parsed.data.notes);
    logAudit(req, "upsert", "product_segment_override", parsed.data.productId, { segmentKey: parsed.data.segmentKey });
    res.json({ ok: true });
  } catch (err) {
    logger.error("ProfitEngine", "setSegmentOverride failed", { error: String(err) });
    res.status(500).json({ error: "Kunne ikke lagre override" });
  }
}

async function deleteSegmentOverride(req: Request, res: Response) {
  const tenantId = req.tenantContext?.tenantId ?? null;
  await deleteProductSegmentOverride(tenantId, req.params.productId);
  logAudit(req, "delete", "product_segment_override", req.params.productId, {});
  res.json({ ok: true });
}

// ---------------------------------------------------------------------------
// Registrering.
// ---------------------------------------------------------------------------
export function registerAdminProfitEngineRoutes(app: Express) {
  app.use("/api/admin/profit-engine", tenantScopeMiddleware);

  app.get("/api/admin/profit-engine/cost-stack", requireAdmin, getCostStack);
  app.post("/api/admin/profit-engine/price-suggest", requireAdmin, postPriceSuggest);
  app.post("/api/admin/profit-engine/margin-at-price", requireAdmin, postMarginAtPrice);
  app.get("/api/admin/profit-engine/subscription-preview", requireAdmin, getSubscriptionPreview);

  app.get("/api/admin/profit-engine/cost-components", requireAdmin, listCostComponents);
  app.post("/api/admin/profit-engine/cost-components", requireAdmin, createCostComponent);
  app.patch("/api/admin/profit-engine/cost-components/:id", requireAdmin, updateCostComponent);
  app.delete("/api/admin/profit-engine/cost-components/:id", requireAdmin, deleteCostComponent);

  app.get("/api/admin/profit-engine/shipping-rates", requireAdmin, listRateCards);
  app.post("/api/admin/profit-engine/shipping-rates", requireAdmin, createRateCard);
  app.delete("/api/admin/profit-engine/shipping-rates/:id", requireAdmin, deleteRateCard);

  app.get("/api/admin/profit-engine/psp-fees", requireAdmin, listPspFees);
  app.post("/api/admin/profit-engine/psp-fees", requireAdmin, createPspFee);
  app.delete("/api/admin/profit-engine/psp-fees/:id", requireAdmin, deletePspFee);

  app.get("/api/admin/profit-engine/pricing-rules", requireAdmin, listPricingRules);
  app.post("/api/admin/profit-engine/pricing-rules", requireAdmin, createPricingRule);
  app.delete("/api/admin/profit-engine/pricing-rules/:id", requireAdmin, deletePricingRule);

  // Task #2374 — Fase 3.
  app.post("/api/admin/profit-engine/ltv-adjusted-cac", requireAdmin, postLtvAdjustedCac);
  app.post("/api/admin/profit-engine/validate-subscription", requireAdmin, postValidateSubscription);
  app.post("/api/admin/profit-engine/validate-campaign", requireAdmin, postValidateCampaign);
  app.get("/api/admin/profit-engine/ltv-segments", requireAdmin, getLtvSegments);
  app.post("/api/admin/profit-engine/ltv-segments/recompute", requireAdmin, postRecomputeLtvSegments);
  app.post("/api/admin/profit-engine/product-segment-overrides", requireAdmin, postSegmentOverride);
  app.delete("/api/admin/profit-engine/product-segment-overrides/:productId", requireAdmin, deleteSegmentOverride);
}
