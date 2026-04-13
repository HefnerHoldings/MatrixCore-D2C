import { db } from "../db";
import { strategyBriefs, testHypotheses } from "@shared/schema";
import { eq, desc } from "drizzle-orm";
import type { InsertStrategyBrief, InsertTestHypothesis, StrategyBrief, TestHypothesis, ProductProfile, ProductPlaybook } from "@shared/schema";
import type { BrandRule } from "@shared/schema";
import { getPlaybook } from "./playbook-engine";

export async function getAllStrategyBriefs(): Promise<StrategyBrief[]> {
  return db.select().from(strategyBriefs).orderBy(desc(strategyBriefs.createdAt));
}

export async function getStrategyBriefById(id: string): Promise<StrategyBrief | undefined> {
  const [brief] = await db.select().from(strategyBriefs).where(eq(strategyBriefs.id, id));
  return brief;
}

export async function createStrategyBrief(data: InsertStrategyBrief): Promise<StrategyBrief> {
  const [brief] = await db.insert(strategyBriefs).values(data as any).returning();
  return brief;
}

export async function updateStrategyBrief(id: string, data: Partial<InsertStrategyBrief>): Promise<StrategyBrief | undefined> {
  const [brief] = await db.update(strategyBriefs)
    .set({ ...data, updatedAt: new Date() } as any)
    .where(eq(strategyBriefs.id, id))
    .returning();
  return brief;
}

export async function getHypothesesByBriefId(briefId: string): Promise<TestHypothesis[]> {
  return db.select().from(testHypotheses).where(eq(testHypotheses.strategyBriefId, briefId));
}

export async function createTestHypothesis(data: InsertTestHypothesis): Promise<TestHypothesis> {
  const [hyp] = await db.insert(testHypotheses).values(data as any).returning();
  return hyp;
}

export async function updateTestHypothesis(id: string, data: Partial<InsertTestHypothesis>): Promise<TestHypothesis | undefined> {
  const [hyp] = await db.update(testHypotheses)
    .set({ ...data, updatedAt: new Date() } as any)
    .where(eq(testHypotheses.id, id))
    .returning();
  return hyp;
}

export async function deleteTestHypothesis(id: string): Promise<void> {
  await db.delete(testHypotheses).where(eq(testHypotheses.id, id));
}

export async function getAllHypotheses(): Promise<TestHypothesis[]> {
  return db.select().from(testHypotheses).orderBy(desc(testHypotheses.createdAt));
}

interface BuildStrategyBriefInput {
  goal: string;
  funnelStage: string;
  productProfile: ProductProfile;
  brandRules: BrandRule[];
  playbook?: ProductPlaybook | null;
  targetAudience?: string;
}

export function buildStrategyBrief(input: BuildStrategyBriefInput): Partial<InsertStrategyBrief> {
  const { goal, funnelStage, productProfile, brandRules: rules, playbook, targetAudience } = input;

  const toneRules = rules.filter(r => r.category === "tone" && r.ruleType === "tone_words");
  const toneWords = toneRules.flatMap(r => Array.isArray(r.value) ? r.value as string[] : []);
  const toneDirective = toneWords.length > 0 ? `Bruk tone: ${toneWords.join(", ")}` : "Professional og tilgjengelig";

  const usps = (productProfile.usps as string[]) || [];
  const primaryHook = selectPrimaryHook(usps, funnelStage, playbook);
  const secondaryHooks = usps.filter(u => u !== primaryHook).slice(0, 3);

  const testVariables = selectTestVariables(funnelStage);
  const fixedVariables = selectFixedVariables(rules);
  const recommendedFormats = selectRecommendedFormats(funnelStage);

  return {
    productId: productProfile.productId,
    goal,
    funnelStage,
    primaryHook,
    secondaryHooks,
    testVariables,
    fixedVariables,
    recommendedFormats,
    targetAudience: targetAudience || ((productProfile.audiences as string[]) || [])[0] || "",
    toneDirective,
    briefJson: {
      usps,
      allowedClaims: productProfile.allowedClaims,
      forbiddenClaims: productProfile.forbiddenClaims,
      playbook: playbook ? { winning: playbook.winningPatterns, hookRankings: playbook.hookRankings } : null,
    },
    status: "draft",
  };
}

function selectPrimaryHook(usps: string[], funnelStage: string, playbook?: ProductPlaybook | null): string {
  if (playbook) {
    const hookRankings = (playbook.hookRankings as Array<{ hook: string; avgRoas: number }>) || [];
    if (hookRankings.length > 0) {
      const sorted = [...hookRankings].sort((a, b) => b.avgRoas - a.avgRoas);
      return sorted[0].hook;
    }
  }

  if (funnelStage === "tofu") return usps[0] || "Naturlig glød innenfra";
  if (funnelStage === "mofu") return usps[1] || usps[0] || "Premium ingredienser";
  return usps[2] || usps[0] || "Fornøyde kunder";
}

function selectTestVariables(funnelStage: string): string[] {
  const base = ["hook", "tone", "cta_type"];
  if (funnelStage === "tofu") return [...base, "format_pattern", "visual_priority"];
  if (funnelStage === "mofu") return [...base, "education_level"];
  return [...base, "social_proof_type"];
}

function selectFixedVariables(rules: BrandRule[]): string[] {
  const fixed: string[] = [];
  const toneRules = rules.filter(r => r.category === "tone" && r.ruleType === "avoid_words");
  if (toneRules.length > 0) fixed.push("avoid_words");
  const logoRules = rules.filter(r => r.category === "logo");
  if (logoRules.length > 0) fixed.push("logo_placement");
  fixed.push("compliance_claims");
  return fixed;
}

function selectRecommendedFormats(funnelStage: string): string[] {
  if (funnelStage === "tofu") return ["meta_feed", "stories", "tiktok"];
  if (funnelStage === "mofu") return ["meta_feed", "vg_native", "google_display"];
  return ["meta_feed", "stories"];
}

export function generateHypotheses(brief: StrategyBrief): Partial<InsertTestHypothesis>[] {
  const hypotheses: Partial<InsertTestHypothesis>[] = [];
  const testVars = (brief.testVariables as string[]) || [];

  for (const variable of testVars) {
    switch (variable) {
      case "hook":
        hypotheses.push({
          strategyBriefId: brief.id,
          hypothesis: `Å bruke "${brief.primaryHook}" som primær hook gir bedre CTR enn sekundære hooks`,
          variable: "hook",
          expectedOutcome: "15% høyere CTR",
          status: "pending",
        });
        break;
      case "tone":
        hypotheses.push({
          strategyBriefId: brief.id,
          hypothesis: `En ${brief.toneDirective?.includes("premium") ? "premium" : "casual"} tone resonerer bedre med målgruppen`,
          variable: "tone",
          expectedOutcome: "Høyere engasjement",
          status: "pending",
        });
        break;
      case "cta_type":
        hypotheses.push({
          strategyBriefId: brief.id,
          hypothesis: `"Kjøp nå" CTA gir høyere konvertering enn "Les mer" for ${brief.funnelStage} trafikk`,
          variable: "cta_type",
          expectedOutcome: "20% høyere konverteringsrate",
          status: "pending",
        });
        break;
      default:
        hypotheses.push({
          strategyBriefId: brief.id,
          hypothesis: `Variasjon i ${variable} påvirker ytelse positivt`,
          variable,
          expectedOutcome: "Bedre ROAS",
          status: "pending",
        });
    }
  }

  return hypotheses;
}

export interface LearningLoopStrategyBriefInput {
  productSlug: string;
  objective: string;
  targetAudience?: string;
  budget?: number;
  platform?: string;
}

export interface LearningLoopStrategyBrief {
  recommendedHooks: string[];
  recommendedCtas: string[];
  recommendedTone: string;
  avoidPatterns: string[];
  playbookInsights: string[];
  suggestedVariantCount: number;
  budgetAllocation: string;
}

export async function generateStrategyBrief(input: LearningLoopStrategyBriefInput): Promise<LearningLoopStrategyBrief> {
  const playbook = await getPlaybook(input.productSlug);

  const brief: LearningLoopStrategyBrief = {
    recommendedHooks: [],
    recommendedCtas: ["SHOP_NOW"],
    recommendedTone: "neutral",
    avoidPatterns: [],
    playbookInsights: [],
    suggestedVariantCount: 3,
    budgetAllocation: "Fordel jevnt mellom varianter",
  };

  if (!playbook) {
    brief.playbookInsights.push("Ingen playbook funnet — dette er første kampanje for produktet. Anbefaler bred testing.");
    brief.suggestedVariantCount = 4;
    return brief;
  }

  applyPlaybookToLearningBrief(playbook, brief, input);

  return brief;
}

function applyPlaybookToLearningBrief(
  playbook: any,
  brief: LearningLoopStrategyBrief,
  input: LearningLoopStrategyBriefInput
): void {
  const hooks = (playbook.winningHooks as string[]) || [];
  const ctas = (playbook.winningCtas as string[]) || [];
  const triggers = (playbook.winningTriggers as string[]) || [];
  const losing = (playbook.losingPatterns as string[]) || [];
  const doNotRepeat = (playbook.doNotRepeat as string[]) || [];

  if (hooks.length > 0) {
    brief.recommendedHooks = hooks.slice(0, 5);
    brief.playbookInsights.push(`Vinnende hooks fra tidligere: ${hooks.slice(0, 3).join(", ")}`);
  }

  if (ctas.length > 0) {
    brief.recommendedCtas = ctas.slice(0, 3);
    brief.playbookInsights.push(`Beste CTAer: ${ctas.slice(0, 3).join(", ")}`);
  }

  if (triggers.length > 0) {
    brief.recommendedTone = triggers[0];
    brief.playbookInsights.push(`Beste tone/trigger: ${triggers[0]}`);
  }

  if (playbook.bestPerformingTone) {
    brief.recommendedTone = playbook.bestPerformingTone;
  }

  brief.avoidPatterns = [...new Set([...losing, ...doNotRepeat])].slice(0, 10);

  if (brief.avoidPatterns.length > 0) {
    brief.playbookInsights.push(`Unngå disse mønstrene: ${brief.avoidPatterns.slice(0, 3).join(", ")}`);
  }

  if (playbook.avgWinningRoas) {
    brief.playbookInsights.push(`Historisk vinnende ROAS: ${playbook.avgWinningRoas.toFixed(1)}x`);
  }

  if (playbook.totalAnalysisRuns && playbook.totalAnalysisRuns > 3) {
    brief.suggestedVariantCount = 2;
    brief.budgetAllocation = "Konsentrer budsjett på vinnende mønstre, med 20% til nye tester";
    brief.playbookInsights.push(`${playbook.totalAnalysisRuns} analyser kjørt — playbook er moden, fokuser på optimalisering`);
  } else {
    brief.suggestedVariantCount = 4;
    brief.budgetAllocation = "Fordel jevnt — fortsatt i utforskningsfase";
    brief.playbookInsights.push("Playbook er ung — fortsett å teste bredt");
  }
}

export function buildStrategyContext(brief: LearningLoopStrategyBrief): string {
  const lines: string[] = [];
  lines.push("=== PLAYBOOK-INNSIKT ===");

  if (brief.playbookInsights.length > 0) {
    for (const insight of brief.playbookInsights) {
      lines.push(`• ${insight}`);
    }
  }

  if (brief.recommendedHooks.length > 0) {
    lines.push(`\nAnbefalte hooks: ${brief.recommendedHooks.join(", ")}`);
  }

  if (brief.avoidPatterns.length > 0) {
    lines.push(`\nUnngå: ${brief.avoidPatterns.join(", ")}`);
  }

  lines.push(`\nAnbefalt antall varianter: ${brief.suggestedVariantCount}`);
  lines.push(`Budsjettfordeling: ${brief.budgetAllocation}`);

  return lines.join("\n");
}
