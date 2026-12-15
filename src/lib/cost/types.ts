import type { Workload } from "@/lib/validation/workload";

/** Output of the deterministic cost engine. Always an estimate, never measured spend. */
export interface CostEstimate {
  workload: Workload;
  monthlyUsd: number;
  assumptions: string[];
}
// Day 2: implement estimateMonthlyCost(workload, catalogue): CostEstimate as a pure function.
