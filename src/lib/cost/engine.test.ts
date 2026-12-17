import { describe, expect, it } from "vitest";
import type { ModelPrice } from "@/lib/pricing/types";
import { TASK_TYPES } from "@/lib/pricing/tiers";
import type { QualityTier, TaskType } from "@/lib/pricing/tiers";
import {
  CostEngineInputError,
  analyseWorkload,
  formatUsd,
  makeWorkloadLineSchema,
} from "./engine";
import type { EngineCatalogue, WorkloadLineInput } from "./types";

/**
 * Fixture catalogue (USD per 1M tokens), injected so expected values are
 * hand-calculated and stable when real prices change:
 *  A frontier:           in 10,  out 30, cache write 12.5,  read 1,    batch -50%
 *  B good-enough:        in 2,   out 6,  cache write 2.5,   read 0.2,  batch -50%
 *  C cheapest-that-works:in 0.5, out 1.5,cache write 0.625, read 0.05, batch -50%
 *  D good-enough:        in 1.8, out 7,  cache null, batch null
 * D has cheaper input than B but pricier output, proving downgrade choice
 * uses the line's token mix, and proving null cache/batch handling.
 */
function fixtureModel(partial: Partial<ModelPrice> & Pick<ModelPrice, "id">): ModelPrice {
  return {
    provider: "other",
    providerModelId: partial.id,
    displayName: `Model ${partial.id.toUpperCase()}`,
    providerTier: "mid",
    inputUsdPerMillionTokens: 1,
    outputUsdPerMillionTokens: 1,
    cacheWriteUsdPerMillionTokens: null,
    cacheReadUsdPerMillionTokens: null,
    batch: null,
    contextWindowTokens: null,
    sourceUrl: "https://example.invalid/fixture",
    retrievedOn: "2026-12-17",
    ...partial,
  };
}

const A = fixtureModel({ id: "a", providerTier: "flagship", inputUsdPerMillionTokens: 10, outputUsdPerMillionTokens: 30, cacheWriteUsdPerMillionTokens: 12.5, cacheReadUsdPerMillionTokens: 1, batch: { discountPct: 50 } });
const B = fixtureModel({ id: "b", inputUsdPerMillionTokens: 2, outputUsdPerMillionTokens: 6, cacheWriteUsdPerMillionTokens: 2.5, cacheReadUsdPerMillionTokens: 0.2, batch: { discountPct: 50 } });
const C = fixtureModel({ id: "c", providerTier: "smallest", inputUsdPerMillionTokens: 0.5, outputUsdPerMillionTokens: 1.5, cacheWriteUsdPerMillionTokens: 0.625, cacheReadUsdPerMillionTokens: 0.05, batch: { discountPct: 50 } });
const D = fixtureModel({ id: "d", inputUsdPerMillionTokens: 1.8, outputUsdPerMillionTokens: 7 });

function tiersFor(map: Record<string, QualityTier>): Record<string, Record<TaskType, QualityTier>> {
  return Object.fromEntries(
    Object.entries(map).map(([id, tier]) => [
      id,
      Object.fromEntries(TASK_TYPES.map((t) => [t, tier])) as Record<TaskType, QualityTier>,
    ]),
  );
}

const fixture: EngineCatalogue = {
  models: [A, B, C, D],
  tiers: tiersFor({ a: "frontier", b: "good-enough", c: "cheapest-that-works", d: "good-enough" }),
};

const line = (partial: Partial<WorkloadLineInput> = {}): WorkloadLineInput => ({
  id: "line-1",
  currentModelId: "a",
  requestsPerMonth: 100_000,
  avgInputTokens: 1_000,
  avgOutputTokens: 500,
  taskType: "summarisation",
  qualityRequirement: "good-enough",
  repeatedPrefixShare: 0,
  batchEligibleShare: 0,
  ...partial,
});

const analyseOne = (l: WorkloadLineInput, catalogue: EngineCatalogue = fixture) =>
  analyseWorkload([l], catalogue).lines[0];

describe("cost engine: current cost and downgrade", () => {
  it("computes current cost from volume x list prices", () => {
    // 100M input x $10 + 50M output x $30 = $1,000 + $1,500 = $2,500.
    expect(analyseOne(line()).currentMonthlyUsd).toBe(2500);
  });

  it("picks the downgrade by the line's token mix, both ways (B vs D)", () => {
    // Input-heavy (100M in, 10M out): B = 200+60 = $260; D = 180+70 = $250 -> D.
    const inputHeavy = analyseOne(line({ avgOutputTokens: 100 }));
    expect(inputHeavy.recommendedModelId).toBe("d");
    expect(inputHeavy.leverContributionsUsd.downgrade).toBeCloseTo(1300 - 250, 9);
    // Output-heavy (10M in, 100M out): B = 20+600 = $620; D = 18+700 = $718 -> B.
    const outputHeavy = analyseOne(line({ avgInputTokens: 100, avgOutputTokens: 1_000 }));
    expect(outputHeavy.recommendedModelId).toBe("b");
    expect(outputHeavy.leverContributionsUsd.downgrade).toBeCloseTo(3100 - 620, 9);
  });

  it("respects the frontier quality floor even when cheaper models exist", () => {
    const r = analyseOne(line({ qualityRequirement: "frontier" }));
    expect(r.recommendedModelId).toBe("a");
    expect(r.leverContributionsUsd.downgrade).toBe(0);
  });

  it("already-optimal line: no downgrade, no negative levers, honest note", () => {
    // C at cheapest-that-works: 100M x 0.5 + 50M x 1.5 = $125, nothing to save.
    const r = analyseOne(line({ currentModelId: "c", qualityRequirement: "cheapest-that-works" }));
    expect(r.currentMonthlyUsd).toBe(125);
    expect(r.optimisedMonthlyUsd).toBe(125);
    expect(r.monthlySavingsUsd).toBe(0);
    expect(Object.values(r.leverContributionsUsd)).toEqual([0, 0, 0, 0]);
    expect(r.notes.join(" ")).toMatch(/already/i);
  });

  it("never recommends a more expensive downgrade", () => {
    // On C ($125) with a good-enough floor: cheapest qualifying is B ($500).
    const r = analyseOne(line({ currentModelId: "c" }));
    expect(r.recommendedModelId).toBe("c");
    expect(r.leverContributionsUsd.downgrade).toBe(0);
    expect(r.optimisedMonthlyUsd).toBeLessThanOrEqual(r.currentMonthlyUsd);
  });
});

describe("cost engine: routing, caching, batch", () => {
  it("routing is zero with a note when already at the cheapest tier", () => {
    const r = analyseOne(line({ currentModelId: "c" }));
    expect(r.leverContributionsUsd.routing).toBe(0);
    expect(r.notes.join(" ")).toMatch(/Routing does not apply/);
  });

  it("routing is zero with a note when the lower-tier model is not cheaper for the mix", () => {
    const expensiveCheap = fixtureModel({ id: "e", providerTier: "smallest", inputUsdPerMillionTokens: 5, outputUsdPerMillionTokens: 5 });
    const catalogue: EngineCatalogue = {
      models: [B, expensiveCheap],
      tiers: tiersFor({ b: "good-enough", e: "cheapest-that-works" }),
    };
    // B line = $500; E line = 100M x 5 + 50M x 5 = $750, so routing cannot help.
    const r = analyseOne(line({ currentModelId: "b" }), catalogue);
    expect(r.leverContributionsUsd.routing).toBe(0);
    expect(r.notes.join(" ")).toMatch(/Routing would not save money/);
  });

  it("null cache/batch on the final model: zero for that portion, noted, nothing invented", () => {
    // Current D, input-heavy (100M in, 10M out): D = $250 is cheapest
    // qualifying (B = $260), so no downgrade. Routing 60% easy -> C:
    // input 100 x (0.6x0.5 + 0.4x1.8) = $102; output 10 x (0.6x1.5 + 0.4x7)
    // = $37; total $139, routing saving $111.
    // Caching 50% prefix: only the C segment saves: 30M x (0.5-0.05) = $13.50
    // minus writes 500 tokens x 30 x weighted write price (0.6x0.625/1M)
    // = $0.005625 -> $13.494375. D portion: null cache, no saving.
    // Batch 20%: only C segment, non-cached input $15 + output $9 = $24;
    // saving 0.2 x 0.5 x 24 = $2.40. D portion: null batch, no saving.
    const r = analyseOne(
      line({ currentModelId: "d", avgOutputTokens: 100, repeatedPrefixShare: 0.5, batchEligibleShare: 0.2 }),
    );
    expect(r.leverContributionsUsd.downgrade).toBe(0);
    expect(r.leverContributionsUsd.routing).toBeCloseTo(111, 9);
    expect(r.leverContributionsUsd.caching).toBeCloseTo(13.494375, 9);
    expect(r.leverContributionsUsd.batch).toBeCloseTo(2.4, 9);
    expect(r.notes.join(" ")).toMatch(/caching is unavailable on Model D/i);
    expect(r.notes.join(" ")).toMatch(/Batch pricing is unavailable on Model D/);
  });

  it("cache-read without a cache-write price charges no write cost, and says so", () => {
    const noWrite = { ...B, id: "b2", cacheWriteUsdPerMillionTokens: null };
    const catalogue: EngineCatalogue = { models: [noWrite], tiers: tiersFor({ b2: "good-enough" }) };
    // 50M cached tokens x ($2 - $0.2) = $90 exactly; no write cost exists.
    const r = analyseOne(line({ currentModelId: "b2", repeatedPrefixShare: 0.5 }), catalogue);
    expect(r.leverContributionsUsd.caching).toBeCloseTo(90, 9);
    expect(r.notes.join(" ")).toMatch(/no cache-write price/);
  });

  it("clamps caching to zero when cache prices would increase cost", () => {
    const priceyCache = { ...B, id: "b3", cacheReadUsdPerMillionTokens: 3 };
    const catalogue: EngineCatalogue = { models: [priceyCache], tiers: tiersFor({ b3: "good-enough" }) };
    const r = analyseOne(line({ currentModelId: "b3", repeatedPrefixShare: 0.5 }), catalogue);
    expect(r.leverContributionsUsd.caching).toBe(0);
    expect(r.optimisedMonthlyUsd).toBe(r.currentMonthlyUsd);
    expect(r.notes.join(" ")).toMatch(/caching would not save money/i);
  });

  it("explicit batch prices apply to the non-cached portion only", () => {
    const explicit = { ...B, id: "b4", batch: { inputUsdPerMillionTokens: 1, outputUsdPerMillionTokens: 3 } };
    const catalogue: EngineCatalogue = { models: [explicit], tiers: tiersFor({ b4: "good-enough" }) };
    // Current $500. Caching 50%: cached input 50M x 0.2 = $10, non-cached
    // 50M x 2 = $100, output $300, writes 15k tokens x 2.5/1M = $0.0375
    // -> $410.0375, saving $89.9625.
    // Batch 50% eligible on non-cached ($100 input + $300 output = $400):
    // eligible list $200 vs batch cost 0.5 x (50M x 1 + 50M x 3) = $100
    // -> saving $100. Cached tokens are never batch-discounted.
    const r = analyseOne(
      line({ currentModelId: "b4", repeatedPrefixShare: 0.5, batchEligibleShare: 0.5 }),
      catalogue,
    );
    expect(r.leverContributionsUsd.caching).toBeCloseTo(89.9625, 9);
    expect(r.leverContributionsUsd.batch).toBeCloseTo(100, 9);
    expect(r.optimisedMonthlyUsd).toBeCloseTo(310.0375, 9);
  });
});

describe("cost engine: double-counting proof (hand-calculated)", () => {
  it("attributes each lever sequentially; caching valued after downgrade+routing", () => {
    // Line: A, summarisation, good-enough, 100k requests, 1,000 in / 500 out,
    // prefix share 0.5, batch share 0.2. Monthly: 100M input, 50M output.
    // 1 Current: 100x10 + 50x30 = $2,500.
    // 2 Downgrade A->B: 100x2 + 50x6 = $500 -> saving $2,000.
    // 3 Routing 60% easy -> C: input 100x(0.6x0.5+0.4x2) = $110,
    //   output 50x(0.6x1.5+0.4x6) = $165, total $275 -> saving $225.
    // 4 Caching 50% of input at B/C cache-read prices: cached
    //   30M x 0.05 + 20M x 0.2 = $5.50; non-cached 30M x 0.5 + 20M x 2 = $55;
    //   input $60.50. Writes: 500 prefix tokens x 30 = 15,000 at weighted
    //   write price (0.6x0.625 + 0.4x2.5 = $1.375/1M) = $0.020625.
    //   Step total $225.520625 -> saving $49.479375.
    // 5 Batch 20% at -50% on non-cached only ($55 + $165 = $220):
    //   saving 0.2 x 0.5 x 220 = $22. (Discounting cached tokens too would
    //   give $27.50 — that stacking is exactly what must not happen.)
    // Optimised $203.520625; saving $2,296.479375 = 2000+225+49.479375+22.
    // Committed capacity 20% of optimised = $40.704125, separate.
    const report = analyseWorkload(
      [line({ repeatedPrefixShare: 0.5, batchEligibleShare: 0.2 })],
      fixture,
    );
    const r = report.lines[0];
    expect(r.currentMonthlyUsd).toBe(2500);
    expect(r.recommendedModelId).toBe("b");
    expect(r.leverContributionsUsd.downgrade).toBeCloseTo(2000, 9);
    expect(r.leverContributionsUsd.routing).toBeCloseTo(225, 9);
    expect(r.leverContributionsUsd.caching).toBeCloseTo(49.479375, 9);
    expect(r.leverContributionsUsd.batch).toBeCloseTo(22, 9);
    expect(r.optimisedMonthlyUsd).toBeCloseTo(203.520625, 9);
    expect(r.monthlySavingsUsd).toBeCloseTo(2296.479375, 9);
    expect(r.annualSavingsUsd).toBeCloseTo(2296.479375 * 12, 9);

    // The double-count being disproven: naive standalone caching on A alone
    // would claim 50M x ($10 - $1) = $450 (before writes). The engine's
    // post-downgrade caching figure must be far below that.
    const naiveCachingOnA = 50 * (10 - 1);
    expect(r.leverContributionsUsd.caching).toBeLessThan(naiveCachingOnA);

    // Lever sum invariant, full precision and as displayed (rounded cents).
    const leverSum = Object.values(r.leverContributionsUsd).reduce((a, b) => a + b, 0);
    expect(leverSum).toBeCloseTo(r.monthlySavingsUsd, 9);
    const displaySum = Object.values(r.displayLeverContributionsUsd).reduce((a, b) => a + b, 0);
    expect(displaySum).toBeCloseTo(2296.48, 9);

    // Committed capacity is separate: not in optimised, not in lever sum.
    expect(r.committedCapacityAdditionalMonthlyUsd).toBeCloseTo(40.704125, 9);
    expect(report.committedCapacityAdditionalMonthlyUsd).toBeCloseTo(40.704125, 9);
    expect(r.optimisedMonthlyUsd + r.monthlySavingsUsd).toBeCloseTo(r.currentMonthlyUsd, 9);
  });
});

describe("cost engine: invariants, flags, top-3", () => {
  it("holds invariants across varied inputs incl. share boundaries and zeros", () => {
    const cases: WorkloadLineInput[] = [
      line({ repeatedPrefixShare: 0, batchEligibleShare: 0 }),
      line({ repeatedPrefixShare: 1, batchEligibleShare: 1 }),
      line({ repeatedPrefixShare: 1, batchEligibleShare: 0, qualityRequirement: "frontier" }),
      line({ requestsPerMonth: 0, repeatedPrefixShare: 0.5, batchEligibleShare: 0.5 }),
      line({ avgOutputTokens: 0, repeatedPrefixShare: 0.9, batchEligibleShare: 0.9 }),
      line({ avgInputTokens: 0, repeatedPrefixShare: 1, batchEligibleShare: 1 }),
      line({ currentModelId: "d", repeatedPrefixShare: 1, batchEligibleShare: 1 }),
      line({ currentModelId: "b", qualityRequirement: "cheapest-that-works", repeatedPrefixShare: 0.3, batchEligibleShare: 0.7, taskType: "agentic" }),
      line({ taskType: "classification-extraction", repeatedPrefixShare: 0.5, batchEligibleShare: 0.5 }),
      line({ requestsPerMonth: 1, avgInputTokens: 10, avgOutputTokens: 10 }),
    ];
    for (const c of cases) {
      const r = analyseOne(c);
      expect(r.optimisedMonthlyUsd).toBeGreaterThanOrEqual(0);
      expect(r.optimisedMonthlyUsd).toBeLessThanOrEqual(r.currentMonthlyUsd + 1e-9);
      for (const v of Object.values(r.leverContributionsUsd)) expect(v).toBeGreaterThanOrEqual(0);
      const leverSum = Object.values(r.leverContributionsUsd).reduce((a, b) => a + b, 0);
      expect(leverSum).toBeCloseTo(r.monthlySavingsUsd, 6);
      expect(r.annualSavingsUsd).toBeCloseTo(r.monthlySavingsUsd * 12, 9);
      expect(r.committedCapacityAdditionalMonthlyUsd).toBeCloseTo(r.optimisedMonthlyUsd * 0.2, 9);
    }
  });

  it("fires meterlineProminent and lowSavings flags correctly, and totals lines", () => {
    const big = analyseWorkload([line({ repeatedPrefixShare: 0.5, batchEligibleShare: 0.2 })], fixture);
    expect(big.meterlineProminent).toBe(true); // saving ~$2,296 > $1,000
    expect(big.lowSavings).toBe(false);

    const small = analyseWorkload(
      [line({ currentModelId: "c", qualityRequirement: "cheapest-that-works", requestsPerMonth: 1_000, avgInputTokens: 100, avgOutputTokens: 50 })],
      fixture,
    );
    expect(small.monthlySavingsUsd).toBe(0);
    expect(small.lowSavings).toBe(true);
    expect(small.meterlineProminent).toBe(false);

    const both = analyseWorkload(
      [
        line({ id: "x", repeatedPrefixShare: 0.5, batchEligibleShare: 0.2 }),
        line({ id: "y", currentModelId: "c", qualityRequirement: "cheapest-that-works" }),
      ],
      fixture,
    );
    expect(both.currentMonthlyUsd).toBeCloseTo(2500 + 125, 9);
    expect(both.monthlySavingsUsd).toBeCloseTo(2296.479375, 9);
    expect(both.annualSavingsUsd).toBeCloseTo(both.monthlySavingsUsd * 12, 9);
  });

  it("top-3 lists qualifying models only, ordered by line cost", () => {
    // Good-enough floor, 100M in / 50M out: B $500, D $530, A $2,500; C excluded.
    const r = analyseOne(line());
    expect(r.topOptions.map((o) => o.modelId)).toEqual(["b", "d", "a"]);
    expect(r.topOptions.map((o) => o.monthlyCostUsd)).toEqual([500, 530, 2500]);
    expect(r.topOptions[0].tier).toBe("good-enough");
    expect(r.topOptions[2].tradeOff).toMatch(/current model/i);
    // Cheapest floor: C $125 first, then B, D (A qualifies but is 4th).
    const cheap = analyseOne(line({ qualityRequirement: "cheapest-that-works" }));
    expect(cheap.topOptions.map((o) => o.modelId)).toEqual(["c", "b", "d"]);
  });

  it("formats USD half-up to cents with grouping", () => {
    expect(formatUsd(0.125)).toBe("$0.13");
    expect(formatUsd(1234.5)).toBe("$1,234.50");
    expect(formatUsd(203.520625)).toBe("$203.52");
    expect(formatUsd(0)).toBe("$0.00");
  });
});

describe("workload line validation", () => {
  const schema = makeWorkloadLineSchema(fixture.models);

  it("rejects negatives, shares outside 0..1, and unknown model ids", () => {
    expect(schema.safeParse(line({ requestsPerMonth: -1 })).success).toBe(false);
    expect(schema.safeParse(line({ avgInputTokens: -5 })).success).toBe(false);
    expect(schema.safeParse(line({ repeatedPrefixShare: 1.01 })).success).toBe(false);
    expect(schema.safeParse(line({ batchEligibleShare: -0.1 })).success).toBe(false);
    expect(schema.safeParse(line({ currentModelId: "nope" })).success).toBe(false);
    expect(schema.safeParse(line({ requestsPerMonth: NaN })).success).toBe(false);
  });

  it("accepts boundary values 0 and 1", () => {
    expect(
      schema.safeParse(line({ requestsPerMonth: 0, repeatedPrefixShare: 0, batchEligibleShare: 1 })).success,
    ).toBe(true);
    expect(schema.safeParse(line({ repeatedPrefixShare: 1, batchEligibleShare: 0 })).success).toBe(true);
  });

  it("engine throws a typed error on invalid input instead of coercing", () => {
    expect(() => analyseWorkload([line({ currentModelId: "ghost" })], fixture)).toThrow(
      CostEngineInputError,
    );
    expect(() => analyseWorkload([line({ batchEligibleShare: 2 })], fixture)).toThrow(
      /batchEligibleShare/,
    );
  });
});
