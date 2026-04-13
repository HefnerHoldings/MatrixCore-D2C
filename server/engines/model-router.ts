export type EngineType = "product" | "brandbook" | "strategy" | "copy" | "visual" | "analysis" | "compliance";
export type ModelTier = "reasoning" | "fast" | "multimodal";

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
    model: "gpt-4o-mini",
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
};

const ENGINE_TIER_MAP: Record<EngineType, ModelTier> = {
  product: "fast",
  brandbook: "fast",
  strategy: "reasoning",
  copy: "reasoning",
  visual: "multimodal",
  analysis: "reasoning",
  compliance: "fast",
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
