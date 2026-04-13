import { db } from "../db";
import { orchestrationRuns, llmRuns } from "@shared/schema";
import { eq, desc } from "drizzle-orm";
import type { InsertOrchestrationRun, InsertLlmRun, OrchestrationRun, LlmRun } from "@shared/schema";
import { getModelForEngine, type EngineType } from "./model-router";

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

interface PipelineResult {
  orchestrationRunId: string;
  results: Record<string, unknown>;
  status: "completed" | "failed";
  error?: string;
}

export async function runPipeline(
  pipelineType: string,
  steps: EngineStep[],
  inputData?: unknown
): Promise<PipelineResult> {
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
