import type { Provider } from "@/lib/types/workload";

export type ProviderTier = "flagship" | "mid" | "smallest";

/** Batch pricing: explicit per-token rates, a discount off list, or null
 *  when the provider offers no batch discount at a stated rate. */
export type BatchPricing =
  | { inputUsdPerMillionTokens: number; outputUsdPerMillionTokens: number }
  | { discountPct: number }
  | null;

/**
 * Long-context pricing band. When a request's average input tokens exceed
 * the threshold (strictly greater; at the threshold base rates apply), these
 * rates replace the base rates for the whole request, not just the excess.
 */
export interface LongContextPricing {
  thresholdInputTokens: number;
  inputUsdPerMillionTokens: number;
  outputUsdPerMillionTokens: number;
  cacheWriteUsdPerMillionTokens: number | null;
  cacheReadUsdPerMillionTokens: number | null;
  batch: BatchPricing;
}

/**
 * One priced model. Every entry must carry its official source and the date
 * it was checked (never invented). Unoffered features are null: the cost
 * engine treats null as "lever unavailable" and says so honestly.
 * Cache-write, where a provider prices two TTLs, records the shortest TTL;
 * the longer TTL price is in notes.
 */
export interface ModelPrice {
  id: string;
  provider: Provider;
  providerModelId: string;
  displayName: string;
  providerTier: ProviderTier;
  inputUsdPerMillionTokens: number;
  outputUsdPerMillionTokens: number;
  cacheWriteUsdPerMillionTokens: number | null;
  cacheReadUsdPerMillionTokens: number | null;
  batch: BatchPricing;
  /** Present only where the provider publishes a long-context price band. */
  longContext?: LongContextPricing;
  contextWindowTokens: number | null;
  sourceUrl: string;
  retrievedOn: string; // ISO date checked, e.g. 2026-12-16
  notes?: string;
}

export interface PricingCatalogue {
  find(provider: Provider, model: string): ModelPrice | undefined;
  list(): ModelPrice[];
}
