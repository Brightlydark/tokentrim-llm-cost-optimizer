import { describe, expect, it } from "vitest";
import { parseIntakeResponse } from "./parse";

const validLine = {
  label: "Support chat",
  currentModelId: "anthropic-claude-fable-5-2",
  requestsPerMonth: 200000,
  avgInputTokens: 3000,
  avgOutputTokens: 600,
  taskType: "rag-qa",
  qualityRequirement: "good-enough",
  repeatedPrefixShare: 0.6,
  batchEligibleShare: 0,
  inferredFields: ["avgOutputTokens", "repeatedPrefixShare"],
};

describe("parseIntakeResponse (LLM-output validation)", () => {
  it("accepts a valid extraction and preserves inferred-field markers", () => {
    const result = parseIntakeResponse(JSON.stringify({ lines: [validLine] }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.lines).toHaveLength(1);
    expect(result.lines[0].id).toBe("line-1");
    expect(result.lines[0].currentModelId).toBe("anthropic-claude-fable-5-2");
    expect(result.lines[0].inferredFields).toEqual(["avgOutputTokens", "repeatedPrefixShare"]);
  });

  it("accepts markdown-fenced JSON and a bare array of lines", () => {
    const fenced = "```json\n" + JSON.stringify({ lines: [validLine] }) + "\n```";
    expect(parseIntakeResponse(fenced).ok).toBe(true);
    expect(parseIntakeResponse(JSON.stringify([validLine])).ok).toBe(true);
  });

  it("rejects output that is not JSON at all", () => {
    const result = parseIntakeResponse("Sure! Your workload costs about $500/month.");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/not valid JSON/);
  });

  it("rejects schema-invalid output (share above 1, bad task type, missing fields)", () => {
    const badShare = { ...validLine, repeatedPrefixShare: 60 };
    expect(parseIntakeResponse(JSON.stringify({ lines: [badShare] })).ok).toBe(false);
    const badTask = { ...validLine, taskType: "poetry" };
    expect(parseIntakeResponse(JSON.stringify({ lines: [badTask] })).ok).toBe(false);
    const missing = { ...validLine } as Record<string, unknown>;
    delete missing.requestsPerMonth;
    expect(parseIntakeResponse(JSON.stringify({ lines: [missing] })).ok).toBe(false);
    expect(parseIntakeResponse(JSON.stringify({ lines: [] })).ok).toBe(false);
  });

  it("rejects an unknown model id instead of coercing it", () => {
    const unknown = { ...validLine, currentModelId: "gpt-99-ultra" };
    const result = parseIntakeResponse(JSON.stringify({ lines: [unknown] }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/Unknown model id/);
  });

  it("defaults inferredFields to empty and de-duplicates markers", () => {
    const noMarkers = { ...validLine } as Record<string, unknown>;
    delete noMarkers.inferredFields;
    const a = parseIntakeResponse(JSON.stringify({ lines: [noMarkers] }));
    expect(a.ok && a.lines[0].inferredFields).toEqual([]);
    const dup = { ...validLine, inferredFields: ["label", "label"] };
    const b = parseIntakeResponse(JSON.stringify({ lines: [dup] }));
    expect(b.ok && b.lines[0].inferredFields).toEqual(["label"]);
  });
});
