import type { Provider } from "@/lib/types/workload";

/** One priced model. Every entry must carry its source and retrieval date (never invented). */
export interface ModelPrice {
  provider: Provider;
  model: string;
  inputUsdPerMillionTokens: number;
  outputUsdPerMillionTokens: number;
  sourceUrl: string;
  retrievedOn: string; // ISO date, e.g. 2026-12-16
}

export interface PricingCatalogue {
  find(provider: Provider, model: string): ModelPrice | undefined;
  list(): ModelPrice[];
}
// Day 2: implement a catalogue backed by verified data and PRICING_SOURCES.md.
