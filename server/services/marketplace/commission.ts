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
//
// Task #2979 — N+1-fix. `resolveCommission(input)` gjorde tidligere tre
// serielle queries pr. handlevogn-linje (produkt-regel, kategori-regel,
// vendor-default). Ved 10 linjer = 30 queries. Vi tilbyr nå en batched
// `resolveCommissionsForCart(tenantId, lines)` som henter alle relevante
// regler i ÉN query pr. type (3 queries totalt, uansett cart-størrelse),
// og en `pickRuleFromIndex`-helper som velger riktig regel pr. linje
// fra den ferdig-bygde indeksen. Single-line-API-et er bevart for
// bakoverkompatibilitet (intern wrapper rundt batch-en).

import { and, eq, inArray } from "drizzle-orm";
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

// Index for å plukke regel uten DB-trefning. Bygges en gang av
// `loadCommissionIndex` og deles mellom alle linjene i handlevognen.
export interface CommissionIndex {
  // (vendorId|productId) → regel.
  productRules: Map<string, ResolvedRule>;
  // (vendorId|categorySlug) → regel.
  categoryRules: Map<string, ResolvedRule>;
  // vendorId → default-bps fra vendors-tabellen.
  vendorDefaults: Map<string, number>;
}

function indexRow(row: typeof vendorCommissionRules.$inferSelect, source: "product" | "category"): ResolvedRule {
  return {
    source,
    bps: row.commissionBps,
    minAmountOre: row.minAmountOre ?? 0,
    tiers: parseTierRules(row.tierRules),
    ruleId: row.id,
  };
}

/**
 * Task #2979 — Last alle regler som trengs for en cart i 3 queries
 * (produkt-regler, kategori-regler, vendor-defaults). Uten denne
 * helperen gjorde checkout-pipelinen 3 queries pr. linje.
 */
export async function loadCommissionIndex(
  tenantId: string,
  lines: ReadonlyArray<{ vendorId: string | null; productId?: string | null; categorySlug?: string | null }>,
): Promise<CommissionIndex> {
  const vendorIds = Array.from(new Set(lines.map((l) => l.vendorId).filter((v): v is string => !!v)));
  const productIds = Array.from(new Set(lines.map((l) => l.productId).filter((v): v is string => !!v)));
  const categorySlugs = Array.from(new Set(lines.map((l) => l.categorySlug).filter((v): v is string => !!v)));

  const productRules = new Map<string, ResolvedRule>();
  const categoryRules = new Map<string, ResolvedRule>();
  const vendorDefaults = new Map<string, number>();

  if (vendorIds.length === 0) {
    return { productRules, categoryRules, vendorDefaults };
  }

  // Vendor-defaults — én query.
  const vRows = await db.select({ id: vendors.id, d: vendors.defaultCommissionBps })
    .from(vendors).where(inArray(vendors.id, vendorIds));
  for (const r of vRows) vendorDefaults.set(r.id, r.d);

  // Produkt-spesifikke regler — én query.
  if (productIds.length > 0) {
    const rows = await db.select().from(vendorCommissionRules).where(and(
      eq(vendorCommissionRules.tenantId, tenantId),
      inArray(vendorCommissionRules.vendorId, vendorIds),
      inArray(vendorCommissionRules.productId, productIds),
      eq(vendorCommissionRules.isActive, true),
    ));
    for (const r of rows) {
      if (!r.productId) continue;
      const key = `${r.vendorId}|${r.productId}`;
      // Hvis to aktive regler skulle dukke opp for samme (vendor,product)
      // beholder vi den første — pickRule før denne taskens refaktor
      // brukte `.limit(1)` uten ORDER BY, så valget var allerede ikke-
      // deterministisk. Indeksen bevarer samme adferd.
      if (!productRules.has(key)) productRules.set(key, indexRow(r, "product"));
    }
  }

  // Kategori-regler — én query.
  if (categorySlugs.length > 0) {
    const rows = await db.select().from(vendorCommissionRules).where(and(
      eq(vendorCommissionRules.tenantId, tenantId),
      inArray(vendorCommissionRules.vendorId, vendorIds),
      inArray(vendorCommissionRules.categorySlug, categorySlugs),
      eq(vendorCommissionRules.isActive, true),
    ));
    for (const r of rows) {
      if (!r.categorySlug) continue;
      const key = `${r.vendorId}|${r.categorySlug}`;
      if (!categoryRules.has(key)) categoryRules.set(key, indexRow(r, "category"));
    }
  }

  return { productRules, categoryRules, vendorDefaults };
}

/** Velg regel for én linje fra en allerede-lastet indeks (ingen DB-trefning). */
export function pickRuleFromIndex(
  index: CommissionIndex,
  input: Pick<CommissionInput, "vendorId" | "productId" | "categorySlug">,
): ResolvedRule | null {
  if (input.productId) {
    const r = index.productRules.get(`${input.vendorId}|${input.productId}`);
    if (r) return r;
  }
  if (input.categorySlug) {
    const r = index.categoryRules.get(`${input.vendorId}|${input.categorySlug}`);
    if (r) return r;
  }
  const def = index.vendorDefaults.get(input.vendorId);
  if (def !== undefined) {
    return { source: "vendor_default", bps: def, minAmountOre: 0, tiers: null };
  }
  return null;
}

function applyRule(rule: ResolvedRule | null, lineTotalOre: number): CommissionSplit {
  const lineTotal = Math.max(0, Math.round(lineTotalOre));
  let bps = rule?.bps ?? 1500;
  const source: CommissionSplit["ruleSource"] = rule?.source ?? "fallback";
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
 * Single-line API. Beholdt for bakoverkompatibilitet (legacy kall-steder).
 * Internt kjører den batch-en med én linje — fortsatt 3 queries pr. kall,
 * så for ytelseskritiske flows (checkout-pipeline) brukes
 * `resolveCommissionsForCart` i stedet.
 */
export async function resolveCommission(input: CommissionInput): Promise<CommissionSplit> {
  const index = await loadCommissionIndex(input.tenantId, [{
    vendorId: input.vendorId,
    productId: input.productId ?? null,
    categorySlug: input.categorySlug ?? null,
  }]);
  const rule = pickRuleFromIndex(index, input);
  return applyRule(rule, input.lineTotalOre);
}

/**
 * Batched cart-resolver. Henter alle relevante regler i 3 queries totalt
 * (uansett cart-størrelse) og resolver så hver linje fra indeksen uten
 * flere DB-trefninger. Linjer uten vendorId returneres med null-splitt.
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
  const eligible = lines.filter((l) => !!l.vendorId);
  if (eligible.length === 0) {
    for (const l of lines) result.set(l.lineId, null);
    return result;
  }
  const index = await loadCommissionIndex(tenantId, eligible.map((l) => ({
    vendorId: l.vendorId, productId: l.productId ?? null, categorySlug: l.categorySlug ?? null,
  })));
  for (const l of lines) {
    if (!l.vendorId) { result.set(l.lineId, null); continue; }
    const rule = pickRuleFromIndex(index, {
      vendorId: l.vendorId,
      productId: l.productId ?? null,
      categorySlug: l.categorySlug ?? null,
    });
    result.set(l.lineId, applyRule(rule, l.lineTotalOre));
  }
  return result;
}
