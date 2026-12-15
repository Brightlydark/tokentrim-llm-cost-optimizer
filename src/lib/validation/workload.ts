import { z } from "zod";
import { PROVIDERS } from "@/lib/types/workload";

const wholeNumber = (label: string) =>
  z.number({ error: `Enter a number for ${label}` }).int("Must be a whole number");

export const workloadSchema = z.object({
  provider: z.enum(PROVIDERS, { error: "Choose a provider" }),
  model: z.string().trim().min(1, "Enter the model name").max(100, "Model name is too long"),
  inputTokensPerRequest: wholeNumber("input tokens").min(1, "Must be at least 1").max(10_000_000, "Value is unrealistically large"),
  outputTokensPerRequest: wholeNumber("output tokens").min(0, "Cannot be negative").max(10_000_000, "Value is unrealistically large"),
  requestsPerMonth: wholeNumber("monthly requests").min(1, "Must be at least 1").max(10_000_000_000, "Value is unrealistically large"),
  taskDescription: z.string().trim().max(1000, "Keep the description under 1000 characters").optional(),
});

export type Workload = z.infer<typeof workloadSchema>;

export type ParseResult =
  | { success: true; data: Workload }
  | { success: false; fieldErrors: Record<string, string> };

/** Validate untrusted input. Returns the first error message per field. */
export function parseWorkload(input: unknown): ParseResult {
  const result = workloadSchema.safeParse(input);
  if (result.success) return { success: true, data: result.data };
  const fieldErrors: Record<string, string> = {};
  for (const issue of result.error.issues) {
    const key = String(issue.path[0] ?? "form");
    if (!(key in fieldErrors)) fieldErrors[key] = issue.message;
  }
  return { success: false, fieldErrors };
}
