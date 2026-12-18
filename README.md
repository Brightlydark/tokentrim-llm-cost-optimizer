# TokenTrim — LLM Cost Optimizer

TokenTrim is a free web tool for engineers and founders who pay for LLM APIs: describe your workload in plain English or structured form, and get an instant, defensible breakdown of what you spend today, which cheaper models meet your quality needs, and how much prompt caching, batch pricing, routing and committed capacity would save each month and year. Recommendations name the cheapest qualifying model among the models I currently support (17 models across 6 providers), not a claim about every model on the market.

> Status: Round 1 take-home build in progress (6 days, started 15 Dec 2026). Deployed URL, screenshots and demo video land here as they ship.

**Implemented so far:** pricing catalogue (17 models, 6 providers, sourced and dated), per-task quality tiers, the deterministic cost engine with its test suite, the multi-line workload form (add/remove lines, catalogue model selectors, task type and quality requirement per line, state persisted across reloads), the results dashboard (annual savings headline, per-line breakdown with top-3 model comparison, lever contribution chart), and plain-English AI intake (LLM extraction into the form for review, model-declared inferred fields marked, manual-form fallback on any failure; needs `ANTHROPIC_API_KEY`, optional `ANTHROPIC_MODEL`). The intake live API path is untested until a real key is configured, and the hard $5/day spend cap plus durable rate limiter are still to land, so that feature is not fully complete yet.

**Still pending:** live-API verification of AI intake with its $5/day spend cap and durable limiter, lead capture with email and abuse limits, shareable report URL with OG image, and deployment.

## Quick start

```bash
npm install
npm run dev        # http://localhost:3000
npm run lint && npm run typecheck && npm test && npm run build
```

Stack: Next.js + TypeScript + Tailwind. The deterministic cost engine is pure TypeScript in `src/lib/cost/`; an LLM is used only for plain-English intake extraction (`src/lib/intake/`, documented in PROMPTS.md), never for the maths. Without `ANTHROPIC_API_KEY` the intake panel reports it is not configured and the manual form works as normal.

## Decisions

Trade-offs are recorded as they are made; the full list lands with the results page.

1. **Deterministic math, LLM only for intake.** Cost calculation and recommendations are pure code so every number is reproducible and testable; the LLM only turns a plain-English description into structured workload lines, validated against a schema, with a manual-form fallback.
