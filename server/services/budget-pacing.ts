// Task #2118 — Budsjett-pacing for Markedsplassen.
//
// For hver aktive kampanje med satt budsjett (`ad_campaigns.budget`) regner
// vi snitt-spend per dag siste 7 dager (fra `ad_spend`-tabellen, fallback til
// kampanjens `totalSpend / dager-siden-startDate`). Basert på denne raten
// estimerer vi hvor mange dager budsjettet rekker. Hvis projisert oppbruks-
// dato er innen 7 dager fra nå (og budsjett ikke allerede er sprengt) regnes
// kampanjen som "burnout-warning".
//
// Beløp i `ad_campaigns.budget`/`totalSpend` er kroner (ikke øre) jf.
// gotcha-arkivet. `ad_spend.spend` er også kroner per platform-import.

import { db } from "../db";
import { adCampaigns, adSpend } from "@shared/schema";
import { and, eq, gte, sql } from "drizzle-orm";

export interface CampaignPacing {
  campaignId: string;
  name: string;
  platform: string | null;
  budget: number;
  totalSpend: number;
  remainingBudget: number;
  dailyRate: number;
  daysRemaining: number | null;
  projectedExhaustion: string | null; // ISO-dato for når budsjettet sannsynligvis tømmes
  alarm: boolean; // true når daysRemaining <= 7 og dailyRate > 0
}

export interface BudgetPacingSummary {
  generatedAt: string;
  windowDays: number;
  aggregate: {
    activeCampaigns: number;
    totalBudget: number;
    totalSpend: number;
    remainingBudget: number;
    dailyRate: number;
    daysRemaining: number | null;
    projectedExhaustion: string | null;
    alarmCount: number;
  };
  campaigns: CampaignPacing[];
}

const PACING_WINDOW_DAYS = 7;
const ALARM_THRESHOLD_DAYS = 7;

function projectionDate(daysRemaining: number | null): string | null {
  if (daysRemaining === null || !Number.isFinite(daysRemaining)) return null;
  const ms = Date.now() + Math.max(0, daysRemaining) * 86400000;
  return new Date(ms).toISOString();
}

export async function calculateBudgetPacing(): Promise<BudgetPacingSummary> {
  const now = new Date();
  const windowStart = new Date(now.getTime() - PACING_WINDOW_DAYS * 86400000);

  const campaigns = await db.select({
    id: adCampaigns.id,
    name: adCampaigns.name,
    platform: adCampaigns.platform,
    status: adCampaigns.status,
    budget: adCampaigns.budget,
    totalSpend: adCampaigns.totalSpend,
    startDate: adCampaigns.startDate,
  })
    .from(adCampaigns)
    .where(eq(adCampaigns.status, "active"));

  // Aggreger spend siste 7 dager per campaignId fra ad_spend-tabellen.
  const spendRows = await db.select({
    campaignId: adSpend.campaignId,
    spend: sql<number>`COALESCE(SUM(${adSpend.spend}), 0)`,
  })
    .from(adSpend)
    .where(and(gte(adSpend.date, windowStart)))
    .groupBy(adSpend.campaignId);

  const spendByCampaign = new Map<string, number>();
  for (const row of spendRows) {
    if (row.campaignId) spendByCampaign.set(row.campaignId, Number(row.spend ?? 0));
  }

  const result: CampaignPacing[] = [];
  let aggBudget = 0;
  let aggSpend = 0;
  let aggDaily = 0;
  let alarmCount = 0;

  for (const c of campaigns) {
    const budget = Number(c.budget ?? 0);
    if (budget <= 0) continue;
    const totalSpend = Number(c.totalSpend ?? 0);
    const remainingBudget = Math.max(0, budget - totalSpend);

    const recentSpend = spendByCampaign.get(c.id) ?? 0;
    let dailyRate = recentSpend / PACING_WINDOW_DAYS;
    // Fallback: hvis vi ikke har 7-dagers data, bruk gjennomsnitt fra startDate.
    if (dailyRate <= 0 && c.startDate) {
      const ageDays = Math.max(1, Math.floor((now.getTime() - new Date(c.startDate).getTime()) / 86400000));
      dailyRate = totalSpend / ageDays;
    }

    const daysRemaining = dailyRate > 0
      ? Math.max(0, remainingBudget / dailyRate)
      : null;
    const alarm = daysRemaining !== null && daysRemaining <= ALARM_THRESHOLD_DAYS && remainingBudget > 0;
    if (alarm) alarmCount++;

    aggBudget += budget;
    aggSpend += totalSpend;
    aggDaily += dailyRate;

    result.push({
      campaignId: c.id,
      name: c.name,
      platform: c.platform ?? null,
      budget,
      totalSpend,
      remainingBudget,
      dailyRate: Math.round(dailyRate * 100) / 100,
      daysRemaining: daysRemaining !== null ? Math.round(daysRemaining * 10) / 10 : null,
      projectedExhaustion: projectionDate(daysRemaining),
      alarm,
    });
  }

  result.sort((a, b) => {
    if (a.alarm !== b.alarm) return a.alarm ? -1 : 1;
    const ad = a.daysRemaining ?? Number.POSITIVE_INFINITY;
    const bd = b.daysRemaining ?? Number.POSITIVE_INFINITY;
    return ad - bd;
  });

  const aggRemaining = Math.max(0, aggBudget - aggSpend);
  const aggDaysRemaining = aggDaily > 0 ? Math.max(0, aggRemaining / aggDaily) : null;

  return {
    generatedAt: now.toISOString(),
    windowDays: PACING_WINDOW_DAYS,
    aggregate: {
      activeCampaigns: result.length,
      totalBudget: aggBudget,
      totalSpend: aggSpend,
      remainingBudget: aggRemaining,
      dailyRate: Math.round(aggDaily * 100) / 100,
      daysRemaining: aggDaysRemaining !== null ? Math.round(aggDaysRemaining * 10) / 10 : null,
      projectedExhaustion: projectionDate(aggDaysRemaining),
      alarmCount,
    },
    campaigns: result,
  };
}
