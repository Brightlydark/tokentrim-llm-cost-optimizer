import { describe, expect, it } from "vitest";
import { parseWorkload } from "./workload";

const valid = {
  provider: "openai",
  model: "gpt-4.1",
  inputTokensPerRequest: 2000,
  outputTokensPerRequest: 500,
  requestsPerMonth: 100000,
};

describe("parseWorkload", () => {
  it("accepts a valid workload", () => {
    const r = parseWorkload(valid);
    expect(r.success).toBe(true);
  });

  it("trims the model name and allows a missing description", () => {
    const r = parseWorkload({ ...valid, model: "  gpt-4.1  " });
    expect(r.success && r.data.model).toBe("gpt-4.1");
  });

  it("rejects NaN, negatives, decimals and zero requests", () => {
    expect(parseWorkload({ ...valid, inputTokensPerRequest: NaN }).success).toBe(false);
    expect(parseWorkload({ ...valid, outputTokensPerRequest: -1 }).success).toBe(false);
    expect(parseWorkload({ ...valid, inputTokensPerRequest: 10.5 }).success).toBe(false);
    expect(parseWorkload({ ...valid, requestsPerMonth: 0 }).success).toBe(false);
  });

  it("rejects an unknown provider and blank model, reporting per-field errors", () => {
    const r = parseWorkload({ ...valid, provider: "acme", model: "  " });
    expect(r.success).toBe(false);
    if (!r.success) expect(Object.keys(r.fieldErrors).sort()).toEqual(["model", "provider"]);
  });

  it("allows zero output tokens", () => {
    expect(parseWorkload({ ...valid, outputTokensPerRequest: 0 }).success).toBe(true);
  });
});
