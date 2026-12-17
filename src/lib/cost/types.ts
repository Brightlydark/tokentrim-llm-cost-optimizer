import type { ModelPrice } from "@/lib/pricing/types";
import type { QualityTier, TaskType } from "@/lib/pricing/tiers";
import type { Workload } from "@/lib/validation/workload";

/** Output of the deterministic cost engine. Always an estimate, never measured spend. */
export interface CostEstimate {
  workload: Workload;
  monthlyUsd: number;
  assumptions: string[];
}

/** One workload line fed to the cost engine. Shares are fractions in 0..1. */
export interface WorkloadLineInput {
  id: string;
  label?: string;
  currentModelId: string;
  requestsPerMonth: number;
  avgInputTokens: number;
  avgOutputTokens: number;
  taskType: TaskType;
  qualityRequirement: QualityTier;
  /** Share of input tokens that are a repeated prefix (0..1). */
  repeatedPrefixShare: number;
  /** Share of requests that can run as batch/background jobs (0..1). */
  batchEligibleShare: number;
}

export type LeverName = "downgrade" | "routing" | "caching" | "batch";

/** Monthly USD saved by each lever, attributed sequentially in pipeline order. */
export type LeverContributions = Record<LeverName, number>;

export interface ModelOption {
  modelId: string;
  displayName: string;
  provider: ModelPrice["provider"];
  /** Quality tier of this model for the line's task type. */
  tier: QualityTier;
  /** List-price monthly cost of this line on this model, before other levers. */
  monthlyCostUsd: number;
  tradeOff: string;
}

export interface LineResult {
  id: string;
  label?: string;
  currentModelId: string;
  currentMonthlyUsd: number;
  recommendedModelId: string;
  recommendationReason: string;
  /** Up to three cheapest models meeting the quality floor, by line cost. */
  topOptions: ModelOption[];
  optimisedMonthlyUsd: number;
  monthlySavingsUsd: number;
  /** Unrounded monthly savings x 12. */
  annualSavingsUsd: number;
  leverContributionsUsd: LeverContributions;
  /** Lever contributions rounded to cents, residue on the largest lever, so they sum to the rounded total saving. */
  displayLeverContributionsUsd: LeverContributions;
  /** 20% of optimised spend. Reported separately, never inside the totals above. */
  committedCapacityAdditionalMonthlyUsd: number;
  notes: string[];
}

export interface CostReport {
  lines: LineResult[];
  currentMonthlyUsd: number;
  optimisedMonthlyUsd: number;
  monthlySavingsUsd: number;
  annualSavingsUsd: number;
  leverTotalsUsd: LeverContributions;
  displayLeverTotalsUsd: LeverContributions;
  committedCapacityAdditionalMonthlyUsd: number;
  committedCapacityAdditionalAnnualUsd: number;
  /** Monthly savings > $1,000: surface Meterline prominently. */
  meterlineProminent: boolean;
  /** Monthly savings < $50 (or already efficient): honest messaging, no invented savings. */
  lowSavings: boolean;
}

/** Injectable catalogue + tiers, so tests can substitute a hand-calculated fixture. */
export interface EngineCatalogue {
  models: readonly ModelPrice[];
  tiers: Record<string, Record<TaskType, QualityTier>>;
}
