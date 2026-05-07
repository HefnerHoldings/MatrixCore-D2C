#!/usr/bin/env tsx
/**
 * backfill-tenant-invoice-plan-snapshot.ts
 *
 * Engangs-/idempotent script som bakfyller `plan_snapshot` på eldre
 * `tenant_invoices`-rader (fra før Task #964). For hver rad uten snapshot
 * slår vi opp planen via fakturaens `plan_code` i `tenant_plans` og lagrer
 * et snapshot {planCode, planName, monthlyPriceOre, limits, overageRates}.
 *
 * Fakturaer som allerede har snapshot hoppes over.
 * Fakturaer der `plan_code` ikke finnes i `tenant_plans` rapporteres som
 * "missing-plan" og oppdateres ikke.
 *
 * Bruk:
 *   npx tsx scripts/backfill-tenant-invoice-plan-snapshot.ts            # tørrkjør
 *   npx tsx scripts/backfill-tenant-invoice-plan-snapshot.ts --apply    # skriv
 */

import "dotenv/config";
import { isNull, eq } from "drizzle-orm";
import { db, pool } from "../server/db";
import {
  tenantInvoices,
  tenantPlans,
  type TenantPlan,
  type TenantPlanSnapshot,
} from "../shared/schema/tenant-billing";

async function main() {
  const apply = process.argv.includes("--apply");

  const plans = await db.select().from(tenantPlans);
  const planByCode = new Map<string, TenantPlan>(plans.map((p) => [p.code, p]));

  const candidates = await db
    .select()
    .from(tenantInvoices)
    .where(isNull(tenantInvoices.planSnapshot));

  let updated = 0;
  let missingPlan = 0;
  const missingByCode = new Map<string, number>();

  for (const inv of candidates) {
    const plan = planByCode.get(inv.planCode);
    if (!plan) {
      missingPlan++;
      missingByCode.set(inv.planCode, (missingByCode.get(inv.planCode) ?? 0) + 1);
      continue;
    }

    const snapshot: TenantPlanSnapshot = {
      planCode: plan.code,
      planName: plan.name,
      monthlyPriceOre: plan.monthlyPriceOre,
      limits: plan.limits,
      overageRates: plan.overageRates,
    };

    if (apply) {
      await db
        .update(tenantInvoices)
        .set({ planSnapshot: snapshot, updatedAt: new Date() })
        .where(eq(tenantInvoices.id, inv.id));
    }
    updated++;
  }

  const mode = apply ? "APPLIED" : "DRY-RUN";
  console.log(`[backfill-plan-snapshot] ${mode}`);
  console.log(`  candidates without snapshot : ${candidates.length}`);
  console.log(`  rows ${apply ? "updated" : "would update"}        : ${updated}`);
  console.log(`  rows skipped (missing plan) : ${missingPlan}`);
  if (missingByCode.size > 0) {
    console.log(`  missing plan_code breakdown :`);
    for (const [code, n] of missingByCode) {
      console.log(`    ${code}: ${n}`);
    }
  }
  if (!apply) {
    console.log(`  (kjør med --apply for å skrive endringer)`);
  }
}

main()
  .catch((err) => {
    console.error("[backfill-plan-snapshot] FAILED", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end().catch(() => {});
  });
