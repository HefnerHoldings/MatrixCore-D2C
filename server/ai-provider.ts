import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { logger } from "./logger";
import { createAdminNotification } from "./notifications";

export type AIProvider = "anthropic" | "openai";

interface AIProviderState {
  activeProvider: AIProvider;
  anthropicAvailable: boolean;
  lastError: string | null;
  lastErrorAt: number | null;
  creditExhaustedNotified: boolean;
  failCount: number;
}

const state: AIProviderState = {
  activeProvider: "anthropic",
  anthropicAvailable: true,
  lastError: null,
  lastErrorAt: null,
  creditExhaustedNotified: false,
  failCount: 0,
};

const FAIL_THRESHOLD = 3;
const RECOVERY_CHECK_MS = 5 * 60 * 1000;

export const anthropicClient = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY || "missing",
});

const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY || "missing",
});

export const ANTHROPIC_MODEL = "claude-sonnet-4-20250514";
export const OPENAI_FALLBACK_MODEL = "gpt-4o";

export function getAIProviderStatus(): {
  activeProvider: AIProvider;
  anthropicAvailable: boolean;
  lastError: string | null;
  lastErrorAt: number | null;
} {
  return {
    activeProvider: state.activeProvider,
    anthropicAvailable: state.anthropicAvailable,
    lastError: state.lastError,
    lastErrorAt: state.lastErrorAt,
  };
}

function isCreditError(error: unknown): boolean {
  const msg = String(error instanceof Error ? error.message : error).toLowerCase();
  return (
    msg.includes("credit balance is too low") ||
    msg.includes("insufficient_quota") ||
    msg.includes("billing") ||
    msg.includes("payment required") ||
    (msg.includes("status code 402") || msg.includes("402"))
  );
}

function isRateLimitError(error: unknown): boolean {
  const msg = String(error instanceof Error ? error.message : error).toLowerCase();
  return (
    msg.includes("rate_limit") ||
    msg.includes("rate limit") ||
    msg.includes("too many requests") ||
    msg.includes("429")
  );
}

function isOverloadedError(error: unknown): boolean {
  const msg = String(error instanceof Error ? error.message : error).toLowerCase();
  return (
    msg.includes("overloaded") ||
    msg.includes("529") ||
    msg.includes("503") ||
    msg.includes("service unavailable") ||
    msg.includes("server error") ||
    msg.includes("500")
  );
}

function getNorwegianErrorMessage(error: unknown): string {
  if (isCreditError(error)) {
    return "AI-tjenesten (Anthropic) har brukt opp kreditter. Systemet bruker OpenAI som reserve.";
  }
  if (isRateLimitError(error)) {
    return "AI-tjenesten er midlertidig begrenset (rate limit). Prøver igjen om litt.";
  }
  if (isOverloadedError(error)) {
    return "AI-tjenesten er midlertidig utilgjengelig. Systemet prøver en alternativ tjeneste.";
  }
  return "AI-tjenesten feilet. Systemet prøver en alternativ tjeneste.";
}

async function handleAnthropicError(error: unknown): Promise<void> {
  state.failCount++;
  state.lastError = getNorwegianErrorMessage(error);
  state.lastErrorAt = Date.now();

  if (isCreditError(error)) {
    state.anthropicAvailable = false;
    state.activeProvider = "openai";
    logger.error("AIProvider", "Anthropic credits exhausted, switching to OpenAI fallback");

    if (!state.creditExhaustedNotified) {
      state.creditExhaustedNotified = true;
      await createAdminNotification(
        "ai_credit_exhausted",
        "AI-kreditter oppbrukt",
        "Anthropic-kontoen har brukt opp kreditter. Systemet bruker nå OpenAI GPT-4o som fallback. Fyll på Anthropic-kreditter for å gjenopprette normal drift.",
        "/admin?tab=system&sub=drift"
      );
    }
  } else if (state.failCount >= FAIL_THRESHOLD) {
    state.anthropicAvailable = false;
    state.activeProvider = "openai";
    logger.error("AIProvider", `Anthropic failed ${state.failCount} times, switching to OpenAI fallback`);

    await createAdminNotification(
      "ai_service_error",
      "AI-tjeneste utilgjengelig",
      `Anthropic har feilet ${state.failCount} ganger på rad. Systemet bruker nå OpenAI GPT-4o som fallback.`,
      "/admin?tab=system&sub=drift"
    );

    setTimeout(() => {
      logger.info("AIProvider", "Attempting to recover Anthropic connection");
      state.anthropicAvailable = true;
      state.activeProvider = "anthropic";
      state.failCount = 0;
    }, RECOVERY_CHECK_MS);
  }
}

function resetOnSuccess(): void {
  if (state.activeProvider === "openai") {
    state.activeProvider = "anthropic";
    state.anthropicAvailable = true;
    logger.info("AIProvider", "Anthropic call succeeded — switching back from OpenAI fallback");
  }
  state.failCount = 0;
}

function isCreditExhausted(): boolean {
  return state.creditExhaustedNotified;
}

export interface CallAIOptions {
  model?: string;
  maxTokens: number;
  messages: Array<{ role: "user" | "assistant"; content: string }>;
  system?: string;
  temperature?: number;
  forceProvider?: AIProvider;
  // Task #486 — front-id for tenant-billing-måling. Best-effort: hvis null,
  // telles ikke på noen kvote (system-bruk uten kjent front).
  frontId?: string | null;
  // Task #2489 — Cost-attribution-tagger. Best-effort: brukes til å skrive
  // én rad i `ai_cost_events` per kall så admin-dashbordet kan vise kost
  // per tenant + modul + modell.
  tenantId?: string | null;
  organizationId?: string | null;
  module?: string;
  requestId?: string | null;
  correlationId?: string | null;
}

export interface CallAIResult {
  text: string;
  provider: AIProvider;
  inputTokens: number;
  outputTokens: number;
  model: string;
  latencyMs: number;
}

async function callAnthropic(options: CallAIOptions): Promise<CallAIResult> {
  const model = options.model || ANTHROPIC_MODEL;
  const params: Anthropic.MessageCreateParamsNonStreaming = {
    model,
    max_tokens: options.maxTokens,
    messages: options.messages,
  };
  if (options.system) {
    params.system = options.system;
  }

  const t0 = Date.now();
  const msg = await anthropicClient.messages.create(params);
  const text = msg.content[0].type === "text" ? msg.content[0].text : "";

  return {
    text,
    provider: "anthropic",
    inputTokens: msg.usage?.input_tokens || 0,
    outputTokens: msg.usage?.output_tokens || 0,
    model,
    latencyMs: Date.now() - t0,
  };
}

async function callOpenAI(options: CallAIOptions): Promise<CallAIResult> {
  const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [];

  if (options.system) {
    messages.push({ role: "system", content: options.system });
  }

  for (const m of options.messages) {
    messages.push({ role: m.role, content: m.content });
  }

  const t0 = Date.now();
  const response = await openai.chat.completions.create({
    model: OPENAI_FALLBACK_MODEL,
    max_tokens: options.maxTokens,
    messages,
    temperature: options.temperature ?? undefined,
  });

  const text = response.choices[0]?.message?.content || "";

  return {
    text,
    provider: "openai",
    inputTokens: response.usage?.prompt_tokens || 0,
    outputTokens: response.usage?.completion_tokens || 0,
    model: OPENAI_FALLBACK_MODEL,
    latencyMs: Date.now() - t0,
  };
}

// Task #2489 — best-effort cost-attribution per AI-kall.
async function recordAiCostBestEffort(
  options: CallAIOptions,
  result: CallAIResult,
  status: "ok" | "fallback" = "ok",
): Promise<void> {
  try {
    const { recordAiCost } = await import("./services/observability/cost-tracker");
    await recordAiCost({
      tenantId: options.tenantId ?? null,
      organizationId: options.organizationId ?? null,
      frontId: options.frontId ?? null,
      module: options.module ?? "other",
      provider: result.provider,
      model: result.model,
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
      requestId: options.requestId ?? null,
      correlationId: options.correlationId ?? null,
      latencyMs: result.latencyMs,
      status,
    });
  } catch {
    /* swallow — observability never breaks AI calls */
  }
}

async function meterAiUsage(frontId: string | null | undefined, result: CallAIResult): Promise<void> {
  // Task #486 — best-effort tenant-billing-måling for AI-tokens.
  if (!frontId) return;
  try {
    const total = (result.inputTokens || 0) + (result.outputTokens || 0);
    if (total <= 0) return;
    const { recordUsage } = await import("./services/tenant-billing/meters");
    await recordUsage(frontId, "ai_tokens", total);
  } catch { /* ignore */ }
}

export async function callAI(options: CallAIOptions): Promise<CallAIResult> {
  if (options.forceProvider === "openai") {
    const r = await callOpenAI(options);
    await meterAiUsage(options.frontId, r);
    await recordAiCostBestEffort(options, r);
    return r;
  }
  if (options.forceProvider === "anthropic") {
    const r = await callAnthropic(options);
    await meterAiUsage(options.frontId, r);
    await recordAiCostBestEffort(options, r);
    return r;
  }

  if (state.activeProvider === "anthropic" && state.anthropicAvailable) {
    try {
      const result = await callAnthropic(options);
      resetOnSuccess();
      await meterAiUsage(options.frontId, result);
      await recordAiCostBestEffort(options, result);
      return result;
    } catch (error) {
      logger.warn("AIProvider", "Anthropic call failed, attempting fallback", {
        error: String(error),
      });
      await handleAnthropicError(error);

      if (isRateLimitError(error)) {
        await new Promise((r) => setTimeout(r, 2000));
        try {
          const retryResult = await callAnthropic(options);
          resetOnSuccess();
          await meterAiUsage(options.frontId, retryResult);
          await recordAiCostBestEffort(options, retryResult);
          return retryResult;
        } catch (retryError) {
          logger.warn("AIProvider", "Anthropic retry failed, falling back to OpenAI", {
            error: String(retryError),
          });
        }
      }

      try {
        const fallbackResult = await callOpenAI(options);
        logger.info("AIProvider", "OpenAI fallback succeeded");
        await meterAiUsage(options.frontId, fallbackResult);
        await recordAiCostBestEffort(options, fallbackResult, "fallback");
        return fallbackResult;
      } catch (openaiError) {
        logger.error("AIProvider", "OpenAI fallback also failed", {
          error: String(openaiError),
        });
        throw new Error(
          "AI-tjenesten er utilgjengelig. Både Anthropic og OpenAI feilet. Prøv igjen senere."
        );
      }
    }
  }

  try {
    const result = await callOpenAI(options);
    await meterAiUsage(options.frontId, result);
    await recordAiCostBestEffort(options, result);
    return result;
  } catch (openaiError) {
    logger.error("AIProvider", "OpenAI call failed (primary)", {
      error: String(openaiError),
    });

    if (!isCreditExhausted()) {
      try {
        const result = await callAnthropic(options);
        resetOnSuccess();
        await meterAiUsage(options.frontId, result);
        await recordAiCostBestEffort(options, result, "fallback");
        return result;
      } catch (anthropicError) {
        logger.error("AIProvider", "Anthropic recovery attempt also failed", {
          error: String(anthropicError),
        });
      }
    }

    throw new Error(
      "AI-tjenesten er utilgjengelig. Prøv igjen senere."
    );
  }
}

export async function safeAnthropicCall<T>(
  operation: string,
  fn: () => Promise<T>
): Promise<T> {
  try {
    const result = await fn();
    resetOnSuccess();
    return result;
  } catch (error) {
    await handleAnthropicError(error);
    const norwegianMsg = getNorwegianErrorMessage(error);
    logger.error("AIProvider", `${operation} failed: ${norwegianMsg}`, {
      error: String(error),
    });
    throw new Error(norwegianMsg);
  }
}
