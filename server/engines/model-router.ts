import { DEFAULT_MODEL_STR, callAI } from '../anthropic/client';

export type EngineType = "product" | "brandbook" | "strategy" | "copy" | "visual" | "analysis" | "compliance" | "angle" | "critic";
export type ModelTier = "reasoning" | "fast" | "multimodal" | "default";

interface ModelConfig {
  model: string;
  tier: ModelTier;
  maxTokens: number;
  temperature: number;
}

const MODEL_CONFIGS: Record<ModelTier, ModelConfig> = {
  reasoning: {
    model: "claude-sonnet-4-20250514",
    tier: "reasoning",
    maxTokens: 4096,
    temperature: 0.3,
  },
  fast: {
    model: "claude-sonnet-4-20250514",
    tier: "fast",
    maxTokens: 2048,
    temperature: 0.5,
  },
  multimodal: {
    model: "claude-sonnet-4-20250514",
    tier: "multimodal",
    maxTokens: 4096,
    temperature: 0.3,
  },
  default: {
    model: DEFAULT_MODEL_STR,
    tier: "default",
    maxTokens: 4096,
    temperature: 0.3,
  },
};

const ENGINE_TIER_MAP: Record<EngineType, ModelTier> = {
  product: "fast",
  brandbook: "fast",
  strategy: "reasoning",
  copy: "fast",
  visual: "multimodal",
  analysis: "reasoning",
  compliance: "fast",
  angle: "reasoning",
  critic: "reasoning",
};

export function getModelForEngine(engine: EngineType): ModelConfig {
  const tier = ENGINE_TIER_MAP[engine];
  return MODEL_CONFIGS[tier];
}

export function getModelConfig(tier: ModelTier): ModelConfig {
  return MODEL_CONFIGS[tier];
}

export function getAllModelConfigs(): Record<ModelTier, ModelConfig> {
  return { ...MODEL_CONFIGS };
}

export function getEngineTierMap(): Record<EngineType, ModelTier> {
  return { ...ENGINE_TIER_MAP };
}

export interface ModelRequest {
  tier: ModelTier;
  systemPrompt?: string;
  userPrompt: string;
  maxTokens?: number;
}

export interface ModelResponse {
  text: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
}

export async function routeModelCall(req: ModelRequest): Promise<ModelResponse> {
  const config = MODEL_CONFIGS[req.tier] || MODEL_CONFIGS.default;

  const aiResult = await callAI({
    model: config.model,
    maxTokens: req.maxTokens || config.maxTokens,
    system: req.systemPrompt,
    messages: [{ role: 'user' as const, content: req.userPrompt }],
  });

  return {
    text: aiResult.text,
    model: aiResult.provider === 'openai' ? 'gpt-4o' : config.model,
    inputTokens: aiResult.inputTokens,
    outputTokens: aiResult.outputTokens,
  };
}

export function parseJsonArray(text: string): unknown[] {
  const match = text.match(/\[[\s\S]*\]/);
  if (!match) throw new Error('Could not parse JSON array from AI response');
  return JSON.parse(match[0]);
}

export function parseJsonObject(text: string): Record<string, unknown> {
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) throw new Error('Could not parse JSON object from AI response');
  return JSON.parse(match[0]);
}
