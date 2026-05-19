// Task #2489 — Cost-tracker. Skriver én rad i `ai_cost_events` per AI-kall.
// Best-effort: kaster ALDRI feil videre — observability skal ikke
// blokkere kritisk vei.
import { db } from "../../db";
import { aiCostEvents, calcAiCostUsd, type InsertAiCostEvent, type AiModule } from "@shared/schema";
import { logger } from "../../logger";

const TAG = "AiCostTracker";

export interface RecordAiCostInput {
  tenantId?: string | null;
  organizationId?: string | null;
  frontId?: string | null;
  module: AiModule | string;
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  requestId?: string | null;
  correlationId?: string | null;
  latencyMs?: number | null;
  status?: "ok" | "fallback" | "error";
  errorMessage?: string | null;
  // Hvis caller allerede vet kost (f.eks. en ekstern leverandør med pris i
  // svaret), bruk den. Ellers regner vi via `calcAiCostUsd`.
  costUsdOverride?: number | null;
}

export async function recordAiCost(input: RecordAiCostInput): Promise<void> {
  try {
    // Attribuerings-vakt: per-tenant kost-attribusjon krever `tenantId`
    // og `module` på alle hot-paths. Vi blokkerer ikke skrivingen (vi
    // logger fortsatt for å fange totalkost), men sender en synlig warn
    // slik at uattribuerte producer-paths blir oppdaget i log-aggregator.
    if (!input.tenantId || !input.module || input.module === "other") {
      logger.warn(TAG, "AI cost event missing attribution", {
        provider: input.provider,
        model: input.model,
        hasTenant: Boolean(input.tenantId),
        module: input.module ?? null,
      });
    }
    const cost = input.costUsdOverride ?? calcAiCostUsd(
      input.model,
      input.inputTokens || 0,
      input.outputTokens || 0,
    );
    const row: InsertAiCostEvent = {
      tenantId: input.tenantId ?? null,
      organizationId: input.organizationId ?? null,
      frontId: input.frontId ?? null,
      module: input.module,
      provider: input.provider,
      model: input.model,
      inputTokens: input.inputTokens || 0,
      outputTokens: input.outputTokens || 0,
      costUsd: cost,
      requestId: input.requestId ?? null,
      correlationId: input.correlationId ?? null,
      latencyMs: input.latencyMs ?? null,
      status: input.status ?? "ok",
      errorMessage: input.errorMessage ?? null,
    };
    await db.insert(aiCostEvents).values(row);
    // Task #2866 — fan ut til unified tenant_cost_events. Best-effort.
    try {
      const { recordTenantCost } = await import("./tenant-cost-emitter");
      await recordTenantCost({
        tenantId: input.tenantId ?? null,
        organizationId: input.organizationId ?? null,
        frontId: input.frontId ?? null,
        category: "ai",
        subCategory: input.module,
        quantity: (input.inputTokens || 0) + (input.outputTokens || 0),
        unit: "tokens",
        costUsd: cost,
        refType: "ai_cost_events",
        refId: input.requestId ?? null,
        metadata: { provider: input.provider, model: input.model },
      });
    } catch (fanErr) {
      logger.warn(TAG, "fan-out to tenant_cost_events failed", {
        error: fanErr instanceof Error ? fanErr.message : String(fanErr),
      });
    }
  } catch (err) {
    logger.warn(TAG, "recordAiCost failed", {
      module: input.module,
      model: input.model,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}
