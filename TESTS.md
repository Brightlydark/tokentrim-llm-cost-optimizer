# Tests

Run all: `npm test` (Vitest). Single file: `npx vitest run src/lib/cost/engine.test.ts`
(same pattern for the other files). Type-check: `npm run typecheck`. Lint: `npm run lint`.

27 tests across 3 files. Engine tests run against a small fixture catalogue
injected into the engine, never the real pricing data, so expected values are
hand-calculated in the test comments and stay stable when real prices change.
The only tests that touch real catalogue data are the integrity tests.

## Cost engine (`src/lib/cost/engine.test.ts`, 19 tests)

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

## Workload form validation (`src/lib/validation/workload.test.ts`, 5 tests)

Validates `parseWorkload`, the shared Zod schema used by the form and
`POST /api/workload`: accepts a valid workload; trims the model name; rejects
NaN, negatives, decimals and zero requests; rejects unknown provider/blank
model with per-field errors; allows zero output tokens.

## Pricing catalogue (`src/lib/pricing/models.test.ts`, 3 tests)

Unique model ids; positive input/output prices; every entry has an official
source URL and checked date; cache prices null or positive. Six providers
covered; flagship/mid/smallest per provider, with DeepSeek honestly
flagship/smallest only. Every model mapped to a quality tier for every task
type; requirement-floor checks behave.

## Not yet covered

LLM-output validation tests (schema validation of extracted intake JSON and
the manual-form fallback) arrive with the plain-English intake on Day 4. They
do not exist yet and are not claimed here. The assignment minimum is 8 tests
including 5+ on the cost engine and 2+ on LLM-output validation; the engine
requirement is met, the LLM requirement is Day 4 work.
