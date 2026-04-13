import OpenAI from "openai";
import { db } from "../db";
import { generationEngines, generationAttempts, qualityGateEvaluations } from "@shared/schema";
import { eq, desc, asc, and } from "drizzle-orm";
import type { GenerationEngine, GenerationAttempt } from "@shared/schema";
import { evaluateQualityGate, type QualityGateInput, type QualityGateResult } from "./quality-gate-engine";
import { uploadBufferToStorage } from "../creative-studio";
import crypto from "crypto";

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

export interface ImageGenerationParams {
  prompt: string;
  width?: number;
  height?: number;
  quality?: "standard" | "high";
  style?: string;
  negativePrompt?: string;
  referenceImageUrl?: string;
  contentType?: string;
}

export interface ImageResult {
  imageUrl: string | null;
  imageBuffer: Buffer;
  engineSlug: string;
  durationMs: number;
  metadata?: Record<string, unknown>;
}

export interface VideoGenerationParams {
  prompt: string;
  mode: "text-to-video" | "image-to-video";
  sourceImageUrl?: string;
  duration?: number;
  aspectRatio?: string;
}

export interface VideoResult {
  videoUrl: string | null;
  engineSlug: string;
  durationMs: number;
  metadata?: Record<string, unknown>;
}

export interface GenerationRequest {
  prompt: string;
  type: "image" | "video";
  params: ImageGenerationParams | VideoGenerationParams;
  preferredEngine?: string;
  qualityGateConfig?: {
    enabled: boolean;
    threshold?: number;
    maxAttempts?: number;
    brandRules?: Record<string, unknown>;
    productReferences?: string[];
    targetAudience?: string;
    intendedMessage?: string;
  };
}

export interface GenerationPipelineResult {
  finalResult: ImageResult | VideoResult | null;
  attempts: Array<{
    attemptNumber: number;
    engineSlug: string;
    qualityScore?: number;
    passed: boolean;
    feedback?: QualityGateResult["feedback"];
  }>;
  qualityGateResult?: QualityGateResult;
  groupId: string;
}

const DEFAULT_IMAGE_ENGINES: Array<{
  name: string;
  slug: string;
  provider: string;
  modelId: string;
  priority: number;
  cost: number;
  type: "image";
}> = [
  { name: "GPT Image 1", slug: "gpt-image-1", provider: "openai", modelId: "gpt-image-1", priority: 1, cost: 0.04, type: "image" },
  { name: "Flux Pro", slug: "flux-pro", provider: "black-forest-labs", modelId: "flux-pro-1.1", priority: 2, cost: 0.05, type: "image" },
  { name: "Ideogram 3", slug: "ideogram-3", provider: "ideogram", modelId: "ideogram-v3", priority: 3, cost: 0.04, type: "image" },
  { name: "Stable Diffusion 3.5", slug: "sd-3.5", provider: "stability-ai", modelId: "sd3.5-large", priority: 4, cost: 0.03, type: "image" },
];

const DEFAULT_VIDEO_ENGINES: Array<{
  name: string;
  slug: string;
  provider: string;
  modelId: string;
  priority: number;
  cost: number;
  type: "video";
}> = [
  { name: "Kling AI", slug: "kling", provider: "kling", modelId: "kling-v1", priority: 1, cost: 0.10, type: "video" },
  { name: "Runway Gen-4", slug: "runway-gen4", provider: "runway", modelId: "gen-4", priority: 2, cost: 0.15, type: "video" },
];

export async function getAvailableEngines(type?: "image" | "video"): Promise<GenerationEngine[]> {
  try {
    let query = db.select().from(generationEngines).orderBy(asc(generationEngines.priority));
    const results = await query;
    if (type) {
      return results.filter(e => e.type === type && e.available === "active");
    }
    return results.filter(e => e.available === "active");
  } catch {
    return [];
  }
}

export async function getAllEngines(): Promise<GenerationEngine[]> {
  try {
    return await db.select().from(generationEngines).orderBy(asc(generationEngines.priority));
  } catch {
    return [];
  }
}

export async function getEngineBySlug(slug: string): Promise<GenerationEngine | undefined> {
  const [engine] = await db.select().from(generationEngines).where(eq(generationEngines.slug, slug));
  return engine;
}

export async function updateEngineStats(
  slug: string,
  passed: boolean,
  score: number,
  contentType: string
): Promise<void> {
  const engine = await getEngineBySlug(slug);
  if (!engine) return;

  const stats = engine.stats || {
    totalGenerations: 0,
    totalPassed: 0,
    passRate: 0,
    avgScore: 0,
    byContentType: {},
  };

  stats.totalGenerations += 1;
  if (passed) stats.totalPassed += 1;
  stats.passRate = Math.round((stats.totalPassed / stats.totalGenerations) * 100);
  stats.avgScore = Math.round(
    ((stats.avgScore * (stats.totalGenerations - 1)) + score) / stats.totalGenerations
  );

  if (!stats.byContentType[contentType]) {
    stats.byContentType[contentType] = { generations: 0, passed: 0, passRate: 0 };
  }
  stats.byContentType[contentType].generations += 1;
  if (passed) stats.byContentType[contentType].passed += 1;
  stats.byContentType[contentType].passRate = Math.round(
    (stats.byContentType[contentType].passed / stats.byContentType[contentType].generations) * 100
  );

  await db.update(generationEngines)
    .set({ stats, updatedAt: new Date() })
    .where(eq(generationEngines.slug, slug));
}

export async function seedDefaultEngines(): Promise<void> {
  const existing = await db.select().from(generationEngines);
  if (existing.length > 0) return;

  for (const eng of [...DEFAULT_IMAGE_ENGINES, ...DEFAULT_VIDEO_ENGINES]) {
    await db.insert(generationEngines).values({
      name: eng.name,
      slug: eng.slug,
      type: eng.type,
      provider: eng.provider,
      modelId: eng.modelId,
      priority: eng.priority,
      costPerGeneration: eng.cost,
      available: "active",
      capabilities: {
        modes: eng.type === "video" ? ["text-to-video", "image-to-video"] : ["text-to-image"],
      },
      stats: {
        totalGenerations: 0,
        totalPassed: 0,
        passRate: 0,
        avgScore: 0,
        byContentType: {},
      },
    }).onConflictDoNothing();
  }
  console.log("[GenerationRouter] Seeded default engines");
}

function selectOpenAISize(width?: number, height?: number): "1024x1024" | "1536x1024" | "1024x1536" {
  if (!width || !height) return "1024x1024";
  const ratio = width / height;
  if (ratio > 1.2) return "1536x1024";
  if (ratio < 0.8) return "1024x1536";
  return "1024x1024";
}

type ImageEngineAdapter = (params: ImageGenerationParams) => Promise<ImageResult>;

async function openaiImageAdapter(params: ImageGenerationParams): Promise<ImageResult> {
  const startTime = Date.now();
  const size = selectOpenAISize(params.width, params.height);
  const response = await openai.images.generate({
    model: "gpt-image-1",
    prompt: params.prompt,
    n: 1,
    size,
    quality: params.quality === "high" ? "high" : "medium",
  });

  const imageData = response.data?.[0];
  if (!imageData?.b64_json) {
    throw new Error("No image data returned from OpenAI");
  }

  const buffer = Buffer.from(imageData.b64_json, "base64");
  const hash = crypto.randomBytes(4).toString("hex");
  const filename = `gen-gpt-image-1-${Date.now()}-${hash}.png`;
  const url = await uploadBufferToStorage(buffer, filename, "image/png", "generated");

  return { imageUrl: url, imageBuffer: buffer, engineSlug: "gpt-image-1", durationMs: Date.now() - startTime };
}

function createStubAdapter(slug: string): ImageEngineAdapter {
  return async (params: ImageGenerationParams) => {
    console.log(`[GenerationRouter] Engine ${slug} requires API key — routing to gpt-image-1`);
    const result = await openaiImageAdapter(params);
    return { ...result, engineSlug: slug, metadata: { routedVia: "gpt-image-1", reason: "api_key_not_configured" } };
  };
}

const IMAGE_ENGINE_REGISTRY: Record<string, ImageEngineAdapter> = {
  "gpt-image-1": openaiImageAdapter,
  "flux-pro": createStubAdapter("flux-pro"),
  "ideogram-3": createStubAdapter("ideogram-3"),
  "sd-3.5": createStubAdapter("sd-3.5"),
};

export function registerImageEngine(slug: string, adapter: ImageEngineAdapter): void {
  IMAGE_ENGINE_REGISTRY[slug] = adapter;
}

async function generateWithEngine(
  engineSlug: string,
  params: ImageGenerationParams
): Promise<ImageResult> {
  const adapter = IMAGE_ENGINE_REGISTRY[engineSlug];
  if (adapter) {
    return adapter(params);
  }
  console.log(`[GenerationRouter] No adapter for ${engineSlug} — falling back to gpt-image-1`);
  const result = await openaiImageAdapter(params);
  return { ...result, engineSlug, metadata: { routedVia: "gpt-image-1", reason: "no_adapter" } };
}

async function generateVideoWithEngine(
  engineSlug: string,
  params: VideoGenerationParams
): Promise<VideoResult> {
  const startTime = Date.now();

  console.log(`[GenerationRouter] Video engine ${engineSlug} — stubbed (API keys required)`);

  return {
    videoUrl: null,
    engineSlug,
    durationMs: Date.now() - startTime,
    metadata: {
      status: "stub",
      message: `Video engine ${engineSlug} requires API key configuration`,
      prompt: params.prompt,
      mode: params.mode,
    },
  };
}

export async function runGenerationPipeline(
  request: GenerationRequest
): Promise<GenerationPipelineResult> {
  const groupId = crypto.randomUUID();
  const qgConfig = request.qualityGateConfig;
  const maxAttempts = qgConfig?.maxAttempts || 3;
  const threshold = qgConfig?.threshold || 70;
  const attempts: GenerationPipelineResult["attempts"] = [];

  const engines = await getAvailableEngines(request.type);
  const engineOrder = request.preferredEngine
    ? [
        ...engines.filter(e => e.slug === request.preferredEngine),
        ...engines.filter(e => e.slug !== request.preferredEngine),
      ]
    : engines;

  if (engineOrder.length === 0) {
    const defaultSlug = request.type === "video" ? "kling" : "gpt-image-1";
    engineOrder.push({
      id: "default",
      name: defaultSlug,
      slug: defaultSlug,
      type: request.type,
      provider: "fallback",
      modelId: defaultSlug,
      priority: 0,
      costPerGeneration: 0,
      available: "active",
      capabilities: null,
      config: null,
      stats: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  }

  let currentPrompt = request.params.prompt || request.prompt;
  let finalResult: ImageResult | VideoResult | null = null;
  let finalQgResult: QualityGateResult | undefined;
  let attemptNumber = 0;

  for (const engine of engineOrder) {
    for (let retry = 0; retry < maxAttempts; retry++) {
      attemptNumber++;

      try {
        let result: ImageResult | VideoResult;

        if (request.type === "image") {
          result = await generateWithEngine(engine.slug, {
            ...(request.params as ImageGenerationParams),
            prompt: currentPrompt,
          });
        } else {
          result = await generateVideoWithEngine(engine.slug, {
            ...(request.params as VideoGenerationParams),
            prompt: currentPrompt,
          });
        }

        await db.insert(generationAttempts).values({
          groupId,
          attemptNumber,
          engineSlug: engine.slug,
          prompt: currentPrompt,
          contentType: request.type,
          resultUrl: request.type === "image"
            ? (result as ImageResult).imageUrl
            : (result as VideoResult).videoUrl,
          status: "completed",
          durationMs: result.durationMs,
        });

        if (!qgConfig?.enabled) {
          attempts.push({
            attemptNumber,
            engineSlug: engine.slug,
            passed: true,
          });
          finalResult = result;
          return { finalResult, attempts, groupId };
        }

        const imageResult = result as ImageResult;
        if (!imageResult.imageUrl && !imageResult.imageBuffer) {
          attempts.push({
            attemptNumber,
            engineSlug: engine.slug,
            passed: false,
            feedback: { strengths: [], weaknesses: ["No image generated"], suggestions: [], improvedPrompt: currentPrompt },
          });
          continue;
        }

        const qgInput: QualityGateInput = {
          imageBuffer: imageResult.imageBuffer,
          originalPrompt: request.prompt,
          currentPrompt,
          contentType: request.params.contentType || "ad_creative",
          brandRules: qgConfig.brandRules,
          productReferences: qgConfig.productReferences,
          targetAudience: qgConfig.targetAudience,
          intendedMessage: qgConfig.intendedMessage,
        };

        const qgResult = await evaluateQualityGate(qgInput, qgConfig.threshold);
        finalQgResult = qgResult;

        await db.insert(qualityGateEvaluations).values({
          generationId: groupId,
          engineSlug: engine.slug,
          contentType: request.type,
          prompt: currentPrompt,
          imageUrl: imageResult.imageUrl,
          overallScore: qgResult.overallScore,
          passed: qgResult.passed ? "true" : "false",
          scores: qgResult.scores,
          feedback: qgResult.feedback,
          perspectiveMatch: qgResult.perspectiveMatch,
          attemptNumber,
        });

        await db.update(generationAttempts)
          .set({
            qualityScore: qgResult.overallScore,
            passed: qgResult.passed ? "true" : "false",
            feedback: qgResult.feedback,
          })
          .where(and(
            eq(generationAttempts.groupId, groupId),
            eq(generationAttempts.attemptNumber, attemptNumber)
          ));

        await updateEngineStats(engine.slug, qgResult.passed, qgResult.overallScore, request.type);

        attempts.push({
          attemptNumber,
          engineSlug: engine.slug,
          qualityScore: qgResult.overallScore,
          passed: qgResult.passed,
          feedback: qgResult.feedback,
        });

        if (qgResult.passed) {
          finalResult = result;
          return { finalResult, attempts, qualityGateResult: finalQgResult, groupId };
        }

        if (qgResult.feedback.improvedPrompt) {
          currentPrompt = qgResult.feedback.improvedPrompt;
        }

      } catch (error) {
        const errorMsg = error instanceof Error ? error.message : "Unknown error";
        console.error(`[GenerationRouter] Attempt ${attemptNumber} with ${engine.slug} failed:`, errorMsg);

        await db.insert(generationAttempts).values({
          groupId,
          attemptNumber,
          engineSlug: engine.slug,
          prompt: currentPrompt,
          contentType: request.type,
          status: "failed",
          error: errorMsg,
        });

        attempts.push({
          attemptNumber,
          engineSlug: engine.slug,
          passed: false,
          feedback: { strengths: [], weaknesses: [errorMsg], suggestions: [] },
        });
      }
    }

    currentPrompt = request.params.prompt || request.prompt;
  }

  if (!finalResult && attempts.length > 0) {
    const lastSuccessful = attempts.filter(a => a.qualityScore !== undefined).pop();
    if (lastSuccessful) {
      console.log(`[GenerationRouter] No attempt passed quality gate. Best score: ${lastSuccessful.qualityScore}`);
    }
  }

  return { finalResult, attempts, qualityGateResult: finalQgResult, groupId };
}

export async function getGenerationHistory(groupId: string): Promise<GenerationAttempt[]> {
  return db.select().from(generationAttempts)
    .where(eq(generationAttempts.groupId, groupId))
    .orderBy(asc(generationAttempts.attemptNumber));
}

export async function getEngineStats(): Promise<GenerationEngine[]> {
  return db.select().from(generationEngines).orderBy(asc(generationEngines.priority));
}
