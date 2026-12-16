/**
 * Quality tiers per model per task type. A model meets a quality requirement
 * when its tier for that task is at or above the requirement (the requirement
 * is a floor). Placements follow each provider's own positioning of its
 * flagship/mid/smallest ladder, with classification/extraction treated as more
 * permissive because it is a constrained, verifiable task. Sources and
 * judgement calls are documented in MODEL_TIERS.md; no benchmark score is
 * cited that does not appear at its source.
 */
export const TASK_TYPES = [
  "chat",
  "classification-extraction",
  "summarisation",
  "code-generation",
  "rag-qa",
  "agentic",
] as const;
export type TaskType = (typeof TASK_TYPES)[number];

export const QUALITY_TIERS = ["cheapest-that-works", "good-enough", "frontier"] as const;
export type QualityTier = (typeof QUALITY_TIERS)[number];

export const TIER_RANK: Record<QualityTier, number> = {
  "cheapest-that-works": 0,
  "good-enough": 1,
  frontier: 2,
};

export const MODEL_TIERS: Record<string, Record<TaskType, QualityTier>> = {
  "openai-gpt-6-3-astra": { "chat": "frontier", "classification-extraction": "frontier", "summarisation": "frontier", "code-generation": "frontier", "rag-qa": "frontier", "agentic": "frontier" },
  "openai-gpt-6-2-sol": { "chat": "good-enough", "classification-extraction": "frontier", "summarisation": "frontier", "code-generation": "good-enough", "rag-qa": "good-enough", "agentic": "good-enough" },
  "openai-gpt-6-luna": { "chat": "cheapest-that-works", "classification-extraction": "good-enough", "summarisation": "cheapest-that-works", "code-generation": "cheapest-that-works", "rag-qa": "cheapest-that-works", "agentic": "cheapest-that-works" },
  "anthropic-claude-fable-5-2": { "chat": "frontier", "classification-extraction": "frontier", "summarisation": "frontier", "code-generation": "frontier", "rag-qa": "frontier", "agentic": "frontier" },
  "anthropic-claude-sonnet-5-5": { "chat": "good-enough", "classification-extraction": "frontier", "summarisation": "frontier", "code-generation": "good-enough", "rag-qa": "good-enough", "agentic": "good-enough" },
  "anthropic-claude-haiku-5-5": { "chat": "cheapest-that-works", "classification-extraction": "good-enough", "summarisation": "cheapest-that-works", "code-generation": "cheapest-that-works", "rag-qa": "cheapest-that-works", "agentic": "cheapest-that-works" },
  "google-gemini-4-carbon": { "chat": "frontier", "classification-extraction": "frontier", "summarisation": "frontier", "code-generation": "frontier", "rag-qa": "frontier", "agentic": "frontier" },
  "google-gemini-4-neon": { "chat": "good-enough", "classification-extraction": "frontier", "summarisation": "frontier", "code-generation": "good-enough", "rag-qa": "good-enough", "agentic": "good-enough" },
  "google-gemini-4-hydrogen": { "chat": "cheapest-that-works", "classification-extraction": "good-enough", "summarisation": "cheapest-that-works", "code-generation": "cheapest-that-works", "rag-qa": "cheapest-that-works", "agentic": "cheapest-that-works" },
  "mistral-large-4-0": { "chat": "frontier", "classification-extraction": "frontier", "summarisation": "frontier", "code-generation": "frontier", "rag-qa": "frontier", "agentic": "frontier" },
  "mistral-small-4": { "chat": "good-enough", "classification-extraction": "frontier", "summarisation": "frontier", "code-generation": "good-enough", "rag-qa": "good-enough", "agentic": "good-enough" },
  "mistral-ministral-3b": { "chat": "cheapest-that-works", "classification-extraction": "good-enough", "summarisation": "cheapest-that-works", "code-generation": "cheapest-that-works", "rag-qa": "cheapest-that-works", "agentic": "cheapest-that-works" },
  "deepseek-v4-pro": { "chat": "frontier", "classification-extraction": "frontier", "summarisation": "frontier", "code-generation": "frontier", "rag-qa": "frontier", "agentic": "frontier" },
  "deepseek-flash": { "chat": "cheapest-that-works", "classification-extraction": "good-enough", "summarisation": "cheapest-that-works", "code-generation": "cheapest-that-works", "rag-qa": "cheapest-that-works", "agentic": "cheapest-that-works" },
  "together-muse-spark-open": { "chat": "frontier", "classification-extraction": "frontier", "summarisation": "frontier", "code-generation": "frontier", "rag-qa": "frontier", "agentic": "frontier" },
  "together-muse-glimmer-30b": { "chat": "good-enough", "classification-extraction": "frontier", "summarisation": "frontier", "code-generation": "good-enough", "rag-qa": "good-enough", "agentic": "good-enough" },
  "together-qwen3-5-9b": { "chat": "cheapest-that-works", "classification-extraction": "good-enough", "summarisation": "cheapest-that-works", "code-generation": "cheapest-that-works", "rag-qa": "cheapest-that-works", "agentic": "cheapest-that-works" },
};

export function meetsRequirement(modelId: string, task: TaskType, requirement: QualityTier): boolean {
  const tier = MODEL_TIERS[modelId]?.[task];
  return tier !== undefined && TIER_RANK[tier] >= TIER_RANK[requirement];
}
