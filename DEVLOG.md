# Devlog

My running technical notes during the build. BUILD_LOG.md is the daily summary; this file holds the detail behind it.

## 2026-12-15
- I read the brief end to end. Scoring shape noted: entrepreneurial thinking 25, engineering 15, thinking 15, programming 15, AI judgment 10, cost engine 10, discipline 10.
- I named the product TokenTrim. Stack: Next.js + TypeScript; deterministic cost engine; LLM only for plain-English intake with schema validation and manual fallback.
- Submission form lists DEVLOG.md in addition to the PDF's required files — I added it so the repo root matches the form checklist exactly.

## Day 1 implementation (code)
- Next.js 16 + TypeScript + Tailwind 4 scaffolded; landing page at `/`, workload form at `/analyze`, `POST /api/workload` validates with Zod (shared schema client + server).
- Pricing/cost modules are interfaces only; no prices or savings are computed anywhere yet.
- Dropped scaffold's turbopack Tailwind loader for the standard `@tailwindcss/postcss` plugin; pinned `@types/node@22` to satisfy vitest peer deps. System font stack (no Google Fonts network dependency).
- Verified: typecheck, lint, 5 unit tests, production build, curl smoke test of pages and API.

## Day 1 integration verification
- I integrated the AI-generated foundation commit (235303f, parent = my Day 1 head) on a separate branch after inspecting the archive in isolation first: no non-sample git hooks, no install scripts in package.json, standard dependencies only, documentation changes additive.
- I independently verified everything before merging: npm ci, ESLint, tsc --noEmit, 5/5 Vitest tests, production build (routes /, /analyze, /api/workload), and live behaviour — GET / and /analyze 200, valid POST 200, invalid POST 422 with per-field errors, malformed JSON 400.
- Known gaps carried forward: form is single workload line, no persistence across reloads, providers list lacks DeepSeek and an open-weight host, model is free text until the catalogue lands, no task-type/quality/prefix/batch fields yet.

## 2026-12-16 — pricing catalogue
- Extended the shared Provider type with deepseek and together; extended ModelPrice with cache-write/read, batch (explicit prices or discount %), context window, source URL and checked date. Unoffered features are null.
- 17 models catalogued. DeepSeek has no mid tier; Together open-weight ladder substitutes for Llama, which is no longer per-token priced on Groq/Together.
- OpenAI background/batch is 30% below Standard (2h) and 40% below (8h) — recorded 30% conservatively. Cache-write records the shortest TTL where two are priced.
- PRICING_SOURCES.md generated from the catalogue data; MODEL_TIERS.md placements are provider-positioning judgements, flagged as such, no invented benchmark scores.
- Verified: typecheck, lint, 8/8 tests, production build.

## 2026-12-17 — deterministic cost engine
- Implemented the pure cost engine in `src/lib/cost/`: fixed lever pipeline current -> downgrade -> routing -> caching -> batch, each saving measured against the cost after the previous levers (sequential marginal attribution), so caching is valued at the final routed models' cache prices and batch applies only to the non-cached portion. Committed capacity is an illustrative 20% scenario reported separately, never inside the optimised total or lever sum.
- Hand-calculated double-counting proof: $2,500 current -> $203.520625 optimised, levers $2,000 downgrade + $225 routing + $49.479375 caching + $22 batch, asserted at full precision and as rounded display cents.
- I had the pushed work reviewed independently the same evening. The review caught three things I then fixed: the README still said the engine was not implemented; the engine could claim routing/caching/batch savings against a current model that sits below the user's quality requirement; and long-context price bands were recorded in catalogue notes but never applied.
- Quality-floor fix: a line whose current model is below the requirement is flagged (`meetsQualityRequirement: false`). If a cheaper qualifying supported model exists, the switch saving is claimed; if not, no lever savings are claimed against the non-compliant baseline and the result names the cheapest qualifying model and its monthly cost.
- Long-context pricing: optional `longContext` band on a model, applied to the whole request when average input tokens exceed the threshold (base rates at the threshold). Bands added for GPT-6.3 Astra, GPT-6.2 Sol and GPT-6 Luna (above 272,000 input tokens) and Claude Haiku 5.5 (above 100,000 prompt tokens), rates rechecked against official pages on 2026-12-17. Effective rates feed current cost, downgrade choice, routing, caching, batch and top options; the report notes when band rates were applied.
- Verified: typecheck, lint, 32/32 tests (23 engine, 5 validation, 4 catalogue), production build.

## 2026-12-18 — form, dashboard, AI intake
- Multi-line workload form (max 20 lines): catalogue provider/model selectors with prices, task type, quality requirement, repeated-prefix and batch shares, inline errors, localStorage persistence with safe fallback on corrupt state, editable example lines prefilled.
- Results dashboard: annual savings headline, custom SVG lever chart (downgrade/routing/caching/batch), per-line current -> recommended -> savings with engine reasons, top-3 comparison, committed capacity separate at a stated 20% assumption, Meterline block above $1,000/month savings, honest low-savings copy below $50/month with email capture honestly disabled until the backend exists.
- Independent pre-push review caught two majors, fixed before pushing: recommendedModelId could present a below-quality-floor current model as the recommendation (now always the cheapest quality-qualifying model or null, compliant cost separate, optimised never above current, savings never negative), and long-context bands keyed on average input tokens (average-request assumption now documented prominently in ARCHITECTURE.md, PRICING_SOURCES.md and the UI, with mixed-workload tests).
- Plain-English intake: POST /api/intake, extraction-only LLM with a closed catalogue model list, Zod validation (unknown model ids rejected, never coerced), inferred fields marked until edited, analysis never auto-runs. Review caught prompt-delimiter injection (description now JSON-encoded as untrusted data) and spoofable x-forwarded-for rate limiting (trusted platform headers only, shared unknown bucket documented). Failure modes return clear errors and the manual form always works.
- Honest status: intake is fixture-tested (60/60 tests total) but not live-tested; durable rate limiter and hard $5/day spend cap are Day 5, and the route must not be exposed publicly before then.
- Verified: typecheck, lint, 60/60 tests, production build.
