// Shim — minimal AI-orchestrator som bundle-kode bruker.
// Kaller OpenAI direkte (gpt-4o-mini for fast-cheap purposes som lexi-orb-infer).
import OpenAI from "openai";

let client: OpenAI | null = null;
function getClient(): OpenAI {
  if (!client) {
    client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  }
  return client;
}

export interface OrchestratorMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface OrchestratorRunInput {
  purpose?: string;
  module?: string;
  scope?: { tenantId?: string; userId?: string };
  messages: OrchestratorMessage[];
  options?: {
    temperature?: number;
    responseFormat?: "json" | "text";
    maxTokens?: number;
    model?: string;
  };
  tenantId?: string;
  userId?: string;
}

export interface OrchestratorRunResult {
  content: string;
  provider: string;
  model: string;
}

export async function orchestratorRun(input: OrchestratorRunInput): Promise<OrchestratorRunResult> {
  const model = input.options?.model || "gpt-4o-mini";
  const temperature = input.options?.temperature ?? 0.4;
  const maxTokens = input.options?.maxTokens ?? 800;
  const responseFormat = input.options?.responseFormat === "json"
    ? { type: "json_object" as const }
    : undefined;

  const completion = await getClient().chat.completions.create({
    model,
    temperature,
    max_tokens: maxTokens,
    response_format: responseFormat,
    messages: input.messages.map(m => ({ role: m.role, content: m.content })),
  });

  return {
    content: completion.choices[0]?.message?.content ?? "",
    provider: "openai",
    model,
  };
}
