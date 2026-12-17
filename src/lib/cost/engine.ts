import { z } from "zod";
import { MODELS } from "@/lib/pricing/models";
import { MODEL_TIERS, QUALITY_TIERS, TASK_TYPES, TIER_RANK } from "@/lib/pricing/tiers";
import type { QualityTier, TaskType } from "@/lib/pricing/tiers";
import type { ModelPrice } from "@/lib/pricing/types";
import type {
  CostReport,
  EngineCatalogue,
  LeverContributions,
  LineResult,
  ModelOption,
  WorkloadLineInput,
} from "./types";

/**
 * Deterministic cost engine. Pure functions only: no LLM, no I/O, no Date,
 * no randomness, no locale. Same input -> same output.
 *
 * Lever pipeline, applied in this exact order with each saving measured
 * against the cost after the previous levers (sequential marginal
 * attribution). That ordering is what prevents double-counting: caching is
 * valued at the post-downgrade, post-routing models' cache prices, never at
 * the original model's, and batch never discounts tokens already discounted
 * by caching.
 *   current -> downgrade -> routing -> caching -> batch
 * Committed capacity (flat 20% off optimised spend) is reported separately
 * and is never part of the optimised total or the lever sum.
 */

/** Assumed share of requests that are "easy" enough to route one tier down.
 *  Explicit and challengeable: constrained, verifiable tasks (classification)
 *  route most; open-ended multi-step work (agentic) routes least. */
export const ROUTING_EASY_SHARE: Record<TaskType, number> = {
  "classification-extraction": 0.7,
  summarisation: 0.6,
  "rag-qa": 0.5,
  chat: 0.4,
  "code-generation": 0.3,
  agentic: 0.2,
};

/** One unique repeated prefix, refreshed daily: 30 cache writes per month. */
export const CACHE_WRITES_PER_MONTH = 30;

/** Meterline committed capacity: flat 20% off optimised list spend. */
export const COMMITTED_CAPACITY_DISCOUNT = 0.2;

export const DEFAULT_CATALOGUE: EngineCatalogue = { models: MODELS, tiers: MODEL_TIERS };

export class CostEngineInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CostEngineInputError";
  }
}

const share = (label: string) =>
  z
    .number({ error: `${label} must be a number` })
    .finite(`${label} must be finite`)
    .min(0, `${label} cannot be below 0`)
    .max(1, `${label} cannot be above 1`);

const nonNegative = (label: string) =>
  z
    .number({ error: `${label} must be a number` })
    .finite(`${label} must be finite`)
    .min(0, `${label} cannot be negative`);

/** Zod schema for one engine line, bound to a catalogue's known model ids. */
export function makeWorkloadLineSchema(models: readonly ModelPrice[]) {
  const knownIds = new Set(models.map((m) => m.id));
  return z.object({
    id: z.string().trim().min(1, "Line id is required"),
    label: z.string().trim().max(200).optional(),
    currentModelId: z
      .string()
      .refine((id) => knownIds.has(id), { message: "Unknown model id" }),
    requestsPerMonth: nonNegative("Requests per month"),
    avgInputTokens: nonNegative("Average input tokens"),
    avgOutputTokens: nonNegative("Average output tokens"),
    taskType: z.enum(TASK_TYPES),
    qualityRequirement: z.enum(QUALITY_TIERS),
    repeatedPrefixShare: share("Repeated-prefix share"),
    batchEligibleShare: share("Batch-eligible share"),
  });
}

/** Schema bound to the real catalogue, for form/API reuse. */
export const workloadLineSchema = makeWorkloadLineSchema(MODELS);

/** Round half-up to cents (presentation only; internals stay full precision). */
export function roundHalfUpCents(value: number): number {
  const sign = value < 0 ? -1 : 1;
  return (sign * Math.round(Math.abs(value) * 100 + 1e-9)) / 100;
}

/** "$1,234.56" — manual grouping so formatting never depends on locale. */
export function formatUsd(value: number): string {
  const rounded = roundHalfUpCents(value);
  const sign = rounded < 0 ? "-" : "";
  const [whole, cents] = Math.abs(rounded).toFixed(2).split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${sign}$${grouped}.${cents}`;
}

interface Segment {
  model: ModelPrice;
  /** Share of the line's requests served by this model (segments sum to 1). */
  share: number;
}

const perMillion = (tokens: number, usdPerMillion: number) => (tokens / 1_000_000) * usdPerMillion;

function lineCostUsd(model: ModelPrice, inputTokens: number, outputTokens: number): number {
  return (
    perMillion(inputTokens, model.inputUsdPerMillionTokens) +
    perMillion(outputTokens, model.outputUsdPerMillionTokens)
  );
}

function tierOf(catalogue: EngineCatalogue, modelId: string, task: TaskType): QualityTier | undefined {
  return catalogue.tiers[modelId]?.[task];
}

function cheapestByMix(
  candidates: ModelPrice[],
  inputTokens: number,
  outputTokens: number,
): ModelPrice | undefined {
  return [...candidates].sort((a, b) => {
    const diff = lineCostUsd(a, inputTokens, outputTokens) - lineCostUsd(b, inputTokens, outputTokens);
    return diff !== 0 ? diff : a.id.localeCompare(b.id);
  })[0];
}

/** Rounded lever figures that sum exactly to the rounded total saving. */
function displayLevers(levers: LeverContributions, totalSaving: number): LeverContributions {
  const rounded: LeverContributions = {
    downgrade: roundHalfUpCents(levers.downgrade),
    routing: roundHalfUpCents(levers.routing),
    caching: roundHalfUpCents(levers.caching),
    batch: roundHalfUpCents(levers.batch),
  };
  const residue =
    roundHalfUpCents(totalSaving) -
    (rounded.downgrade + rounded.routing + rounded.caching + rounded.batch);
  if (residue !== 0) {
    const largest = (Object.keys(levers) as (keyof LeverContributions)[]).reduce((a, b) =>
      levers[a] >= levers[b] ? a : b,
    );
    rounded[largest] = roundHalfUpCents(rounded[largest] + residue);
  }
  return rounded;
}

function analyseLine(line: WorkloadLineInput, catalogue: EngineCatalogue): LineResult {
  const notes: string[] = [];
  const inputTokens = line.requestsPerMonth * line.avgInputTokens;
  const outputTokens = line.requestsPerMonth * line.avgOutputTokens;
  const current = catalogue.models.find((m) => m.id === line.currentModelId);
  if (!current) throw new CostEngineInputError(`Unknown model id: ${line.currentModelId}`);
  const currentTier = tierOf(catalogue, current.id, line.taskType);
  if (!currentTier) {
    throw new CostEngineInputError(`No quality tier recorded for model ${current.id} (${line.taskType})`);
  }

  const currentMonthlyUsd = lineCostUsd(current, inputTokens, outputTokens);
  let cost = currentMonthlyUsd;
  const levers: LeverContributions = { downgrade: 0, routing: 0, caching: 0, batch: 0 };

  // 1) Downgrade: cheapest qualifying model by this line's token mix.
  const qualifying = catalogue.models.filter((m) => {
    const tier = tierOf(catalogue, m.id, line.taskType);
    return tier !== undefined && TIER_RANK[tier] >= TIER_RANK[line.qualityRequirement];
  });
  const cheapestQualifying = cheapestByMix(qualifying, inputTokens, outputTokens);
  let base = current;
  if (
    cheapestQualifying &&
    cheapestQualifying.id !== current.id &&
    lineCostUsd(cheapestQualifying, inputTokens, outputTokens) < currentMonthlyUsd
  ) {
    base = cheapestQualifying;
    const next = lineCostUsd(base, inputTokens, outputTokens);
    levers.downgrade = cost - next;
    cost = next;
  } else {
    notes.push(
      `${current.displayName} is already the cheapest model meeting the ${line.qualityRequirement} requirement for this token mix, so there is no downgrade saving.`,
    );
  }
  const baseTier = tierOf(catalogue, base.id, line.taskType) ?? currentTier;

  // 2) Routing: easy share to the cheapest model one tier below the
  //    requirement (floor cheapest-that-works), only when the post-downgrade
  //    model sits above the cheapest tier for this task.
  let segments: Segment[] = [{ model: base, share: 1 }];
  if (TIER_RANK[baseTier] <= TIER_RANK["cheapest-that-works"]) {
    notes.push(
      `Routing does not apply: ${base.displayName} is already at the cheapest quality tier for ${line.taskType}.`,
    );
  } else {
    const targetRank = Math.max(0, TIER_RANK[line.qualityRequirement] - 1);
    const targetTier = QUALITY_TIERS[targetRank];
    const target = cheapestByMix(
      catalogue.models.filter((m) => tierOf(catalogue, m.id, line.taskType) === targetTier),
      inputTokens,
      outputTokens,
    );
    const easyShare = ROUTING_EASY_SHARE[line.taskType];
    if (!target) {
      notes.push(`Routing does not apply: no ${targetTier} model is catalogued for ${line.taskType}.`);
    } else if (lineCostUsd(target, inputTokens, outputTokens) >= lineCostUsd(base, inputTokens, outputTokens)) {
      notes.push(
        `Routing would not save money here: ${target.displayName} (${targetTier}) is not cheaper than ${base.displayName} for this token mix.`,
      );
    } else {
      segments = [
        { model: base, share: 1 - easyShare },
        { model: target, share: easyShare },
      ];
      const next = segments.reduce(
        (sum, s) => sum + s.share * lineCostUsd(s.model, inputTokens, outputTokens),
        0,
      );
      levers.routing = cost - next;
      cost = next;
      notes.push(
        `Routing assumes ${Math.round(easyShare * 100)}% of ${line.taskType} requests are easy enough for ${target.displayName} (${targetTier}); the rest stay on ${base.displayName}.`,
      );
    }
  }

  // 3) Caching: repeated-prefix input at each final model's cache-read
  //    price, weighted by the routing split, minus daily cache-write cost.
  //    Null cache-read = lever unavailable for that portion, never assumed.
  const prefixShare = line.repeatedPrefixShare;
  let cachingApplied = false;
  if (prefixShare > 0) {
    let next = 0;
    for (const s of segments) {
      const segInput = inputTokens * s.share;
      const segOutput = outputTokens * s.share;
      const cachedTokens = segInput * prefixShare;
      const nonCachedTokens = segInput - cachedTokens;
      next += perMillion(segOutput, s.model.outputUsdPerMillionTokens);
      if (s.model.cacheReadUsdPerMillionTokens === null) {
        next += perMillion(segInput, s.model.inputUsdPerMillionTokens);
        notes.push(
          `Prompt caching is unavailable on ${s.model.displayName} (no cache pricing published), so that portion gets no caching saving.`,
        );
      } else {
        next +=
          perMillion(nonCachedTokens, s.model.inputUsdPerMillionTokens) +
          perMillion(cachedTokens, s.model.cacheReadUsdPerMillionTokens);
        if (s.model.cacheWriteUsdPerMillionTokens === null) {
          notes.push(
            `${s.model.displayName} publishes a cache-read price but no cache-write price, so no write cost is charged for that portion.`,
          );
        } else {
          const prefixTokensPerRequest = line.avgInputTokens * prefixShare;
          next +=
            s.share *
            perMillion(
              CACHE_WRITES_PER_MONTH * prefixTokensPerRequest,
              s.model.cacheWriteUsdPerMillionTokens,
            );
        }
      }
    }
    if (next < cost) {
      levers.caching = cost - next;
      cost = next;
      cachingApplied = true;
    } else {
      notes.push(
        "Prompt caching would not save money at these cache prices once write costs are included, so it is not applied.",
      );
    }
  }

  // 4) Batch: eligible share at batch pricing, on the non-cached portion
  //    only — batch and cache discounts are not assumed to stack.
  const batchShare = line.batchEligibleShare;
  if (batchShare > 0) {
    let saving = 0;
    for (const s of segments) {
      const segInput = inputTokens * s.share;
      const segOutput = outputTokens * s.share;
      const cachedApplied =
        cachingApplied && s.model.cacheReadUsdPerMillionTokens !== null;
      const nonCachedInputTokens = cachedApplied ? segInput * (1 - prefixShare) : segInput;
      const nonCachedListCost =
        perMillion(nonCachedInputTokens, s.model.inputUsdPerMillionTokens) +
        perMillion(segOutput, s.model.outputUsdPerMillionTokens);
      if (s.model.batch === null) {
        notes.push(
          `Batch pricing is unavailable on ${s.model.displayName}, so that portion gets no batch saving.`,
        );
      } else if ("discountPct" in s.model.batch) {
        saving += batchShare * (s.model.batch.discountPct / 100) * nonCachedListCost;
      } else {
        const batchCost =
          perMillion(nonCachedInputTokens, s.model.batch.inputUsdPerMillionTokens) +
          perMillion(segOutput, s.model.batch.outputUsdPerMillionTokens);
        saving += batchShare * (nonCachedListCost - batchCost);
      }
    }
    if (saving > 0) {
      levers.batch = saving;
      cost -= saving;
    } else if (saving < 0) {
      notes.push("Batch pricing would cost more than list for this mix, so it is not applied.");
    }
  }

  const optimisedMonthlyUsd = Math.max(0, Math.min(cost, currentMonthlyUsd));
  const monthlySavingsUsd = currentMonthlyUsd - optimisedMonthlyUsd;
  if (monthlySavingsUsd === 0) {
    notes.push("This line already looks efficient at list prices; no saving is claimed.");
  }

  const topOptions: ModelOption[] = [...qualifying]
    .sort((a, b) => {
      const diff = lineCostUsd(a, inputTokens, outputTokens) - lineCostUsd(b, inputTokens, outputTokens);
      return diff !== 0 ? diff : a.id.localeCompare(b.id);
    })
    .slice(0, 3)
    .map((m) => {
      const tier = tierOf(catalogue, m.id, line.taskType) as QualityTier;
      const monthlyCostUsd = lineCostUsd(m, inputTokens, outputTokens);
      const tradeOff =
        m.id === base.id && levers.downgrade > 0
          ? `Cheapest model meeting the ${line.qualityRequirement} floor for this mix.`
          : m.id === current.id
            ? `Your current model (${tier} for ${line.taskType}).`
            : TIER_RANK[tier] > TIER_RANK[line.qualityRequirement]
              ? `Higher quality tier (${tier}) than required, at a higher price.`
              : `Meets the ${line.qualityRequirement} floor (${tier}) but costs more than the recommendation for this mix.`;
      return {
        modelId: m.id,
        displayName: m.displayName,
        provider: m.provider,
        tier,
        monthlyCostUsd,
        tradeOff,
      };
    });

  const recommendationReason =
    levers.downgrade > 0
      ? `${base.displayName} meets your ${line.qualityRequirement} requirement for ${line.taskType} and cuts this line from ${formatUsd(currentMonthlyUsd)} to ${formatUsd(lineCostUsd(base, inputTokens, outputTokens))} a month at list prices, before routing, caching and batch.`
      : `${base.displayName} stays: no cheaper model meets your ${line.qualityRequirement} requirement for ${line.taskType} at this token mix, so any saving comes from routing, caching and batch.`;

  return {
    id: line.id,
    label: line.label,
    currentModelId: line.currentModelId,
    currentMonthlyUsd,
    recommendedModelId: base.id,
    recommendationReason,
    topOptions,
    optimisedMonthlyUsd,
    monthlySavingsUsd,
    annualSavingsUsd: monthlySavingsUsd * 12,
    leverContributionsUsd: levers,
    displayLeverContributionsUsd: displayLevers(levers, monthlySavingsUsd),
    committedCapacityAdditionalMonthlyUsd: optimisedMonthlyUsd * COMMITTED_CAPACITY_DISCOUNT,
    notes,
  };
}

/**
 * Analyse workload lines against a catalogue (real catalogue by default;
 * tests inject a fixture). Throws CostEngineInputError on invalid input —
 * never silently coerces.
 */
export function analyseWorkload(
  lines: WorkloadLineInput[],
  catalogue: EngineCatalogue = DEFAULT_CATALOGUE,
): CostReport {
  const schema = makeWorkloadLineSchema(catalogue.models);
  const results = lines.map((line) => {
    const parsed = schema.safeParse(line);
    if (!parsed.success) {
      const detail = parsed.error.issues
        .map((i) => `${String(i.path[0] ?? "line")}: ${i.message}`)
        .join("; ");
      throw new CostEngineInputError(`Invalid workload line ${line?.id ?? "(no id)"}: ${detail}`);
    }
    return analyseLine(parsed.data as WorkloadLineInput, catalogue);
  });

  const sum = (pick: (r: LineResult) => number) => results.reduce((a, r) => a + pick(r), 0);
  const leverTotalsUsd: LeverContributions = {
    downgrade: sum((r) => r.leverContributionsUsd.downgrade),
    routing: sum((r) => r.leverContributionsUsd.routing),
    caching: sum((r) => r.leverContributionsUsd.caching),
    batch: sum((r) => r.leverContributionsUsd.batch),
  };
  const monthlySavingsUsd = sum((r) => r.monthlySavingsUsd);
  const committed = sum((r) => r.committedCapacityAdditionalMonthlyUsd);

  return {
    lines: results,
    currentMonthlyUsd: sum((r) => r.currentMonthlyUsd),
    optimisedMonthlyUsd: sum((r) => r.optimisedMonthlyUsd),
    monthlySavingsUsd,
    annualSavingsUsd: monthlySavingsUsd * 12,
    leverTotalsUsd,
    displayLeverTotalsUsd: displayLevers(leverTotalsUsd, monthlySavingsUsd),
    committedCapacityAdditionalMonthlyUsd: committed,
    committedCapacityAdditionalAnnualUsd: committed * 12,
    meterlineProminent: monthlySavingsUsd > 1000,
    lowSavings: monthlySavingsUsd < 50,
  };
}
