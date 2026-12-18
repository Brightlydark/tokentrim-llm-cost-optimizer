import { describe, expect, it } from "vitest";
import { MODELS, getModel, listByProvider } from "./models";
import { MODEL_TIERS, TASK_TYPES, meetsRequirement } from "./tiers";

describe("pricing catalogue", () => {
  it("has unique ids and positive prices with sources", () => {
    expect(new Set(MODELS.map((m) => m.id)).size).toBe(MODELS.length);
    for (const m of MODELS) {
      expect(m.inputUsdPerMillionTokens).toBeGreaterThan(0);
      expect(m.outputUsdPerMillionTokens).toBeGreaterThan(0);
      expect(m.sourceUrl).toMatch(/^https:\/\//);
      expect(["2026-12-16", "2026-12-17"]).toContain(m.retrievedOn);
      for (const v of [m.cacheWriteUsdPerMillionTokens, m.cacheReadUsdPerMillionTokens]) {
        expect(v === null || v > 0).toBe(true);
      }
    }
  });

  it("covers six providers; DeepSeek honestly has no mid tier", () => {
    const providers = [...new Set(MODELS.map((m) => m.provider))];
    expect(providers.sort()).toEqual(["anthropic", "deepseek", "google", "mistral", "openai", "together"]);
    for (const p of providers) {
      const tiers = listByProvider(p).map((m) => m.providerTier).sort();
      if (p === "deepseek") expect(tiers).toEqual(["flagship", "smallest"]);
      else expect(tiers).toEqual(["flagship", "mid", "smallest"]);
    }
    expect(MODELS.length).toBe(17);
  });

  it("maps every model to a quality tier for every task type", () => {
    for (const m of MODELS) {
      for (const t of TASK_TYPES) expect(MODEL_TIERS[m.id][t]).toBeDefined();
    }
    expect(meetsRequirement("openai-gpt-6-luna", "classification-extraction", "good-enough")).toBe(true);
    expect(meetsRequirement("openai-gpt-6-luna", "agentic", "frontier")).toBe(false);
    expect(getModel("deepseek-flash")?.provider).toBe("deepseek");
  });

  it("records long-context bands on the four models that publish them", () => {
    const expected: Record<string, number> = {
      "openai-gpt-6-3-astra": 272_000,
      "openai-gpt-6-2-sol": 272_000,
      "openai-gpt-6-luna": 272_000,
      "anthropic-claude-haiku-5-5": 100_000,
    };
    for (const m of MODELS) {
      const threshold = expected[m.id];
      if (threshold === undefined) {
        expect(m.longContext).toBeUndefined();
        continue;
      }
      expect(m.longContext?.thresholdInputTokens).toBe(threshold);
      expect(m.retrievedOn).toBe("2026-12-17");
      const band = m.longContext;
      if (!band) throw new Error(`missing longContext on ${m.id}`);
      expect(band.inputUsdPerMillionTokens).toBeGreaterThan(0);
      expect(band.outputUsdPerMillionTokens).toBeGreaterThan(0);
      for (const v of [band.cacheWriteUsdPerMillionTokens, band.cacheReadUsdPerMillionTokens]) {
        expect(v === null || v > 0).toBe(true);
      }
      if (band.batch && "discountPct" in band.batch) {
        expect(band.batch.discountPct).toBeGreaterThan(0);
      } else if (band.batch) {
        expect(band.batch.inputUsdPerMillionTokens).toBeGreaterThan(0);
        expect(band.batch.outputUsdPerMillionTokens).toBeGreaterThan(0);
      }
    }
  });
});
