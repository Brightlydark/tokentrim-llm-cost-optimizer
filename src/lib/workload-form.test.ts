import { describe, expect, it } from "vitest";
import { analyseWorkload } from "@/lib/cost/engine";
import {
  defaultLine,
  deserializeLines,
  exampleLines,
  modelsForProvider,
  serializeLines,
  toEngineLine,
  validateLines,
} from "@/lib/workload-form";

describe("workload form helpers", () => {
  it("example lines convert and analyse to a real report", () => {
    const { engineLines, errorsByLineId } = validateLines(exampleLines());
    expect(errorsByLineId).toEqual({});
    expect(engineLines).toHaveLength(2);
    const report = analyseWorkload(engineLines);
    expect(report.currentMonthlyUsd).toBeGreaterThan(0);
    expect(report.optimisedMonthlyUsd).toBeLessThanOrEqual(report.currentMonthlyUsd);
    expect(report.lines).toHaveLength(2);
  });

  it("percentages convert to 0..1 shares", () => {
    const line = { ...defaultLine("x"), repeatedPrefixPct: "60", batchEligiblePct: "12.5" };
    const result = toEngineLine(line);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.line.repeatedPrefixShare).toBe(0.6);
      expect(result.line.batchEligibleShare).toBe(0.125);
    }
  });

  it("blank and out-of-range fields produce per-field errors, never silent zeroes", () => {
    const line = {
      ...defaultLine("x"),
      requestsPerMonth: "",
      avgInputTokens: "0",
      avgOutputTokens: "-5",
      repeatedPrefixPct: "101",
      batchEligiblePct: "abc",
    };
    const result = toEngineLine(line);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(Object.keys(result.errors).sort()).toEqual([
        "avgInputTokens",
        "avgOutputTokens",
        "batchEligiblePct",
        "repeatedPrefixPct",
        "requestsPerMonth",
      ]);
    }
  });

  it("boundary percentages 0 and 100 are accepted", () => {
    const line = { ...defaultLine("x"), repeatedPrefixPct: "0", batchEligiblePct: "100" };
    expect(toEngineLine(line).ok).toBe(true);
  });

  it("a model from another provider is rejected", () => {
    const line = { ...defaultLine("x"), provider: "mistral" as const };
    const result = toEngineLine(line);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.modelId).toBeTruthy();
  });

  it("every form provider has catalogued models to select", () => {
    for (const provider of ["openai", "anthropic", "google", "mistral", "deepseek", "together"] as const) {
      expect(modelsForProvider(provider).length).toBeGreaterThan(0);
    }
  });

  it("serialisation round-trips through localStorage format", () => {
    const lines = exampleLines();
    expect(deserializeLines(serializeLines(lines))).toEqual(lines);
  });

  it("corrupt or stale persisted state falls back safely", () => {
    expect(deserializeLines(null)).toBeNull();
    expect(deserializeLines("not json")).toBeNull();
    expect(deserializeLines(JSON.stringify({ version: 99, lines: [] }))).toBeNull();
    const stale = deserializeLines(
      JSON.stringify({
        version: 1,
        lines: [{ id: "a", provider: "nope", modelId: "gone", taskType: "nope" }],
      }),
    );
    expect(stale).toHaveLength(1);
    expect(stale?.[0].provider).toBe("openai");
    expect(modelsForProvider("openai").some((m) => m.id === stale?.[0].modelId)).toBe(true);
  });

  it("duplicate persisted ids are renumbered", () => {
    const raw = serializeLines([defaultLine("dup"), defaultLine("dup")]);
    const restored = deserializeLines(raw);
    expect(restored?.map((l) => l.id)).toEqual(["dup", "line-2-restored"]);
  });
});
