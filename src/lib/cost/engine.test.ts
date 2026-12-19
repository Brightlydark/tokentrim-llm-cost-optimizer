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

  it("never claims a more expensive downgrade as a saving", () => {
    // On C ($125) with a good-enough floor: cheapest qualifying is B ($500).
    // B is the compliant recommendation, but no downgrade saving is claimed
    // and optimised never rises above the current cost.
    const r = analyseOne(line({ currentModelId: "c" }));
    expect(r.recommendedModelId).toBe("b");
    expect(r.recommendedCompliantMonthlyUsd).toBe(500);
    expect(r.leverContributionsUsd.downgrade).toBe(0);
    expect(r.optimisedMonthlyUsd).toBeLessThanOrEqual(r.currentMonthlyUsd);
  });
});

describe("cost engine: routing, caching, batch", () => {
  it("routing is zero with a note when already at the cheapest tier", () => {
    const r = analyseOne(line({ currentModelId: "c", qualityRequirement: "cheapest-that-works" }));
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

describe("cost engine: current model below the quality requirement", () => {
  it("claims no lever savings against a non-compliant baseline when qualifying models cost more", () => {
    // C is cheapest-that-works ($125) but the requirement is good-enough;
    // cheapest qualifying is B at $500. Prefix/batch shares are set to prove
    // routing/caching/batch are not claimed either.
    const r = analyseOne(
      line({ currentModelId: "c", repeatedPrefixShare: 0.5, batchEligibleShare: 0.5 }),
    );
    expect(r.meetsQualityRequirement).toBe(false);
    expect(r.currentMonthlyUsd).toBe(125);
    expect(r.optimisedMonthlyUsd).toBe(125);
    expect(r.monthlySavingsUsd).toBe(0);
    expect(Object.values(r.leverContributionsUsd)).toEqual([0, 0, 0, 0]);
    // The recommendation must be the cheapest QUALIFYING model (B), never
    // the non-compliant current model C. Optimised stays at the current
    // $125 with zero savings; the compliant cost is reported separately.
    expect(r.recommendedModelId).toBe("b");
    expect(r.recommendedCompliantMonthlyUsd).toBe(500);
    expect(r.notes.join(" ")).toMatch(/does not meet your good-enough requirement/);
    expect(r.notes.join(" ")).toMatch(/No compliant saving is claimed/);
    expect(r.notes.join(" ")).not.toMatch(/already the cheapest model meeting/);
    expect(r.recommendationReason).toMatch(/Model B at \$500\.00/);
    expect(r.recommendationReason).toMatch(/upgrading costs \$375\.00 a month more/);
    expect(r.recommendationReason).toMatch(/below your good-enough quality floor/);
    // Top options still list qualifying models only.
    expect(r.topOptions.map((o) => o.modelId)).toEqual(["b", "d", "a"]);
  });

  it("does not flag lowSavings for non-compliant zero savings, but does for compliant small savings", () => {
    // C ($125) is below the good-enough requirement and no saving is
    // claimed. That is non-compliant, not "already efficient", so the
    // low-savings flag (which drives that dashboard copy) stays off.
    const nonCompliant = analyseWorkload(
      [line({ currentModelId: "c", repeatedPrefixShare: 0.5, batchEligibleShare: 0.5 })],
      fixture,
    );
    expect(nonCompliant.lines[0].meetsQualityRequirement).toBe(false);
    expect(nonCompliant.monthlySavingsUsd).toBe(0);
    expect(nonCompliant.lowSavings).toBe(false);

    // A compliant line with a small positive saving still flags.
    const compliantSmall = analyseWorkload(
      [line({ requestsPerMonth: 1_000 })],
      fixture,
    );
    expect(compliantSmall.lines[0].meetsQualityRequirement).toBe(true);
    expect(compliantSmall.monthlySavingsUsd).toBeGreaterThan(0);
    expect(compliantSmall.monthlySavingsUsd).toBeLessThan(50);
    expect(compliantSmall.lowSavings).toBe(true);

    // One non-compliant line suppresses the flag for the whole report.
    const mixed = analyseWorkload(
      [
        line({ id: "ok", requestsPerMonth: 1_000 }),
        line({ id: "below-floor", currentModelId: "c", requestsPerMonth: 1_000 }),
      ],
      fixture,
    );
    expect(mixed.monthlySavingsUsd).toBeLessThan(50);
    expect(mixed.lowSavings).toBe(false);
  });

  it("still claims the switch saving when a qualifying model is cheaper than the non-compliant current", () => {
    // E is cheapest-that-works at 5/5 = $750 for this line; B is
    // good-enough at $500, so switching is both compliant and cheaper.
    const priceyCheap = fixtureModel({
      id: "e",
      providerTier: "smallest",
      inputUsdPerMillionTokens: 5,
      outputUsdPerMillionTokens: 5,
    });
    const catalogue: EngineCatalogue = {
      models: [priceyCheap, B],
      tiers: tiersFor({ e: "cheapest-that-works", b: "good-enough" }),
    };
    const r = analyseOne(line({ currentModelId: "e" }), catalogue);
    expect(r.meetsQualityRequirement).toBe(false);
    expect(r.recommendedModelId).toBe("b");
    expect(r.recommendedCompliantMonthlyUsd).toBe(500);
    expect(r.leverContributionsUsd.downgrade).toBeCloseTo(250, 9);
    expect(r.notes.join(" ")).toMatch(/does not meet your good-enough requirement/);
  });

  it("recommends nothing when no supported model meets the requirement", () => {
    // Only C (cheapest-that-works) is catalogued and the requirement is
    // frontier: there is no compliant recommendation to make, and the
    // non-compliant current model must not be dressed up as one.
    const catalogue: EngineCatalogue = {
      models: [C],
      tiers: tiersFor({ c: "cheapest-that-works" }),
    };
    const r = analyseOne(line({ currentModelId: "c", qualityRequirement: "frontier" }), catalogue);
    expect(r.meetsQualityRequirement).toBe(false);
    expect(r.recommendedModelId).toBeNull();
    expect(r.recommendedCompliantMonthlyUsd).toBeNull();
    expect(r.optimisedMonthlyUsd).toBe(r.currentMonthlyUsd);
    expect(r.monthlySavingsUsd).toBe(0);
    expect(r.topOptions).toEqual([]);
    expect(r.recommendationReason).toMatch(/no supported model meets it/);
  });
});

describe("cost engine: long-context pricing band", () => {
  // L: base 1/2, cache write 1.25 read 0.1, explicit batch 0.5/1.
  // Above 1,000 avg input tokens the whole request reprices to
  // 2/3, cache write 2.5 read 0.2, explicit batch 1/1.5.
  const L = fixtureModel({
    id: "l",
    inputUsdPerMillionTokens: 1,
    outputUsdPerMillionTokens: 2,
    cacheWriteUsdPerMillionTokens: 1.25,
    cacheReadUsdPerMillionTokens: 0.1,
    batch: { inputUsdPerMillionTokens: 0.5, outputUsdPerMillionTokens: 1 },
    longContext: {
      thresholdInputTokens: 1_000,
      inputUsdPerMillionTokens: 2,
      outputUsdPerMillionTokens: 3,
      cacheWriteUsdPerMillionTokens: 2.5,
      cacheReadUsdPerMillionTokens: 0.2,
      batch: { inputUsdPerMillionTokens: 1, outputUsdPerMillionTokens: 1.5 },
    },
  });
  const catalogue: EngineCatalogue = { models: [L], tiers: tiersFor({ l: "good-enough" }) };
  const longLine = (partial: Partial<WorkloadLineInput> = {}) =>
    line({ currentModelId: "l", requestsPerMonth: 1_000, avgOutputTokens: 500, ...partial });

  it("applies base rates below and at the threshold, band rates above it", () => {
    // 1,000 requests x 500 output = 0.5M output tokens throughout.
    // Below (999 avg in): 0.999M x $1 + 0.5M x $2 = $1.999.
    expect(analyseOne(longLine({ avgInputTokens: 999 }), catalogue).currentMonthlyUsd).toBeCloseTo(1.999, 9);
    // At threshold (1,000): base rates still apply: 1M x $1 + 0.5M x $2 = $2.
    const at = analyseOne(longLine({ avgInputTokens: 1_000 }), catalogue);
    expect(at.currentMonthlyUsd).toBeCloseTo(2, 9);
    expect(at.notes.join(" ")).not.toMatch(/Long-context rates/);
    // Above (1,001): whole request at band rates:
    // 1.001M x $2 + 0.5M x $3 = $2.002 + $1.50 = $3.502.
    const above = analyseOne(longLine({ avgInputTokens: 1_001 }), catalogue);
    expect(above.currentMonthlyUsd).toBeCloseTo(3.502, 9);
    expect(above.notes.join(" ")).toMatch(/Long-context rates were applied to the whole request on Model L/);
  });

  it("values caching and explicit batch at long-context rates above the threshold", () => {
    // 2,000 avg in, 500 out, 1,000 requests: 2M input, 0.5M output.
    // Current at band rates: 2x$2 + 0.5x$3 = $5.50.
    // Caching 50% prefix: non-cached 1M x $2 + cached 1M x $0.2 + output
    // $1.50 + writes (1,000 prefix tokens x 30 x $2.5/1M = $0.075)
    // = $3.775 -> saving $1.725.
    // Batch 100% eligible on non-cached only: list $2 + $1.50 = $3.50 vs
    // band batch cost 1M x $1 + 0.5M x $1.5 = $1.75 -> saving $1.75.
    const r = analyseOne(
      longLine({ avgInputTokens: 2_000, repeatedPrefixShare: 0.5, batchEligibleShare: 1 }),
      catalogue,
    );
    expect(r.currentMonthlyUsd).toBeCloseTo(5.5, 9);
    expect(r.leverContributionsUsd.caching).toBeCloseTo(1.725, 9);
    expect(r.leverContributionsUsd.batch).toBeCloseTo(1.75, 9);
    expect(r.optimisedMonthlyUsd).toBeCloseTo(2.025, 9);
  });

  // A line models ONE average request, not a distribution. These two tests
  // pin that documented behaviour for mixed request lengths and show the
  // supported remedy: split the traffic into one line per length band,
  // each priced against the threshold on its own average.
  it("average above the threshold reprices the whole line; split lines price each band", () => {
    // Real mix: 1 request of 2,000 input tokens + 1 of 100 (output 0).
    // As one line the average is 1,050 > 1,000, so band rates ($2/1M)
    // apply to all 2,100 tokens: $0.0042 — the short request is repriced
    // even though it never crossed the threshold.
    const averaged = analyseOne(
      longLine({ requestsPerMonth: 2, avgInputTokens: 1_050, avgOutputTokens: 0 }),
      catalogue,
    );
    expect(averaged.currentMonthlyUsd).toBeCloseTo(0.0042, 9);
    expect(averaged.notes.join(" ")).toMatch(/Long-context rates were applied/);
    // Split into length bands: long line 2,000 x $2/1M = $0.004, short
    // line 100 x $1/1M = $0.0001; total $0.0041, the true mixed price.
    const split = analyseWorkload(
      [
        longLine({ id: "long", requestsPerMonth: 1, avgInputTokens: 2_000, avgOutputTokens: 0 }),
        longLine({ id: "short", requestsPerMonth: 1, avgInputTokens: 100, avgOutputTokens: 0 }),
      ],
      catalogue,
    );
    expect(split.currentMonthlyUsd).toBeCloseTo(0.0041, 9);
    expect(split.currentMonthlyUsd).toBeLessThan(averaged.currentMonthlyUsd);
  });

  it("average below the threshold hides a long request; split lines surface it", () => {
    // Real mix: 1 request of 2,000 input tokens + 9 of 100 (output 0).
    // One line: average 290 <= 1,000, so base rates ($1/1M) price all
    // 2,900 tokens: $0.0029, and no long-context note fires — the long
    // request is hidden by the average.
    const averaged = analyseOne(
      longLine({ requestsPerMonth: 10, avgInputTokens: 290, avgOutputTokens: 0 }),
      catalogue,
    );
    expect(averaged.currentMonthlyUsd).toBeCloseTo(0.0029, 9);
    expect(averaged.notes.join(" ")).not.toMatch(/Long-context rates/);
    // Split: long line $0.004 at band rates + short line 900 x $1/1M =
    // $0.0009; total $0.0049, materially above the averaged estimate.
    const split = analyseWorkload(
      [
        longLine({ id: "long", requestsPerMonth: 1, avgInputTokens: 2_000, avgOutputTokens: 0 }),
        longLine({ id: "short", requestsPerMonth: 9, avgInputTokens: 100, avgOutputTokens: 0 }),
      ],
      catalogue,
    );
    expect(split.currentMonthlyUsd).toBeCloseTo(0.0049, 9);
    expect(split.currentMonthlyUsd).toBeGreaterThan(averaged.currentMonthlyUsd);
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
