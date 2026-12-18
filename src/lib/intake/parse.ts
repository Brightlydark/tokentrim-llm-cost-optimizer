import { z } from "zod";
import { workloadLineSchema } from "@/lib/cost/engine";
import type { WorkloadLineInput } from "@/lib/cost/types";
import { MAX_LINES } from "@/lib/workload-form";

/**
 * Pure parsing/validation of LLM intake output. The model returns text;
 * nothing it says reaches the form (let alone the engine) until it passes
 * the same workload-line schema the manual form uses, including the
 * known-model-id check. Unknown model ids are rejected, never coerced.
 */

/** Hard cap on the plain-English description, enforced client- and server-side. */
export const MAX_DESCRIPTION_CHARS = 4000;

export const INFERRED_FIELD_NAMES = [
  "label",
  "currentModelId",
  "requestsPerMonth",
  "avgInputTokens",
  "avgOutputTokens",
  "taskType",
  "qualityRequirement",
  "repeatedPrefixShare",
  "batchEligibleShare",
] as const;
export type InferredField = (typeof INFERRED_FIELD_NAMES)[number];

export interface ExtractedLine extends WorkloadLineInput {
  /**
   * Fields the model itself declared as guessed/defaulted. This is the
   * model's own claim, not verified provenance — an unmarked field can
   * still be wrong, which is why the UI asks the user to check everything.
   */
  inferredFields: InferredField[];
}

// Same fields as the engine line schema; id is assigned by us, not the LLM.
const extractedLineSchema = workloadLineSchema.extend({
  id: z.string().trim().min(1).optional(),
  // Tighter than the form's 200: an extraction label is a short name, and
  // capping it stops a rambling/hostile model output bloating the form.
  label: z.string().trim().max(80).optional(),
  inferredFields: z.array(z.enum(INFERRED_FIELD_NAMES)).default([]),
});

const intakeOutputSchema = z.object({
  lines: z.array(extractedLineSchema).min(1).max(MAX_LINES),
});

export type IntakeParseResult =
  | { ok: true; lines: ExtractedLine[] }
  | { ok: false; error: string };

/** Strip a markdown code fence if the model wrapped its JSON in one. */
function stripFences(text: string): string {
  const trimmed = text.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/);
  return fenced ? fenced[1].trim() : trimmed;
}

export function parseIntakeResponse(text: string): IntakeParseResult {
  let data: unknown;
  try {
    data = JSON.parse(stripFences(text));
  } catch {
    return { ok: false, error: "The AI returned something that was not valid JSON." };
  }
  // Tolerate a bare array of lines as well as the {"lines": [...]} shape.
  const candidate = Array.isArray(data) ? { lines: data } : data;
  const parsed = intakeOutputSchema.safeParse(candidate);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    const where = first?.path.join(".") || "output";
    return {
      ok: false,
      error: `The AI extraction did not pass validation (${where}: ${first?.message ?? "invalid"}).`,
    };
  }
  const lines = parsed.data.lines.map((line, i) => ({
    ...line,
    id: `line-${i + 1}`,
    inferredFields: [...new Set(line.inferredFields)],
  })) as ExtractedLine[];
  return { ok: true, lines };
}
