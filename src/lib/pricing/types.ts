import type { Provider } from "@/lib/types/workload";

export type ProviderTier = "flagship" | "mid" | "smallest";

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
  batch:
    | { inputUsdPerMillionTokens: number; outputUsdPerMillionTokens: number }
    | { discountPct: number }
    | null;
  contextWindowTokens: number | null;
  sourceUrl: string;
  retrievedOn: string; // ISO date checked, e.g. 2026-12-16
  notes?: string;
}

export interface PricingCatalogue {
  find(provider: Provider, model: string): ModelPrice | undefined;
  list(): ModelPrice[];
}
