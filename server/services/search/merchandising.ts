// Task #2303 — Merchandising-regler (pin / boost / bury).
//
// Editor kan styre relevans pr (front, query) uten å trene ny modell.
//   pin:  produktet legges på topp av treff-listen
//   boost: rank multipliseres med `weight` (>1 → opp, <1 → ned)
//   bury: rank settes til 0/lav (skjul-aktig — ikke fjern)
//
// `applyMerchandisingRules()` kalles fra `searchStorefrontProducts`
// etter personalisering så pin/boost/bury alltid har siste ordet.

import { db } from "../../db";
import { sql } from "drizzle-orm";
import { logger } from "../../logger";
import type { SearchProductHit } from "../storefront-search-service";

const TAG = "Merchandising";
let ensurePromise: Promise<void> | null = null;

export async function ensureMerchandisingTable(): Promise<void> {
  if (ensurePromise) return ensurePromise;
  ensurePromise = (async () => {
    try {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS merchandising_rules (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          tenant_id VARCHAR,
          front_id VARCHAR,
          query_norm TEXT NOT NULL,
          action TEXT NOT NULL,
          product_ids TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
          category_ids TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
          weight REAL NOT NULL DEFAULT 1,
          priority INTEGER NOT NULL DEFAULT 100,
          valid_from TIMESTAMP,
          valid_to TIMESTAMP,
          note TEXT,
          created_by VARCHAR,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL,
          updated_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS merchandising_rules_front_query_idx ON merchandising_rules (front_id, query_norm)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS merchandising_rules_priority_idx ON merchandising_rules (priority)`);
      // Task #2499 — kategori-targeting (idempotent ALTER for eksisterende
      // deployments som ble opprettet før kolonnen fantes).
      await db.execute(sql`ALTER TABLE merchandising_rules ADD COLUMN IF NOT EXISTS category_ids TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[]`);
    } catch (err) {
      logger.warn(TAG, "ensureMerchandisingTable feilet", { err: String(err) });
    }
  })();
  return ensurePromise;
}

export interface MerchRule {
  id: string;
  frontId: string | null;
  tenantId: string | null;
  queryNorm: string;
  action: "pin" | "boost" | "bury";
  productIds: string[];
  categoryIds: string[];
  weight: number;
  priority: number;
  validFrom: Date | null;
  validTo: Date | null;
  note: string | null;
  createdAt: Date;
  updatedAt: Date;
}

interface RuleRow extends Record<string, unknown> {
  id: string;
  front_id: string | null;
  tenant_id: string | null;
  query_norm: string;
  action: string;
  product_ids: string[];
  category_ids: string[] | null;
  weight: number;
  priority: number;
  valid_from: string | null;
  valid_to: string | null;
  note: string | null;
  created_at: string;
  updated_at: string;
}

function rowToRule(r: RuleRow): MerchRule {
  return {
    id: String(r.id),
    frontId: (r.front_id as string | null) ?? null,
    tenantId: (r.tenant_id as string | null) ?? null,
    queryNorm: String(r.query_norm),
    action: r.action as "pin" | "boost" | "bury",
    productIds: Array.isArray(r.product_ids) ? r.product_ids.map(String) : [],
    categoryIds: Array.isArray(r.category_ids) ? r.category_ids.map(String) : [],
    weight: Number(r.weight ?? 1),
    priority: Number(r.priority ?? 100),
    validFrom: r.valid_from ? new Date(r.valid_from) : null,
    validTo: r.valid_to ? new Date(r.valid_to) : null,
    note: (r.note as string | null) ?? null,
    createdAt: new Date(r.created_at),
    updatedAt: new Date(r.updated_at),
  };
}

const cache = new Map<string, { rules: MerchRule[]; expires: number }>();
const CACHE_TTL_MS = 60_000;

function cacheKey(frontId: string | null, queryNorm: string): string {
  return `${frontId ?? "*"}|${queryNorm}`;
}

export function invalidateMerchandisingCache(): void {
  cache.clear();
}

export async function getActiveRules(frontId: string | null, queryNorm: string): Promise<MerchRule[]> {
  await ensureMerchandisingTable();
  const key = cacheKey(frontId, queryNorm);
  const cached = cache.get(key);
  const now = Date.now();
  if (cached && cached.expires > now) return cached.rules;
  const r = await db.execute<RuleRow>(sql`
    SELECT * FROM merchandising_rules
    WHERE query_norm = ${queryNorm}
      AND (front_id = ${frontId} OR front_id IS NULL)
      AND (valid_from IS NULL OR valid_from <= NOW())
      AND (valid_to IS NULL OR valid_to >= NOW())
    ORDER BY priority ASC, created_at ASC
  `);
  const rules = r.rows.map((row) => rowToRule(row));
  cache.set(key, { rules, expires: now + CACHE_TTL_MS });
  return rules;
}

export interface MerchApplyResult {
  products: SearchProductHit[];
  applied: { ruleId: string; action: string; affected: number }[];
}

// Task #2499 — Bygg en utvidet sett av produkt-IDer som matcher en regel
// gitt rule.productIds + rule.categoryIds. Kategori-targeting slår opp
// alle produkter via product_category_assignments. Vi gjør oppslaget kun
// for hits som faktisk er i resultatet (begrenser DB-treffet) — det er
// nok fordi en regel uten effekt på synlige hits aldri trenger å
// utvides.
async function expandRuleTargetIds(
  rule: MerchRule,
  visibleIds: string[],
): Promise<Set<string>> {
  const out = new Set<string>(rule.productIds);
  if (rule.categoryIds.length === 0 || visibleIds.length === 0) return out;
  try {
    const r = await db.execute<{ product_id: string } & Record<string, unknown>>(sql`
      SELECT DISTINCT product_id
      FROM product_category_assignments
      WHERE category_id = ANY(${rule.categoryIds}::text[])
        AND product_id = ANY(${visibleIds}::text[])
    `);
    for (const row of r.rows) out.add(String(row.product_id));
  } catch (err) {
    logger.warn(TAG, "expandRuleTargetIds feilet", { err: String(err) });
  }
  return out;
}

export async function applyRulesToHits(hits: SearchProductHit[], rules: MerchRule[]): Promise<MerchApplyResult> {
  if (rules.length === 0 || hits.length === 0) return { products: hits, applied: [] };
  const applied: { ruleId: string; action: string; affected: number }[] = [];
  let working = [...hits];
  const visibleIds = working.map((h) => h.id);

  // Forhåndsutvid kategori-regler én gang så vi ikke roundtripper pr regel-type.
  const expandedByRule = new Map<string, Set<string>>();
  for (const rule of rules) {
    expandedByRule.set(rule.id, await expandRuleTargetIds(rule, visibleIds));
  }

  // Step 1: bury
  for (const rule of rules.filter((r) => r.action === "bury")) {
    const ids = expandedByRule.get(rule.id) ?? new Set(rule.productIds);
    let affected = 0;
    working = working.map((h) => {
      if (ids.has(h.id)) { affected += 1; return { ...h, rank: h.rank * 0.05 }; }
      return h;
    });
    if (affected > 0) applied.push({ ruleId: rule.id, action: "bury", affected });
  }

  // Step 2: boost
  for (const rule of rules.filter((r) => r.action === "boost")) {
    const ids = expandedByRule.get(rule.id) ?? new Set(rule.productIds);
    let affected = 0;
    working = working.map((h) => {
      if (ids.has(h.id)) { affected += 1; return { ...h, rank: h.rank * Math.max(0, rule.weight) }; }
      return h;
    });
    if (affected > 0) applied.push({ ruleId: rule.id, action: "boost", affected });
  }

  working.sort((a, b) => b.rank - a.rank);

  // Step 3: pin — kun eksplisitt produkt-ID-liste pinnes (kategori-pin = boost-equiv)
  for (const rule of rules.filter((r) => r.action === "pin")) {
    const pinIds = rule.productIds;
    const pinned: SearchProductHit[] = [];
    const seen = new Set<string>();
    for (const id of pinIds) {
      const idx = working.findIndex((h) => h.id === id);
      if (idx >= 0) {
        const [hit] = working.splice(idx, 1);
        pinned.push(hit);
        seen.add(id);
      }
    }
    if (pinned.length > 0) {
      working = [...pinned, ...working];
      applied.push({ ruleId: rule.id, action: "pin", affected: pinned.length });
    }
  }
  return { products: working, applied };
}

let merchAuditEnsured: Promise<void> | null = null;
async function ensureMerchAuditTable(): Promise<void> {
  if (merchAuditEnsured) return merchAuditEnsured;
  merchAuditEnsured = (async () => {
    try {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS merchandising_rule_applications (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          front_id VARCHAR,
          query_norm TEXT NOT NULL,
          rule_id VARCHAR NOT NULL,
          action TEXT NOT NULL,
          affected INTEGER NOT NULL,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS merch_rule_app_rule_idx ON merchandising_rule_applications (rule_id, created_at DESC)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS merch_rule_app_query_idx ON merchandising_rule_applications (query_norm, created_at DESC)`);
    } catch (err) {
      logger.warn(TAG, "ensureMerchAuditTable feilet", { err: String(err) });
    }
  })();
  return merchAuditEnsured;
}

// Task #2499 — Skriv en audit-rad per regel som faktisk endret rangeringen,
// så admin kan vise "rule X traff Y produkter på spørring Z" i rapporten.
async function logMerchApplications(
  applied: { ruleId: string; action: string; affected: number }[],
  opts: { frontId: string | null; queryNorm: string },
): Promise<void> {
  if (applied.length === 0) return;
  try {
    await ensureMerchAuditTable();
    for (const a of applied) {
      await db.execute(sql`
        INSERT INTO merchandising_rule_applications
          (front_id, query_norm, rule_id, action, affected)
        VALUES
          (${opts.frontId}, ${opts.queryNorm}, ${a.ruleId}, ${a.action}, ${a.affected})
      `);
    }
  } catch (err) {
    logger.warn(TAG, "logMerchApplications feilet", { err: String(err) });
  }
}

export async function applyMerchandisingRules(
  hits: SearchProductHit[],
  opts: { frontId: string | null; queryNorm: string },
): Promise<MerchApplyResult> {
  if (hits.length === 0) return { products: hits, applied: [] };
  try {
    const rules = await getActiveRules(opts.frontId, opts.queryNorm);
    const result = await applyRulesToHits(hits, rules);
    if (result.applied.length > 0) {
      // Fire-and-forget — vi blokkerer ikke rangeringen på audit-skriving.
      void logMerchApplications(result.applied, opts);
    }
    return result;
  } catch (err) {
    logger.warn(TAG, "applyMerchandisingRules feilet", { err: String(err) });
    return { products: hits, applied: [] };
  }
}

// ---------------------------------------------------------------------
// CRUD
// ---------------------------------------------------------------------
export interface CreateRuleInput {
  frontId: string | null;
  tenantId?: string | null;
  queryNorm: string;
  action: "pin" | "boost" | "bury";
  productIds: string[];
  categoryIds?: string[];
  weight?: number;
  priority?: number;
  validFrom?: Date | null;
  validTo?: Date | null;
  note?: string | null;
  createdBy?: string | null;
}

export async function listRules(filter: { frontId?: string | null; queryNorm?: string | null } = {}): Promise<MerchRule[]> {
  await ensureMerchandisingTable();
  const includeFrontFilter = filter.frontId !== undefined;
  const front = includeFrontFilter ? filter.frontId : null;
  const queryNorm = filter.queryNorm ?? null;
  // Task #2499 — `frontId === null` betyr "kun globale regler". Vi må
  // sammenligne IS NULL eksplisitt fordi `front_id = NULL` aldri matcher
  // i SQL. `frontId === undefined` (ingen filter) returnerer alle.
  const frontFilter = includeFrontFilter
    ? (front === null ? sql`AND front_id IS NULL` : sql`AND front_id = ${front}`)
    : sql``;
  const r = await db.execute<RuleRow>(sql`
    SELECT * FROM merchandising_rules
    WHERE 1=1
      ${frontFilter}
      ${queryNorm ? sql`AND query_norm = ${queryNorm}` : sql``}
    ORDER BY priority ASC, updated_at DESC
    LIMIT 500
  `);
  return r.rows.map((row) => rowToRule(row));
}

export async function createRule(input: CreateRuleInput): Promise<MerchRule> {
  await ensureMerchandisingTable();
  const r = await db.execute<RuleRow>(sql`
    INSERT INTO merchandising_rules
      (tenant_id, front_id, query_norm, action, product_ids, category_ids, weight, priority, valid_from, valid_to, note, created_by)
    VALUES
      (${input.tenantId ?? null}, ${input.frontId}, ${input.queryNorm}, ${input.action},
       ${input.productIds}::text[], ${input.categoryIds ?? []}::text[],
       ${input.weight ?? 1}, ${input.priority ?? 100},
       ${input.validFrom ?? null}, ${input.validTo ?? null}, ${input.note ?? null}, ${input.createdBy ?? null})
    RETURNING *
  `);
  invalidateMerchandisingCache();
  return rowToRule(r.rows[0] as RuleRow);
}

export async function updateRule(id: string, patch: Partial<CreateRuleInput>): Promise<MerchRule | null> {
  await ensureMerchandisingTable();
  const sets: ReturnType<typeof sql>[] = [];
  if (patch.queryNorm !== undefined) sets.push(sql`query_norm = ${patch.queryNorm}`);
  if (patch.action !== undefined) sets.push(sql`action = ${patch.action}`);
  if (patch.productIds !== undefined) sets.push(sql`product_ids = ${patch.productIds}::text[]`);
  if (patch.categoryIds !== undefined) sets.push(sql`category_ids = ${patch.categoryIds}::text[]`);
  if (patch.weight !== undefined) sets.push(sql`weight = ${patch.weight}`);
  if (patch.priority !== undefined) sets.push(sql`priority = ${patch.priority}`);
  if (patch.validFrom !== undefined) sets.push(sql`valid_from = ${patch.validFrom}`);
  if (patch.validTo !== undefined) sets.push(sql`valid_to = ${patch.validTo}`);
  if (patch.note !== undefined) sets.push(sql`note = ${patch.note}`);
  if (patch.frontId !== undefined) sets.push(sql`front_id = ${patch.frontId}`);
  if (sets.length === 0) {
    const cur = await db.execute<RuleRow>(sql`SELECT * FROM merchandising_rules WHERE id = ${id}`);
    return cur.rows[0] ? rowToRule(cur.rows[0]) : null;
  }
  sets.push(sql`updated_at = NOW()`);
  const setClause = sql.join(sets, sql`, `);
  const r = await db.execute<RuleRow>(sql`
    UPDATE merchandising_rules SET ${setClause} WHERE id = ${id} RETURNING *
  `);
  invalidateMerchandisingCache();
  return r.rows[0] ? rowToRule(r.rows[0] as RuleRow) : null;
}

export async function deleteRule(id: string): Promise<boolean> {
  await ensureMerchandisingTable();
  const r = await db.execute<{ id: string } & Record<string, unknown>>(sql`
    DELETE FROM merchandising_rules WHERE id = ${id} RETURNING id
  `);
  invalidateMerchandisingCache();
  return r.rows.length > 0;
}
