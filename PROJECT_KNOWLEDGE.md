# TokenTrim — Project Knowledge

Ayush's personal technical reference. Updated as implementation lands; planned items are marked as planned.

## What exists today (Day 1, verified)
- Next.js 16 + React 19 + TypeScript + Tailwind 4 app. Routes: `/` landing, `/analyze` workload form, `POST /api/workload` validation endpoint.
- Shared Zod schema (`src/lib/validation/workload.ts`): provider enum, model name, input/output tokens per request, requests per month, optional description. `parseWorkload` returns data or first error per field. Client and server import the same schema so they cannot drift.
- API contract (`src/lib/types/workload.ts`): `{ ok: true, workload }` or `{ ok: false, fieldErrors }`; 400 for malformed JSON, 422 for validation failure.
- Pricing and cost modules are interfaces only (`src/lib/pricing/types.ts`, `src/lib/cost/types.ts`): every price must carry source URL + retrieval date; cost output is an estimate with stated assumptions. No prices or savings are computed yet.
- `src/lib` has no React/Next imports, keeping the future engine pure and unit-testable.

## Known gaps (next work)
Single workload line; no form persistence; providers missing DeepSeek + open-weight host; free-text model until catalogue selectors; no task-type, quality, repeated-prefix or batch-eligibility fields yet.

## Locked design decisions
- LLM only for plain-English intake; all maths deterministic.
- Lever pipeline order: downgrade, routing, caching, batch, with sequential marginal attribution to prevent double-counting; committed capacity (flat 20%) reported separately.
- Money in USD, full precision internally, rounding only at presentation.
- Claude usage is budgeted: one bounded brief per session, handoff notes maintained, essentials before polish.
