import { db } from "../db";
import { orchestrationRuns, llmRuns } from "@shared/schema";
import { eq, desc } from "drizzle-orm";
import type { InsertOrchestrationRun, InsertLlmRun, OrchestrationRun, LlmRun } from "@shared/schema";
import { getModelForEngine, type EngineType } from "./model-router";
import { generateAngles, scoreAngles, classifyAngles, type AngleInput, type GeneratedAngle } from './angle-engine';
import { generatePlatformCopy, type CopyInput, type GeneratedCopySet } from './copy-engine';
import { buildVisualPlan, type VisualInput, type VisualPlan } from './visual-engine';
import { runFullComplianceCheck, type ComplianceInput, type ComplianceResult } from './compliance-engine';
import { runFullCritic, type CriticInput, type CriticResult } from './critic-engine';
import { analysisRuns, adCampaigns, adCreativeVariants } from "@shared/schema";
import { runFullAnalysis, type AnalysisResult } from "./analysis-engine";
import { applyPlaybookUpdate } from "./playbook-engine";

export async function getAllOrchestrationRuns(): Promise<OrchestrationRun[]> {
  return db.select().from(orchestrationRuns).orderBy(desc(orchestrationRuns.createdAt)).limit(50);
}

export async function getOrchestrationRunById(id: string): Promise<OrchestrationRun | undefined> {
  const [run] = await db.select().from(orchestrationRuns).where(eq(orchestrationRuns.id, id));
  return run;
}

export async function createOrchestrationRun(data: InsertOrchestrationRun): Promise<OrchestrationRun> {
  const [run] = await db.insert(orchestrationRuns).values(data as any).returning();
  return run;
}

export async function updateOrchestrationRun(id: string, data: Partial<OrchestrationRun>): Promise<OrchestrationRun | undefined> {
  const [run] = await db.update(orchestrationRuns)
    .set(data as any)
    .where(eq(orchestrationRuns.id, id))
    .returning();
  return run;
}

export async function deleteOrchestrationRun(id: string): Promise<void> {
  await db.delete(orchestrationRuns).where(eq(orchestrationRuns.id, id));
}

export async function logLlmRun(data: InsertLlmRun): Promise<LlmRun> {
  const [run] = await db.insert(llmRuns).values(data as any).returning();
  return run;
}

export async function getRecentLlmRuns(limit = 20): Promise<LlmRun[]> {
  return db.select().from(llmRuns).orderBy(desc(llmRuns.createdAt)).limit(limit);
}

interface EngineStep {
  engine: EngineType;
  execute: () => Promise<unknown>;
}

interface DbPipelineResult {
  orchestrationRunId: string;
  results: Record<string, unknown>;
  status: "completed" | "failed";
  error?: string;
}

export async function runPipeline(
  pipelineType: string,
  steps: EngineStep[],
  inputData?: unknown
): Promise<DbPipelineResult> {
  const orchestrationRun = await createOrchestrationRun({
    pipelineType,
    status: "running",
    steps: steps.map(s => ({ engine: s.engine, status: "pending" })),
    inputData: inputData as Record<string, unknown>,
  });

  const startTime = Date.now();
  const results: Record<string, unknown> = {};
  const stepStatuses: Array<{ engine: string; status: string; durationMs?: number; error?: string }> = [];

  for (const step of steps) {
    const stepStart = Date.now();
    try {
      const modelConfig = getModelForEngine(step.engine);

      const result = await step.execute();
      const stepDuration = Date.now() - stepStart;

      results[step.engine] = result;
      stepStatuses.push({ engine: step.engine, status: "completed", durationMs: stepDuration });

      await logLlmRun({
        engine: step.engine,
        model: modelConfig.model,
        durationMs: stepDuration,
        status: "success",
        metadata: { pipelineType, orchestrationRunId: orchestrationRun.id },
      });
    } catch (err) {
      const stepDuration = Date.now() - stepStart;
      const errorMsg = err instanceof Error ? err.message : "Unknown error";
      stepStatuses.push({ engine: step.engine, status: "failed", durationMs: stepDuration, error: errorMsg });

      await logLlmRun({
        engine: step.engine,
        model: getModelForEngine(step.engine).model,
        durationMs: stepDuration,
        status: "error",
        error: errorMsg,
        metadata: { pipelineType, orchestrationRunId: orchestrationRun.id },
      });

      await updateOrchestrationRun(orchestrationRun.id, {
        status: "failed",
        steps: stepStatuses,
        error: `Step ${step.engine} failed: ${errorMsg}`,
        totalDurationMs: Date.now() - startTime,
        completedAt: new Date(),
      });

      return {
        orchestrationRunId: orchestrationRun.id,
        results,
        status: "failed",
        error: errorMsg,
      };
    }
  }

  await updateOrchestrationRun(orchestrationRun.id, {
    status: "completed",
    steps: stepStatuses,
    outputData: results as Record<string, unknown>,
    totalDurationMs: Date.now() - startTime,
    completedAt: new Date(),
  });

  return {
    orchestrationRunId: orchestrationRun.id,
    results,
    status: "completed",
  };
}

export function validateContract(
  engineOutput: unknown,
  requiredFields: string[]
): { valid: boolean; missing: string[] } {
  if (!engineOutput || typeof engineOutput !== "object") {
    return { valid: false, missing: requiredFields };
  }

  const obj = engineOutput as Record<string, unknown>;
  const missing = requiredFields.filter(f => !(f in obj) || obj[f] === null || obj[f] === undefined);
  return { valid: missing.length === 0, missing };
}

export interface CreativeDNA {
  hookCategory: string;
  trigger: string;
  format: string;
  tone: string;
  funnelStage: 'cold' | 'warm' | 'hot';
  ctaType: 'soft' | 'hard';
  platform: string;
  angleId: string;
  complianceScore: number;
  criticScore: number;
}

export interface PipelineInput {
  productProfile: AngleInput['productProfile'];
  brandRules: AngleInput['brandRules'] & {
    primaryColor: string;
    secondaryColor: string;
    fontFamily: string;
    productTopRule: boolean;
  };
  strategyBrief: AngleInput['strategyBrief'];
  mediaLibrary: VisualInput['mediaLibrary'];
  performancePatterns?: string;
  selectedAngleIds?: string[];
}

export interface PipelineVariant {
  angle: GeneratedAngle;
  copySet: GeneratedCopySet;
  visualPlan: VisualPlan;
  complianceResult: ComplianceResult;
  criticResult: CriticResult;
  creativeDna: CreativeDNA;
}

export interface PipelineResult {
  angles: GeneratedAngle[];
  selectedAngles: GeneratedAngle[];
  variants: PipelineVariant[];
  summary: {
    totalVariants: number;
    passedCompliance: number;
    averageCriticScore: number;
    averageComplianceScore: number;
  };
}

export async function runAnglePhase(input: PipelineInput): Promise<GeneratedAngle[]> {
  const angleInput: AngleInput = {
    productProfile: input.productProfile,
    strategyBrief: input.strategyBrief,
    brandRules: input.brandRules,
    performancePatterns: input.performancePatterns,
  };

  const raw = await generateAngles(angleInput);
  const scored = scoreAngles(raw);
  return scored;
}

export async function runCopyPhase(
  angle: GeneratedAngle,
  input: PipelineInput
): Promise<GeneratedCopySet> {
  const funnelStage: CopyInput['funnelStage'] =
    ['education', 'news'].includes(angle.hookCategory) ? 'cold' :
    ['social_proof', 'aspiration', 'ugc'].includes(angle.hookCategory) ? 'warm' : 'hot';

  const copyInput: CopyInput = {
    angle,
    productProfile: {
      name: input.productProfile.name,
      description: input.productProfile.description,
      price: input.productProfile.price,
    },
    toneRules: {
      tone: input.strategyBrief.tone,
      language: 'Norsk bokmål',
      approvedClaims: input.brandRules.approvedClaims,
      forbiddenClaims: input.brandRules.forbiddenClaims,
    },
    platforms: input.strategyBrief.platforms,
    funnelStage,
  };

  return generatePlatformCopy(copyInput);
}

export function runVisualPhase(
  angle: GeneratedAngle,
  platform: string,
  input: PipelineInput
): VisualPlan {
  const visualInput: VisualInput = {
    angle,
    platform,
    mediaLibrary: input.mediaLibrary || [],
    brandRules: {
      primaryColor: input.brandRules.primaryColor,
      secondaryColor: input.brandRules.secondaryColor,
      fontFamily: input.brandRules.fontFamily,
      productTopRule: input.brandRules.productTopRule,
    },
  };

  return buildVisualPlan(visualInput);
}

export async function runCompliancePhase(
  copySet: GeneratedCopySet,
  platform: string,
  input: PipelineInput
): Promise<ComplianceResult> {
  const allTexts: Record<string, string> = {};
  for (const pc of copySet.platformCopies) {
    for (const [field, value] of Object.entries(pc.fields)) {
      allTexts[`${pc.platform}_${field}`] = value;
    }
  }

  const complianceInput: ComplianceInput = {
    texts: allTexts,
    platform,
    productRules: {
      forbiddenClaims: input.brandRules.forbiddenClaims,
      approvedClaims: input.brandRules.approvedClaims,
      disclaimerRequired: true,
      disclaimerText: 'Kosttilskudd erstatter ikke et variert kosthold.',
    },
  };

  return runFullComplianceCheck(complianceInput);
}

export async function runCriticPhase(
  copySet: GeneratedCopySet,
  angle: GeneratedAngle,
  platform: string,
  funnelStage: 'cold' | 'warm' | 'hot'
): Promise<CriticResult> {
  const allTexts: Record<string, string> = {};
  for (const pc of copySet.platformCopies) {
    for (const [field, value] of Object.entries(pc.fields)) {
      allTexts[`${pc.platform}_${field}`] = value;
    }
  }

  const criticInput: CriticInput = {
    texts: allTexts,
    angle: {
      hookCategory: angle.hookCategory,
      trigger: angle.trigger,
      title: angle.title,
    },
    funnelStage,
    platform,
  };

  return runFullCritic(criticInput);
}

export function buildCreativeDNA(
  angle: GeneratedAngle,
  copySet: GeneratedCopySet,
  complianceResult: ComplianceResult,
  criticResult: CriticResult,
  platform: string,
  tone: string,
  funnelStage: 'cold' | 'warm' | 'hot'
): CreativeDNA {
  const allTexts = copySet.platformCopies
    .flatMap(pc => Object.values(pc.fields))
    .join(' ')
    .toLowerCase();

  const ctaType: 'soft' | 'hard' =
    /kjøp|bestill|siste sjanse|nå/i.test(allTexts) ? 'hard' : 'soft';

  return {
    hookCategory: angle.hookCategory,
    trigger: angle.trigger,
    format: 'image',
    tone,
    funnelStage,
    ctaType,
    platform,
    angleId: angle.id,
    complianceScore: complianceResult.complianceScore,
    criticScore: criticResult.overallScore,
  };
}

export async function runFullPipeline(input: PipelineInput): Promise<PipelineResult> {
  const angles = await runAnglePhase(input);

  const selectedAngles = input.selectedAngleIds
    ? angles.filter(a => input.selectedAngleIds!.includes(a.id))
    : angles.slice(0, 3);

  const variants: PipelineVariant[] = [];
  const primaryPlatform = input.strategyBrief.platforms[0] || 'meta';

  for (const angle of selectedAngles) {
    const funnelStage: 'cold' | 'warm' | 'hot' =
      ['education', 'news'].includes(angle.hookCategory) ? 'cold' :
      ['social_proof', 'aspiration', 'ugc'].includes(angle.hookCategory) ? 'warm' : 'hot';

    const copySet = await runCopyPhase(angle, input);
    const visualPlan = runVisualPhase(angle, primaryPlatform, input);
    const complianceResult = await runCompliancePhase(copySet, primaryPlatform, input);
    const criticResult = await runCriticPhase(copySet, angle, primaryPlatform, funnelStage);
    const creativeDna = buildCreativeDNA(
      angle, copySet, complianceResult, criticResult,
      primaryPlatform, input.strategyBrief.tone, funnelStage
    );

    variants.push({
      angle,
      copySet,
      visualPlan,
      complianceResult,
      criticResult,
      creativeDna,
    });
  }

  const passedCompliance = variants.filter(v => v.complianceResult.passed).length;
  const avgCritic = variants.length > 0
    ? Math.round(variants.reduce((s, v) => s + v.criticResult.overallScore, 0) / variants.length)
    : 0;
  const avgCompliance = variants.length > 0
    ? Math.round(variants.reduce((s, v) => s + v.complianceResult.complianceScore, 0) / variants.length)
    : 0;

  return {
    angles,
    selectedAngles,
    variants,
    summary: {
      totalVariants: variants.length,
      passedCompliance,
      averageCriticScore: avgCritic,
      averageComplianceScore: avgCompliance,
    },
  };
}

export interface CampaignAnalysisFlowResult {
  analysisRunId: string;
  analysis: AnalysisResult;
  playbookUpdated: boolean;
  productSlug: string | null;
}

export async function runCampaignAnalysisFlow(
  campaignId: string,
  productSlug?: string
): Promise<CampaignAnalysisFlowResult> {
  const [campaign] = await db.select().from(adCampaigns)
    .where(eq(adCampaigns.id, campaignId));

  if (!campaign) {
    throw new Error(`Kampanje ${campaignId} ikke funnet`);
  }

  const slug = productSlug || campaign.name.toLowerCase().replace(/[^a-z0-9æøå]+/g, "-").slice(0, 40);
  const productName = campaign.name;

  const [run] = await db.insert(analysisRuns)
    .values({
      type: "campaign",
      campaignId,
      productSlug: slug,
      status: "running",
    })
    .returning();

  try {
    const analysis = await runFullAnalysis(campaignId, slug);

    let playbookUpdated = false;
    if (analysis.variantsAnalyzed > 0) {
      await applyPlaybookUpdate(slug, productName, analysis);
      playbookUpdated = true;
    }

    await db.update(analysisRuns)
      .set({
        status: "completed",
        winningPatterns: analysis.winningPatterns,
        losingPatterns: analysis.losingPatterns,
        hookPerformance: analysis.hookPerformance,
        ctaPerformance: analysis.ctaPerformance,
        visualPatternPerformance: analysis.visualPatternPerformance,
        nextTestRecommendations: analysis.nextTestRecommendations,
        summary: analysis.summary,
        variantsAnalyzed: analysis.variantsAnalyzed,
        playbookUpdated,
      })
      .where(eq(analysisRuns.id, run.id));

    return {
      analysisRunId: run.id,
      analysis,
      playbookUpdated,
      productSlug: slug,
    };
  } catch (error) {
    await db.update(analysisRuns)
      .set({ status: "failed", summary: error instanceof Error ? error.message : "Ukjent feil" })
      .where(eq(analysisRuns.id, run.id));
    throw error;
  }
}

export async function runProductAnalysisFlow(productSlug: string): Promise<CampaignAnalysisFlowResult> {
  const [run] = await db.insert(analysisRuns)
    .values({
      type: "product",
      productSlug,
      status: "running",
    })
    .returning();

  try {
    const analysis = await runFullAnalysis(undefined, productSlug);

    let playbookUpdated = false;
    if (analysis.variantsAnalyzed > 0) {
      await applyPlaybookUpdate(productSlug, productSlug, analysis);
      playbookUpdated = true;
    }

    await db.update(analysisRuns)
      .set({
        status: "completed",
        winningPatterns: analysis.winningPatterns,
        losingPatterns: analysis.losingPatterns,
        hookPerformance: analysis.hookPerformance,
        ctaPerformance: analysis.ctaPerformance,
        visualPatternPerformance: analysis.visualPatternPerformance,
        nextTestRecommendations: analysis.nextTestRecommendations,
        summary: analysis.summary,
        variantsAnalyzed: analysis.variantsAnalyzed,
        playbookUpdated,
      })
      .where(eq(analysisRuns.id, run.id));

    return {
      analysisRunId: run.id,
      analysis,
      playbookUpdated,
      productSlug,
    };
  } catch (error) {
    await db.update(analysisRuns)
      .set({ status: "failed", summary: error instanceof Error ? error.message : "Ukjent feil" })
      .where(eq(analysisRuns.id, run.id));
    throw error;
  }
}

export async function getAnalysisHistory(options?: { campaignId?: string; productSlug?: string; limit?: number }) {
  const limit = options?.limit || 20;

  if (options?.campaignId) {
    return db.select().from(analysisRuns)
      .where(eq(analysisRuns.campaignId, options.campaignId))
      .orderBy(analysisRuns.createdAt)
      .limit(limit);
  }

  if (options?.productSlug) {
    return db.select().from(analysisRuns)
      .where(eq(analysisRuns.productSlug, options.productSlug))
      .orderBy(analysisRuns.createdAt)
      .limit(limit);
  }

  return db.select().from(analysisRuns)
    .orderBy(analysisRuns.createdAt)
    .limit(limit);
}
