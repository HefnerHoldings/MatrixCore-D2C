// Task #M-1 — Backfill: lag én subscription_plan_templates-rad pr.
// eksisterende subscription_plans-rad og populer template_id paa
// plan + phases + loyalty_tiers (1:1 mapping). Idempotent — kan
// kjoeres flere ganger uten aa duplisere.
//
// Kjoer: `npx tsx scripts/backfill-plan-templates.ts`
//
// Etter backfill (~14 dager monitoring):
//   - Sett template_id NOT NULL paa subscription_plans
//   - Sett template_id NOT NULL paa subscription_plan_phases + loyalty_tiers
//   - Drop plan_id-FK paa phases/tiers (M-1.5)

import { db } from "../server/db";
import {
  subscriptionPlans,
  subscriptionPlanTemplates,
  subscriptionPlanPhases,
  loyaltyTiers,
} from "@shared/schema";
import { eq, isNull, sql } from "drizzle-orm";

interface Stats {
  plansChecked: number;
  templatesCreated: number;
  plansLinked: number;
  phasesLinked: number;
  tiersLinked: number;
}

async function uniqueTemplateSlug(baseSlug: string): Promise<string> {
  const candidate = `${baseSlug}-mal`;
  const existing = await db.select({ id: subscriptionPlanTemplates.id })
    .from(subscriptionPlanTemplates)
    .where(eq(subscriptionPlanTemplates.slug, candidate));
  if (existing.length === 0) return candidate;
  // Kollisjon — legg til timestamp for idempotens.
  return `${baseSlug}-mal-${Date.now()}`;
}

export async function backfillPlanTemplates(): Promise<Stats> {
  const stats: Stats = {
    plansChecked: 0,
    templatesCreated: 0,
    plansLinked: 0,
    phasesLinked: 0,
    tiersLinked: 0,
  };

  // 1. Hent alle planer som ikke har template_id ennaa.
  const orphanPlans = await db.select().from(subscriptionPlans)
    .where(isNull(subscriptionPlans.templateId));
  stats.plansChecked = orphanPlans.length;

  for (const plan of orphanPlans) {
    await db.transaction(async (tx) => {
      const slug = await uniqueTemplateSlug(plan.slug);
      const [tpl] = await tx.insert(subscriptionPlanTemplates).values({
        name: plan.name,
        slug,
        description: plan.description ?? null,
        defaultCycleFrequencyUnit: plan.cycleFrequencyUnit,
        defaultCycleFrequencyValue: plan.cycleFrequencyValue,
        defaultQuantityPerDelivery: plan.quantityPerDelivery,
        maxPauseDaysForLoyalty: 180,
        status: plan.status,
      }).returning({ id: subscriptionPlanTemplates.id });
      stats.templatesCreated += 1;

      await tx.update(subscriptionPlans)
        .set({ templateId: tpl.id })
        .where(eq(subscriptionPlans.id, plan.id));
      stats.plansLinked += 1;

      const phaseRes = await tx.update(subscriptionPlanPhases)
        .set({ templateId: tpl.id })
        .where(eq(subscriptionPlanPhases.planId, plan.id))
        .returning({ id: subscriptionPlanPhases.id });
      stats.phasesLinked += phaseRes.length;

      const tierRes = await tx.update(loyaltyTiers)
        .set({ templateId: tpl.id })
        .where(eq(loyaltyTiers.planId, plan.id))
        .returning({ id: loyaltyTiers.id });
      stats.tiersLinked += tierRes.length;
    });
  }

  // 2. Sweep up: phases/tiers med plan_id som har en template_id paa
  // sin plan, men ikke selv har template_id (kan skje hvis backfill ble
  // avbrutt midt i en transaksjon i en tidligere kjoering).
  const orphanPhases = await db.execute<{ id: string; template_id: string }>(sql`
    UPDATE subscription_plan_phases p
    SET template_id = sp.template_id
    FROM subscription_plans sp
    WHERE p.plan_id = sp.id
      AND p.template_id IS NULL
      AND sp.template_id IS NOT NULL
    RETURNING p.id, p.template_id
  `);
  stats.phasesLinked += orphanPhases.rows.length;

  const orphanTiers = await db.execute<{ id: string; template_id: string }>(sql`
    UPDATE loyalty_tiers t
    SET template_id = sp.template_id
    FROM subscription_plans sp
    WHERE t.plan_id = sp.id
      AND t.template_id IS NULL
      AND sp.template_id IS NOT NULL
    RETURNING t.id, t.template_id
  `);
  stats.tiersLinked += orphanTiers.rows.length;

  return stats;
}

async function main() {
  console.log("[backfill-plan-templates] Starter…");
  const stats = await backfillPlanTemplates();
  console.log("[backfill-plan-templates] Ferdig. Stats:", stats);
  process.exit(0);
}

const isMain = import.meta.url === `file://${process.argv[1]}`;
if (isMain) {
  main().catch((err) => {
    console.error("[backfill-plan-templates] FAIL:", err);
    process.exit(1);
  });
}
