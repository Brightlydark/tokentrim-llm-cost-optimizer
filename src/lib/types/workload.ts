import type { Workload } from "@/lib/validation/workload";

export const PROVIDERS = ["openai", "anthropic", "google", "mistral", "other"] as const;
export type Provider = (typeof PROVIDERS)[number];

export const PROVIDER_LABELS: Record<Provider, string> = {
  openai: "OpenAI",
  anthropic: "Anthropic",
  google: "Google",
  mistral: "Mistral",
  other: "Other",
};

/** Shape returned by POST /api/workload. Shared so client and server cannot drift. */
export type WorkloadApiResponse =
  | { ok: true; workload: Workload }
  | { ok: false; fieldErrors: Record<string, string> };
