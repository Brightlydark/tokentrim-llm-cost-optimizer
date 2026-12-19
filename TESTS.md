# Tests

Run all: `npm test` (Vitest). Single file: `npx vitest run src/lib/cost/engine.test.ts`
(same pattern for the other files). Type-check: `npm run typecheck`. Lint: `npm run lint`.

60 tests across 6 files. Engine tests run against a small fixture catalogue
injected into the engine, never the real pricing data, so expected values are
hand-calculated in the test comments and stay stable when real prices change.
The only tests that touch real catalogue data are the integrity tests.

## Cost engine (`src/lib/cost/engine.test.ts`, 27 tests)

Fixture models (USD per 1M tokens): A frontier (10/30, cache 12.5/1, batch
-50%), B good-enough (2/6, cache 2.5/0.2, batch -50%), C cheapest-that-works
(0.5/1.5, cache 0.625/0.05, batch -50%), D good-enough with no cache and no
batch (1.8/7 — cheaper input than B, pricier output).

1. Current cost from volume x list prices ($2,500 hand-check).
2. Downgrade picks cheapest by the line's token mix: D wins input-heavy, B wins output-heavy.
3. Frontier quality floor blocks downgrade to cheaper good-enough models.
4. Already-optimal line: no downgrade, no negative levers, honest note.
5. Never recommends a more expensive "downgrade".
6. Routing is zero with a note when already at the cheapest tier.
7. Routing is zero with a note when the lower-tier model is not cheaper for the mix.
8. Null cache/batch on the final model: zero saving for that portion, noted, nothing invented (exact segment arithmetic in comments).
9. Cache-read price without a cache-write price: no write cost charged, and the result says so.
10. Caching clamps to zero when cache prices would increase cost.
11. Explicit batch prices apply to the non-cached portion only.
12. **Double-counting proof**: one hand-calculated line through the whole pipeline — current $2,500, downgrade saving $2,000, routing $225, caching $49.479375 (valued at post-downgrade B/C cache prices, asserted below the naive $450 standalone figure on model A), batch $22 on the non-cached portion only, optimised $203.520625. Lever contributions sum to the total saving at full precision and as displayed in rounded cents; committed capacity ($40.704125) is asserted separate from the optimised total and the lever sum.
13. Invariants across varied inputs (shares at 0 and 1, zero requests, zero input/output tokens): optimised between 0 and current, no negative lever, lever sum equals total saving, annual = monthly x 12, committed capacity = 20% of optimised.
14. `meterlineProminent` (> $1,000/month saving) and `lowSavings` (< $50/month) flags, and multi-line totals.
15. Top-3 options: qualifying models only, ordered by line cost, with tiers and trade-off notes.
16. USD formatting: half-up to cents, thousands grouping.
17. Line schema rejects negative counts, shares outside 0..1, unknown model ids and NaN.
18. Line schema accepts boundary values 0 and 1.
19. Engine throws a typed error on invalid input instead of silently coercing.
20. Current model below the quality requirement with pricier qualifying models: flagged `meetsQualityRequirement: false`, all levers zero (even with prefix/batch shares set), optimised = current ($125) with zero savings, and the recommendation is the cheapest qualifying model (B, `recommendedCompliantMonthlyUsd` $500, reason states upgrading costs $375/month more) — never the non-compliant current model. No false "already cheapest" claim; top options still qualifying-only.
21. Current model below the requirement with a cheaper qualifying model: flag false but the switch saving is claimed and the qualifying model is recommended.
22. No supported model meets the requirement: `recommendedModelId` and `recommendedCompliantMonthlyUsd` are null, optimised = current, zero savings, no top options.
23. Long-context band: base rates below and at the threshold, band rates for the whole request above it, with a disclosure note only above.
24. Caching and explicit batch above the threshold are valued at long-context cache/batch rates (hand-calculated).
25. Mixed request lengths, average above the threshold: one averaged line reprices the whole line at band rates (documented single-average-request assumption); the same traffic split into length-band lines prices each band correctly and totals less.
26. `lowSavings` is suppressed when any line is below its quality requirement (non-compliant zero savings is not "already efficient"), while a compliant line with small positive savings still flags it.
27. Mixed request lengths, average below the threshold: one averaged line hides the long request at base rates with no disclosure note; split lines surface it at band rates and total materially more.

## Workload form validation (`src/lib/validation/workload.test.ts`, 5 tests)

Validates `parseWorkload`, the shared Zod schema used by the form and
`POST /api/workload`: accepts a valid workload; trims the model name; rejects
NaN, negatives, decimals and zero requests; rejects unknown provider/blank
model with per-field errors; allows zero output tokens.

## Pricing catalogue (`src/lib/pricing/models.test.ts`, 4 tests)

Unique model ids; positive input/output prices; every entry has an official
source URL and checked date; cache prices null or positive. Six providers
covered; flagship/mid/smallest per provider, with DeepSeek honestly
flagship/smallest only. Every model mapped to a quality tier for every task
type; requirement-floor checks behave. Long-context bands exist on exactly
the four models that publish them (OpenAI trio at 272,000 input tokens,
Claude Haiku 5.5 at 100,000 prompt tokens), with positive band rates and a
2026-12-17 checked date.

## Workload form helpers (`src/lib/workload-form.test.ts`, 9 tests)

The form's pure logic, extracted from the React component so it can be tested
without a DOM: the prefilled example converts and analyses end to end;
percentages convert to 0..1 shares; blank/out-of-range fields produce
per-field errors instead of silent zeroes; boundary percentages 0 and 100 are
accepted; a model from another provider is rejected; every selectable
provider has catalogued models; localStorage serialisation round-trips;
corrupt or stale persisted state falls back safely; duplicate persisted line
ids are renumbered.

## LLM-output validation (`src/lib/intake/parse.test.ts`, 6 tests)

Fixture strings only, no live API: a valid extraction passes with its
inferred-field markers preserved; markdown-fenced JSON and a bare array of
lines are accepted; non-JSON output is rejected; schema-invalid output
(share above 1, unknown task type, missing field, zero lines) is rejected;
an unknown model id is rejected rather than coerced; missing/duplicate
inferred-field markers are normalised. This meets the assignment minimum
of 8 tests including 5+ on the cost engine and 2+ on LLM-output validation.
The manual-form fallback itself is UI behaviour: every intake failure
returns an error message and leaves the form usable (see PROMPTS.md).

## Intake route helpers (`src/lib/intake/route-helpers.test.ts`, 9 tests)

Pure helpers extracted from the route so its branches are testable without
a live API: client-IP extraction trusts only platform-set headers
(`x-vercel-forwarded-for` / `cf-connecting-ip`), never raw
`x-forwarded-for`, with a shared "unknown" fallback; the fixed-window rate
limiter allows, limits and resets per bucket; fetch timeout maps to 504
and other failures to 502; `stop_reason: "max_tokens"` is an explicit
incomplete-output error; empty provider payloads are rejected; the user
description is JSON-encoded so delimiter/injection text cannot break out
of the data block; extracted labels over 80 characters are rejected. The
live Anthropic API path itself is untested until a real key is configured.
