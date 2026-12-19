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
 * Committed capacity (an illustrative flat 20% scenario off optimised
 * spend, subject to eligibility and negotiated terms — not a guaranteed
 * offer) is reported separately and is never part of the optimised total
 * or the lever sum.
 *
 * Long-context price bands: where a provider publishes one, its rates
 * replace the base rates for the whole request when the line's average
 * input tokens exceed the band threshold (at the threshold, base rates).
 * A line models a single average request, not a distribution of request
 * lengths, so the band decision uses that average: a mixed workload whose
 * requests straddle a threshold can price differently in reality. Split
 * such traffic into separate lines (one per request-length band) for a
 * closer estimate; this assumption is disclosed in the UI and docs.
 *
 * Quality floor: recommendedModelId is always the cheapest model meeting
 * the requirement (null if none does) — never the non-compliant current
 * model. If the current model is below the requirement and no cheaper
 * qualifying model exists, no lever saving is claimed against that
 * non-compliant baseline: optimisedMonthlyUsd stays at the current cost,
 * savings stay 0, and recommendedCompliantMonthlyUsd shows what upgrading
 * to the cheapest qualifying model would cost instead.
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

/** Meterline committed capacity scenario: illustrative flat 20% off
 *  optimised list spend, subject to eligibility and negotiated terms.
 *  Not a guaranteed offer. */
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

/** "272,000" — manual grouping so formatting never depends on locale. */
function formatCount(value: number): string {
  const [whole, fraction] = String(value).split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return fraction ? `${grouped}.${fraction}` : grouped;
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

interface EffectiveRates {
  inputUsdPerMillionTokens: number;
  outputUsdPerMillionTokens: number;
  cacheWriteUsdPerMillionTokens: number | null;
  cacheReadUsdPerMillionTokens: number | null;
  batch: ModelPrice["batch"];
  longContextApplied: boolean;
}

/** Rates for one request size: long-context band replaces base rates for
 *  the whole request when average input tokens exceed its threshold. */
function ratesFor(model: ModelPrice, avgInputTokens: number): EffectiveRates {
  const band = model.longContext;
  if (band && avgInputTokens > band.thresholdInputTokens) {
    return { ...band, longContextApplied: true };
  }
  return {
    inputUsdPerMillionTokens: model.inputUsdPerMillionTokens,
    outputUsdPerMillionTokens: model.outputUsdPerMillionTokens,
    cacheWriteUsdPerMillionTokens: model.cacheWriteUsdPerMillionTokens,
    cacheReadUsdPerMillionTokens: model.cacheReadUsdPerMillionTokens,
    batch: model.batch,
    longContextApplied: false,
  };
}

function lineCostUsd(
  model: ModelPrice,
  inputTokens: number,
  outputTokens: number,
  avgInputTokens: number,
): number {
  const rates = ratesFor(model, avgInputTokens);
  return (
    perMillion(inputTokens, rates.inputUsdPerMillionTokens) +
    perMillion(outputTokens, rates.outputUsdPerMillionTokens)
  );
}

function tierOf(catalogue: EngineCatalogue, modelId: string, task: TaskType): QualityTier | undefined {
  return catalogue.tiers[modelId]?.[task];
}

function cheapestByMix(
  candidates: ModelPrice[],
  inputTokens: number,
  outputTokens: number,
  avgInputTokens: number,
): ModelPrice | undefined {
  return [...candidates].sort((a, b) => {
    const diff =
      lineCostUsd(a, inputTokens, outputTokens, avgInputTokens) -
      lineCostUsd(b, inputTokens, outputTokens, avgInputTokens);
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

  const meetsQualityRequirement =
    TIER_RANK[currentTier] >= TIER_RANK[line.qualityRequirement];
  const currentMonthlyUsd = lineCostUsd(current, inputTokens, outputTokens, line.avgInputTokens);
  let cost = currentMonthlyUsd;
  const levers: LeverContributions = { downgrade: 0, routing: 0, caching: 0, batch: 0 };

  // 1) Downgrade: cheapest qualifying model by this line's token mix.
  const qualifying = catalogue.models.filter((m) => {
    const tier = tierOf(catalogue, m.id, line.taskType);
    return tier !== undefined && TIER_RANK[tier] >= TIER_RANK[line.qualityRequirement];
  });
  const cheapestQualifying = cheapestByMix(
    qualifying,
    inputTokens,
    outputTokens,
    line.avgInputTokens,
  );
  const cheapestQualifyingMonthlyUsd = cheapestQualifying
    ? lineCostUsd(cheapestQualifying, inputTokens, outputTokens, line.avgInputTokens)
    : undefined;
  const canSwitchToCheaperQualifying =
    cheapestQualifying !== undefined &&
    cheapestQualifying.id !== current.id &&
    cheapestQualifyingMonthlyUsd !== undefined &&
    cheapestQualifyingMonthlyUsd < currentMonthlyUsd;
  // Non-compliant baseline with no cheaper compliant alternative: claim no
  // lever savings at all rather than optimising a model that should not be
  // serving this workload at the stated quality requirement.
  const nonCompliantNoSaving = !meetsQualityRequirement && !canSwitchToCheaperQualifying;
  let base = current;
  if (canSwitchToCheaperQualifying && cheapestQualifying) {
    base = cheapestQualifying;
    const next = lineCostUsd(base, inputTokens, outputTokens, line.avgInputTokens);
    levers.downgrade = cost - next;
    cost = next;
    if (!meetsQualityRequirement) {
      notes.push(
        `${current.displayName} (${currentTier} for ${line.taskType}) does not meet your ${line.qualityRequirement} requirement; ${base.displayName} meets it and is cheaper, so the saving from switching is claimed.`,
      );
    }
  } else if (nonCompliantNoSaving) {
    notes.push(
      cheapestQualifying && cheapestQualifyingMonthlyUsd !== undefined
        ? `${current.displayName} (${currentTier} for ${line.taskType}) does not meet your ${line.qualityRequirement} requirement. The cheapest qualifying model among the supported models is ${cheapestQualifying.displayName} at ${formatUsd(cheapestQualifyingMonthlyUsd)} a month for this line. No compliant saving is claimed against a non-compliant baseline, so routing, caching and batch savings are not claimed either.`
        : `${current.displayName} (${currentTier} for ${line.taskType}) does not meet your ${line.qualityRequirement} requirement, and no supported model meets it for ${line.taskType}. No compliant saving is claimed against a non-compliant baseline.`,
    );
  } else {
    notes.push(
      `${current.displayName} is already the cheapest model meeting the ${line.qualityRequirement} requirement among the supported models for this token mix, so there is no downgrade saving.`,
    );
  }
  const baseTier = tierOf(catalogue, base.id, line.taskType) ?? currentTier;

  // 2) Routing: easy share to the cheapest model one tier below the
  //    requirement (floor cheapest-that-works), only when the post-downgrade
  //    model sits above the cheapest tier for this task.
  let segments: Segment[] = [{ model: base, share: 1 }];
  if (nonCompliantNoSaving) {
    // No routing claim against a non-compliant baseline (see note above).
  } else if (TIER_RANK[baseTier] <= TIER_RANK["cheapest-that-works"]) {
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
      line.avgInputTokens,
    );
    const easyShare = ROUTING_EASY_SHARE[line.taskType];
    if (!target) {
      notes.push(`Routing does not apply: no ${targetTier} model is catalogued for ${line.taskType}.`);
    } else if (
      lineCostUsd(target, inputTokens, outputTokens, line.avgInputTokens) >=
      lineCostUsd(base, inputTokens, outputTokens, line.avgInputTokens)
    ) {
      notes.push(
        `Routing would not save money here: ${target.displayName} (${targetTier}) is not cheaper than ${base.displayName} for this token mix.`,
      );
    } else {
      segments = [
        { model: base, share: 1 - easyShare },
        { model: target, share: easyShare },
      ];
      const next = segments.reduce(
        (sum, s) =>
          sum + s.share * lineCostUsd(s.model, inputTokens, outputTokens, line.avgInputTokens),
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
  if (!nonCompliantNoSaving && prefixShare > 0) {
    let next = 0;
    for (const s of segments) {
      const rates = ratesFor(s.model, line.avgInputTokens);
      const segInput = inputTokens * s.share;
      const segOutput = outputTokens * s.share;
      const cachedTokens = segInput * prefixShare;
      const nonCachedTokens = segInput - cachedTokens;
      next += perMillion(segOutput, rates.outputUsdPerMillionTokens);
      if (rates.cacheReadUsdPerMillionTokens === null) {
        next += perMillion(segInput, rates.inputUsdPerMillionTokens);
        notes.push(
          `Prompt caching is unavailable on ${s.model.displayName} (no cache pricing published), so that portion gets no caching saving.`,
        );
      } else {
        next +=
          perMillion(nonCachedTokens, rates.inputUsdPerMillionTokens) +
          perMillion(cachedTokens, rates.cacheReadUsdPerMillionTokens);
        if (rates.cacheWriteUsdPerMillionTokens === null) {
          notes.push(
            `${s.model.displayName} publishes a cache-read price but no cache-write price, so no write cost is charged for that portion.`,
          );
        } else {
          const prefixTokensPerRequest = line.avgInputTokens * prefixShare;
          next +=
            s.share *
            perMillion(
              CACHE_WRITES_PER_MONTH * prefixTokensPerRequest,
              rates.cacheWriteUsdPerMillionTokens,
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
  if (!nonCompliantNoSaving && batchShare > 0) {
    let saving = 0;
    for (const s of segments) {
      const rates = ratesFor(s.model, line.avgInputTokens);
      const segInput = inputTokens * s.share;
      const segOutput = outputTokens * s.share;
      const cachedApplied = cachingApplied && rates.cacheReadUsdPerMillionTokens !== null;
      const nonCachedInputTokens = cachedApplied ? segInput * (1 - prefixShare) : segInput;
      const nonCachedListCost =
        perMillion(nonCachedInputTokens, rates.inputUsdPerMillionTokens) +
        perMillion(segOutput, rates.outputUsdPerMillionTokens);
      if (rates.batch === null) {
        notes.push(
          `Batch pricing is unavailable on ${s.model.displayName}, so that portion gets no batch saving.`,
        );
      } else if ("discountPct" in rates.batch) {
        saving += batchShare * (rates.batch.discountPct / 100) * nonCachedListCost;
      } else {
        const batchCost =
          perMillion(nonCachedInputTokens, rates.batch.inputUsdPerMillionTokens) +
          perMillion(segOutput, rates.batch.outputUsdPerMillionTokens);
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

  // Long-context disclosure for the current and final models, once each.
  const longContextNoted = new Set<string>();
  for (const m of [current, ...segments.map((s) => s.model)]) {
    if (longContextNoted.has(m.id)) continue;
    longContextNoted.add(m.id);
    if (ratesFor(m, line.avgInputTokens).longContextApplied && m.longContext) {
      notes.push(
        `Long-context rates were applied to the whole request on ${m.displayName}: average input of ${formatCount(line.avgInputTokens)} tokens exceeds its ${formatCount(m.longContext.thresholdInputTokens)}-token threshold.`,
      );
    }
  }

  const optimisedMonthlyUsd = Math.max(0, Math.min(cost, currentMonthlyUsd));
  const monthlySavingsUsd = currentMonthlyUsd - optimisedMonthlyUsd;
  if (monthlySavingsUsd === 0 && !nonCompliantNoSaving) {
    notes.push("This line already looks efficient at list prices; no saving is claimed.");
  }

  const topOptions: ModelOption[] = [...qualifying]
    .sort((a, b) => {
      const diff =
        lineCostUsd(a, inputTokens, outputTokens, line.avgInputTokens) -
        lineCostUsd(b, inputTokens, outputTokens, line.avgInputTokens);
      return diff !== 0 ? diff : a.id.localeCompare(b.id);
    })
    .slice(0, 3)
    .map((m) => {
      const tier = tierOf(catalogue, m.id, line.taskType) as QualityTier;
      const monthlyCostUsd = lineCostUsd(m, inputTokens, outputTokens, line.avgInputTokens);
      const tradeOff =
        m.id === base.id && levers.downgrade > 0
          ? `Cheapest model meeting the ${line.qualityRequirement} floor among the supported models for this mix.`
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

  const upgradeDeltaUsd =
    cheapestQualifyingMonthlyUsd !== undefined
      ? cheapestQualifyingMonthlyUsd - currentMonthlyUsd
      : undefined;
  const recommendationReason = nonCompliantNoSaving
    ? cheapestQualifying && cheapestQualifyingMonthlyUsd !== undefined && upgradeDeltaUsd !== undefined
      ? upgradeDeltaUsd > 0
        ? `${current.displayName} is cheaper at ${formatUsd(currentMonthlyUsd)} a month but sits below your ${line.qualityRequirement} quality floor for ${line.taskType}, so it is not the recommendation. The cheapest model meeting that floor among the supported models is ${cheapestQualifying.displayName} at ${formatUsd(cheapestQualifyingMonthlyUsd)} a month — upgrading costs ${formatUsd(upgradeDeltaUsd)} a month more, and no saving is claimed for staying below the floor.`
        : `${current.displayName} sits below your ${line.qualityRequirement} quality floor for ${line.taskType}, so it is not the recommendation. ${cheapestQualifying.displayName} meets that floor at the same ${formatUsd(cheapestQualifyingMonthlyUsd)} a month, so switching costs nothing extra and no saving is claimed.`
      : `${current.displayName} does not meet your ${line.qualityRequirement} requirement for ${line.taskType}, and no supported model meets it, so there is no compliant recommendation and no saving is claimed.`
    : levers.downgrade > 0
      ? `${base.displayName} meets your ${line.qualityRequirement} requirement for ${line.taskType} and cuts this line from ${formatUsd(currentMonthlyUsd)} to ${formatUsd(lineCostUsd(base, inputTokens, outputTokens, line.avgInputTokens))} a month at list prices, before routing, caching and batch.`
      : `${base.displayName} stays: no cheaper supported model meets your ${line.qualityRequirement} requirement for ${line.taskType} at this token mix, so any saving comes from routing, caching and batch.`;

  return {
    id: line.id,
    label: line.label,
    currentModelId: line.currentModelId,
    currentMonthlyUsd,
    meetsQualityRequirement,
    recommendedModelId: cheapestQualifying?.id ?? null,
    recommendedCompliantMonthlyUsd: cheapestQualifyingMonthlyUsd ?? null,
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
    // Never call a setup "efficient" when a line is below its quality
    // floor: zero claimed savings there means non-compliant, not optimal.
    lowSavings: monthlySavingsUsd < 50 && results.every((r) => r.meetsQualityRequirement),
  };
}
