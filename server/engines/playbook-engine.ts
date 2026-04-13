import { db } from "../db";
import { eq } from "drizzle-orm";
import { learningLoopPlaybooks, type LearningLoopPlaybook } from "@shared/schema";
import type { AnalysisResult } from "./analysis-engine";

export async function applyPlaybookUpdate(
  productSlug: string,
  productName: string,
  analysisResult: AnalysisResult
): Promise<LearningLoopPlaybook> {
  const [existing] = await db.select().from(learningLoopPlaybooks)
    .where(eq(learningLoopPlaybooks.productSlug, productSlug));

  const winningHooks = extractDimensionValues(analysisResult.winningPatterns, "hook");
  const winningCtas = extractDimensionValues(analysisResult.winningPatterns, "cta");
  const winningVisualPatterns = extractDimensionValues(analysisResult.winningPatterns, "visual");
  const winningTriggers = extractDimensionValues(analysisResult.winningPatterns, "tone");
  const losingPatterns = analysisResult.losingPatterns.map(p => p.pattern);
  const doNotRepeat = analysisResult.losingPatterns
    .filter(p => p.score > 50)
    .map(p => p.pattern);

  const bestHookEntry = Object.entries(analysisResult.hookPerformance)
    .sort((a, b) => b[1].roas - a[1].roas)[0];
  const bestCtaEntry = Object.entries(analysisResult.ctaPerformance)
    .sort((a, b) => b[1].roas - a[1].roas)[0];

  const avgWinningRoas = analysisResult.winningPatterns.length > 0
    ? analysisResult.winningPatterns.reduce((s, p) => s + p.score, 0) / analysisResult.winningPatterns.length / 100
    : null;

  const avgWinningCtr = bestHookEntry ? bestHookEntry[1].ctr : null;

  if (existing) {
    const mergedHooks = mergeUnique(existing.winningHooks as string[] || [], winningHooks);
    const mergedCtas = mergeUnique(existing.winningCtas as string[] || [], winningCtas);
    const mergedVisual = mergeUnique(existing.winningVisualPatterns as string[] || [], winningVisualPatterns);
    const mergedTriggers = mergeUnique(existing.winningTriggers as string[] || [], winningTriggers);
    const mergedLosing = mergeUnique(existing.losingPatterns as string[] || [], losingPatterns);
    const mergedDoNotRepeat = mergeUnique(existing.doNotRepeat as string[] || [], doNotRepeat);

    const [updated] = await db.update(learningLoopPlaybooks)
      .set({
        winningHooks: mergedHooks,
        winningCtas: mergedCtas,
        winningVisualPatterns: mergedVisual,
        winningTriggers: mergedTriggers,
        losingPatterns: mergedLosing,
        doNotRepeat: mergedDoNotRepeat,
        avgWinningRoas: avgWinningRoas ?? existing.avgWinningRoas,
        avgWinningCtr: avgWinningCtr ?? existing.avgWinningCtr,
        totalAnalysisRuns: (existing.totalAnalysisRuns || 0) + 1,
        lastAnalysisAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(learningLoopPlaybooks.id, existing.id))
      .returning();

    return updated;
  }

  const [created] = await db.insert(learningLoopPlaybooks)
    .values({
      productSlug,
      productName,
      winningHooks,
      winningCtas,
      winningVisualPatterns,
      winningTriggers,
      losingPatterns,
      doNotRepeat,
      avgWinningRoas: avgWinningRoas,
      avgWinningCtr: avgWinningCtr,
      totalAnalysisRuns: 1,
      lastAnalysisAt: new Date(),
    })
    .returning();

  return created;
}

export async function buildProductLearningSummary(productSlug: string): Promise<{
  playbook: LearningLoopPlaybook | null;
  topHooks: string[];
  topCtas: string[];
  avoidPatterns: string[];
  recommendations: string[];
  analysisCount: number;
}> {
  const [playbook] = await db.select().from(learningLoopPlaybooks)
    .where(eq(learningLoopPlaybooks.productSlug, productSlug));

  if (!playbook) {
    return {
      playbook: null,
      topHooks: [],
      topCtas: [],
      avoidPatterns: [],
      recommendations: ["Ingen analysedata ennå — kjør en kampanjeanalyse først"],
      analysisCount: 0,
    };
  }

  const recommendations: string[] = [];
  const hooks = (playbook.winningHooks as string[]) || [];
  const ctas = (playbook.winningCtas as string[]) || [];
  const losing = (playbook.doNotRepeat as string[]) || [];

  if (hooks.length > 0) {
    recommendations.push(`Bruk hooks som "${hooks[0]}" — dette fungerer best for ${playbook.productName}`);
  }
  if (ctas.length > 0) {
    recommendations.push(`Foretrukket CTA: "${ctas[0]}"`);
  }
  if (losing.length > 0) {
    recommendations.push(`Unngå: ${losing.slice(0, 3).join(", ")}`);
  }
  if (playbook.avgWinningRoas) {
    recommendations.push(`Vinnende varianter har snitt ROAS ${playbook.avgWinningRoas.toFixed(1)}x`);
  }

  return {
    playbook,
    topHooks: hooks.slice(0, 5),
    topCtas: ctas.slice(0, 5),
    avoidPatterns: losing.slice(0, 10),
    recommendations,
    analysisCount: playbook.totalAnalysisRuns || 0,
  };
}

export async function getAllPlaybooks(): Promise<LearningLoopPlaybook[]> {
  return db.select().from(learningLoopPlaybooks).orderBy(learningLoopPlaybooks.productName);
}

export async function getPlaybook(productSlug: string): Promise<LearningLoopPlaybook | null> {
  const [pb] = await db.select().from(learningLoopPlaybooks)
    .where(eq(learningLoopPlaybooks.productSlug, productSlug));
  return pb || null;
}

function extractDimensionValues(patterns: Array<{ pattern: string }>, prefix: string): string[] {
  return patterns
    .filter(p => p.pattern.startsWith(`${prefix}:`))
    .map(p => p.pattern.split(":").slice(1).join(":"));
}

function mergeUnique(existing: string[], incoming: string[]): string[] {
  const set = new Set([...existing, ...incoming]);
  return [...set].slice(0, 50);
}
