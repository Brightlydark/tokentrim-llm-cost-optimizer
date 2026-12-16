# Tests

Run all: `npm test` (Vitest). Single file: `npx vitest run src/lib/validation/workload.test.ts`.

## Current tests (5)
File: `src/lib/validation/workload.test.ts` — validates `parseWorkload`, the shared Zod schema used by both the form and `POST /api/workload`:
1. Accepts a valid workload.
2. Trims the model name and allows a missing description.
3. Rejects NaN, negatives, decimals and zero requests.
4. Rejects an unknown provider and blank model, reporting per-field errors.
5. Allows zero output tokens.

## Planned (assignment minimum: 8, incl. 5+ cost engine and 2+ LLM-output validation)
- Cost engine tests with a fixture catalogue, including a hand-calculated proof that optimisation levers are not double-counted (Day 2-3).
- LLM intake schema-validation and fallback tests (Day 4).

## Pricing catalogue tests (`src/lib/pricing/models.test.ts`, added Day 2)
- Unique model ids; positive input/output prices; every entry has an official source URL and checked date; cache prices null or positive.
- Six providers covered; flagship/mid/smallest per provider, with DeepSeek honestly flagship/smallest only (no mid model exists).
- Every model mapped to a quality tier for every task type; requirement-floor checks behave.
