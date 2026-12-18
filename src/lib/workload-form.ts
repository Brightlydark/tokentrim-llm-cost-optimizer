import { workloadLineSchema } from "@/lib/cost/engine";
import type { WorkloadLineInput } from "@/lib/cost/types";
import { MODELS } from "@/lib/pricing/models";
import { QUALITY_TIERS, TASK_TYPES } from "@/lib/pricing/tiers";
import type { QualityTier, TaskType } from "@/lib/pricing/tiers";
import type { Provider } from "@/lib/types/workload";

/**
 * Pure helpers for the multi-line workload form: defaults, conversion to
 * engine lines with per-field errors, and localStorage serialisation.
 * Kept free of React/DOM so they can be unit-tested directly. Numeric
 * fields stay as strings in form state so a half-typed value is never
 * silently coerced; conversion happens once, at analyse time.
 */

export const STORAGE_KEY = "tokentrim-workload-v1";
export const MAX_LINES = 20;

/** Providers with catalogued models (the legacy "other" has none). */
export const FORM_PROVIDERS: Provider[] = [
  "openai",
  "anthropic",
  "google",
  "mistral",
  "deepseek",
  "together",
];

export const TASK_LABELS: Record<TaskType, string> = {
  chat: "Chat",
  "classification-extraction": "Classification / extraction",
  summarisation: "Summarisation",
  "code-generation": "Code generation",
  "rag-qa": "RAG / Q&A over documents",
  agentic: "Agentic / multi-step",
};

export const QUALITY_LABELS: Record<QualityTier, string> = {
  frontier: "Must stay frontier",
  "good-enough": "Good enough is fine",
  "cheapest-that-works": "Cheapest that works",
};

export interface FormLine {
  id: string;
  label: string;
  provider: Provider;
  modelId: string;
  requestsPerMonth: string;
  avgInputTokens: string;
  avgOutputTokens: string;
  taskType: TaskType;
  qualityRequirement: QualityTier;
  /** Percentages as typed, 0-100; converted to 0..1 shares for the engine. */
  repeatedPrefixPct: string;
  batchEligiblePct: string;
}

export function modelsForProvider(provider: Provider) {
  return MODELS.filter((m) => m.provider === provider);
}

export function defaultLine(id: string): FormLine {
  return {
    id,
    label: "",
    provider: "openai",
    modelId: modelsForProvider("openai")[0].id,
    requestsPerMonth: "100000",
    avgInputTokens: "2000",
    avgOutputTokens: "500",
    taskType: "chat",
    qualityRequirement: "good-enough",
    repeatedPrefixPct: "0",
    batchEligiblePct: "0",
  };
}

/** One realistic, clearly editable example so the first view shows value. */
export function exampleLines(): FormLine[] {
  return [
    {
      id: "line-1",
      label: "Support chat (example — edit me)",
      provider: "anthropic",
      modelId: "anthropic-claude-fable-5-2",
      requestsPerMonth: "200000",
      avgInputTokens: "3000",
      avgOutputTokens: "600",
      taskType: "rag-qa",
      qualityRequirement: "good-enough",
      repeatedPrefixPct: "60",
      batchEligiblePct: "0",
    },
    {
      id: "line-2",
      label: "Nightly summarisation (example)",
      provider: "openai",
      modelId: "openai-gpt-6-3-astra",
      requestsPerMonth: "50000",
      avgInputTokens: "8000",
      avgOutputTokens: "1000",
      taskType: "summarisation",
      qualityRequirement: "good-enough",
      repeatedPrefixPct: "20",
      batchEligiblePct: "80",
    },
  ];
}

export type LineErrors = Partial<Record<keyof FormLine, string>>;

// Blank stays NaN so validation reports it instead of silently becoming 0.
const num = (v: string) => (v.trim() === "" ? NaN : Number(v));

/** Convert one form line to an engine line, or collect field errors. */
export function toEngineLine(
  line: FormLine,
): { ok: true; line: WorkloadLineInput } | { ok: false; errors: LineErrors } {
  const errors: LineErrors = {};
  const requests = num(line.requestsPerMonth);
  const input = num(line.avgInputTokens);
  const output = num(line.avgOutputTokens);
  const prefixPct = num(line.repeatedPrefixPct);
  const batchPct = num(line.batchEligiblePct);

  if (!Number.isFinite(requests) || requests < 1)
    errors.requestsPerMonth = "Enter requests per month (at least 1).";
  if (!Number.isFinite(input) || input < 1)
    errors.avgInputTokens = "Enter average input tokens (at least 1).";
  if (!Number.isFinite(output) || output < 0)
    errors.avgOutputTokens = "Enter average output tokens (0 or more).";
  if (!Number.isFinite(prefixPct) || prefixPct < 0 || prefixPct > 100)
    errors.repeatedPrefixPct = "Enter a percentage between 0 and 100.";
  if (!Number.isFinite(batchPct) || batchPct < 0 || batchPct > 100)
    errors.batchEligiblePct = "Enter a percentage between 0 and 100.";
  if (!modelsForProvider(line.provider).some((m) => m.id === line.modelId))
    errors.modelId = "Choose a model from this provider.";

  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const candidate: WorkloadLineInput = {
    id: line.id,
    label: line.label.trim() || undefined,
    currentModelId: line.modelId,
    requestsPerMonth: requests,
    avgInputTokens: input,
    avgOutputTokens: output,
    taskType: line.taskType,
    qualityRequirement: line.qualityRequirement,
    repeatedPrefixShare: prefixPct / 100,
    batchEligibleShare: batchPct / 100,
  };
  // Final gate: the engine's own schema, so form and engine cannot drift.
  const parsed = workloadLineSchema.safeParse(candidate);
  if (!parsed.success) {
    return { ok: false, errors: { modelId: "This line is not valid. Check the values." } };
  }
  return { ok: true, line: parsed.data as WorkloadLineInput };
}

export function validateLines(lines: FormLine[]): {
  engineLines: WorkloadLineInput[];
  errorsByLineId: Record<string, LineErrors>;
} {
  const engineLines: WorkloadLineInput[] = [];
  const errorsByLineId: Record<string, LineErrors> = {};
  for (const line of lines) {
    const result = toEngineLine(line);
    if (result.ok) engineLines.push(result.line);
    else errorsByLineId[line.id] = result.errors;
  }
  return { engineLines, errorsByLineId };
}

export function serializeLines(lines: FormLine[]): string {
  return JSON.stringify({ version: 1, lines });
}

const isProvider = (v: unknown): v is Provider =>
  typeof v === "string" && (FORM_PROVIDERS as string[]).includes(v);
const isTask = (v: unknown): v is TaskType =>
  typeof v === "string" && (TASK_TYPES as readonly string[]).includes(v);
const isQuality = (v: unknown): v is QualityTier =>
  typeof v === "string" && (QUALITY_TIERS as readonly string[]).includes(v);
const str = (v: unknown, fallback: string) => (typeof v === "string" ? v : fallback);

/** Parse persisted state defensively: anything unrecognised falls back. */
export function deserializeLines(raw: string | null): FormLine[] | null {
  if (!raw) return null;
  try {
    const data = JSON.parse(raw) as { version?: unknown; lines?: unknown };
    if (data.version !== 1 || !Array.isArray(data.lines) || data.lines.length === 0)
      return null;
    const lines = data.lines.slice(0, MAX_LINES).map((entry, i) => {
      const e = (entry ?? {}) as Record<string, unknown>;
      const base = defaultLine(`line-${i + 1}`);
      const provider = isProvider(e.provider) ? e.provider : base.provider;
      const models = modelsForProvider(provider);
      const modelId =
        typeof e.modelId === "string" && models.some((m) => m.id === e.modelId)
          ? e.modelId
          : models[0].id;
      return {
        id: str(e.id, base.id) || base.id,
        label: str(e.label, ""),
        provider,
        modelId,
        requestsPerMonth: str(e.requestsPerMonth, base.requestsPerMonth),
        avgInputTokens: str(e.avgInputTokens, base.avgInputTokens),
        avgOutputTokens: str(e.avgOutputTokens, base.avgOutputTokens),
        taskType: isTask(e.taskType) ? e.taskType : base.taskType,
        qualityRequirement: isQuality(e.qualityRequirement)
          ? e.qualityRequirement
          : base.qualityRequirement,
        repeatedPrefixPct: str(e.repeatedPrefixPct, "0"),
        batchEligiblePct: str(e.batchEligiblePct, "0"),
      } satisfies FormLine;
    });
    // Duplicate ids would break React keys and error mapping; renumber.
    const seen = new Set<string>();
    for (const [i, line] of lines.entries()) {
      if (seen.has(line.id)) line.id = `line-${i + 1}-restored`;
      seen.add(line.id);
    }
    return lines;
  } catch {
    return null;
  }
}
