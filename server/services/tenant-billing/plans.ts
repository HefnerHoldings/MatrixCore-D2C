// Task #486 — plan-katalog. Seedet ved oppstart hvis tom; admin kan
// redigere kvoter/pris via UI.

import { db } from "../../db";
import { eq, asc } from "drizzle-orm";
import {
  tenantPlans,
  tenantSubscriptions,
  DEFAULT_TENANT_PLANS,
  type TenantPlan,
  type TenantSubscription,
  type TenantPlanLimits,
  type TenantPlanCode,
} from "@shared/schema";
import { logger } from "../../logger";

const TAG = "TenantPlans";

let seedPromise: Promise<void> | null = null;

/** Idempotent seed av default plan-katalog. Kalles første gang vi trenger
 * plan-data; cache'er promise så samtidige kall ikke duplikat-inserter. */
export async function ensureDefaultPlans(): Promise<void> {
  if (!seedPromise) {
    seedPromise = (async () => {
      try {
        const existing = await db.select({ code: tenantPlans.code }).from(tenantPlans);
        const existingCodes = new Set(existing.map((r) => r.code));
        const missing = DEFAULT_TENANT_PLANS.filter((p) => !existingCodes.has(p.code));
        if (missing.length === 0) return;
        for (const p of missing) {
          await db.insert(tenantPlans).values({
            code: p.code,
            name: p.name,
            description: p.description,
            monthlyPriceOre: p.monthlyPriceOre,
            limits: p.limits,
            overageRates: p.overageRates,
            isActive: true,
            sortOrder: p.sortOrder,
          }).onConflictDoNothing({ target: tenantPlans.code });
        }
        logger.info(TAG, `Seeded ${missing.length} default tenant plan(s)`);
      } catch (err) {
        logger.error(TAG, "Plan seed failed", { error: String(err) });
        seedPromise = null;
        throw err;
      }
    })();
  }
  return seedPromise;
}

export async function listPlans(): Promise<TenantPlan[]> {
  await ensureDefaultPlans();
  return db.select().from(tenantPlans).orderBy(asc(tenantPlans.sortOrder));
}

export async function getPlanByCode(code: string): Promise<TenantPlan | null> {
  await ensureDefaultPlans();
  const [row] = await db.select().from(tenantPlans).where(eq(tenantPlans.code, code));
  return row ?? null;
}

const DEFAULT_PLAN_CODE: TenantPlanCode = "start";

/** Henter abonnement for en front; oppretter default ("start") hvis ingen finnes. */
export async function getOrCreateSubscription(frontId: string): Promise<TenantSubscription> {
  const [existing] = await db.select().from(tenantSubscriptions).where(eq(tenantSubscriptions.frontId, frontId));
  if (existing) return existing;
  await ensureDefaultPlans();
  const period = nextMonthPeriod(new Date());
  const [created] = await db.insert(tenantSubscriptions).values({
    frontId,
    planCode: DEFAULT_PLAN_CODE,
    nextInvoicePeriod: period,
  }).onConflictDoNothing({ target: tenantSubscriptions.frontId }).returning();
  if (created) return created;
  // Race — re-les
  const [row] = await db.select().from(tenantSubscriptions).where(eq(tenantSubscriptions.frontId, frontId));
  if (!row) throw new Error(`Failed to create subscription for front ${frontId}`);
  return row;
}

export async function setSubscriptionPlan(frontId: string, planCode: string, opts?: { rateLimitOverride?: number | null; notes?: string | null }): Promise<TenantSubscription> {
  const plan = await getPlanByCode(planCode);
  if (!plan) throw new Error(`Unknown plan code: ${planCode}`);
  await getOrCreateSubscription(frontId); // sikrer rad finnes
  const [updated] = await db.update(tenantSubscriptions).set({
    planCode,
    rateLimitOverride: opts?.rateLimitOverride ?? null,
    notes: opts?.notes ?? null,
    updatedAt: new Date(),
  }).where(eq(tenantSubscriptions.frontId, frontId)).returning();
  return updated;
}

/** Oppløser effektive kvoter for en front (plan-default + per-front-overstyring). */
export async function getEffectiveLimits(frontId: string): Promise<{ plan: TenantPlan; limits: TenantPlanLimits; subscription: TenantSubscription } | null> {
  const sub = await getOrCreateSubscription(frontId);
  const plan = await getPlanByCode(sub.planCode);
  if (!plan) return null;
  const limits: TenantPlanLimits = { ...plan.limits };
  if (typeof sub.rateLimitOverride === "number" && sub.rateLimitOverride > 0) {
    limits.api_rate_per_min = sub.rateLimitOverride;
  }
  return { plan, limits, subscription: sub };
}

/** YYYY-MM (UTC) for nåværende måned. */
export function currentPeriod(now: Date = new Date()): string {
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

/** YYYY-MM (UTC) for neste måned. */
export function nextMonthPeriod(now: Date = new Date()): string {
  const y = now.getUTCFullYear();
  const mIdx = now.getUTCMonth() + 1;
  const ny = mIdx === 12 ? y + 1 : y;
  const nm = mIdx === 12 ? 1 : mIdx + 1;
  return `${ny}-${String(nm).padStart(2, "0")}`;
}

/** YYYY-MM (UTC) for forrige måned. */
export function previousPeriod(now: Date = new Date()): string {
  const y = now.getUTCFullYear();
  const mIdx = now.getUTCMonth() + 1;
  const py = mIdx === 1 ? y - 1 : y;
  const pm = mIdx === 1 ? 12 : mIdx - 1;
  return `${py}-${String(pm).padStart(2, "0")}`;
}
