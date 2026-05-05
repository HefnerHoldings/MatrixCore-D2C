// Task #1138 — Sentral AI-budsjettsjekk for innholdspipeline.
//
// Tilbyr en enkel «månedlig brukt vs cap» kalkulasjon basert på
// `content_costs.amountNok` for inneværende kalendermåned. Andre
// jobber kan kalle `assertWithinMonthlyBudget` før de starter en ny
// AI-genereringskjede slik at vi ikke sprenger budsjett.
import { sql } from "drizzle-orm";
import { contentCosts } from "@shared/schema";
import { db } from "../db";

export async function getMonthlySpendNok(now: Date = new Date()): Promise<number> {
  const start = new Date(now.getFullYear(), now.getMonth(), 1);
  const result = await db
    .select({ total: sql<number>`COALESCE(SUM(${contentCosts.amountNok}), 0)::int` })
    .from(contentCosts)
    .where(sql`${contentCosts.createdAt} >= ${start}`);
  return Number(result[0]?.total ?? 0);
}

export interface BudgetCheck {
  ok: boolean;
  spentNok: number;
  capNok: number;
  remainingNok: number;
}

export async function checkMonthlyBudget(capNok: number, now: Date = new Date()): Promise<BudgetCheck> {
  const spent = await getMonthlySpendNok(now);
  const remaining = Math.max(0, capNok - spent);
  return { ok: spent < capNok, spentNok: spent, capNok, remainingNok: remaining };
}
