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
