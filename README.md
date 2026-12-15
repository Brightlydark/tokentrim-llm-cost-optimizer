# TokenTrim — LLM Cost Optimizer

TokenTrim is a free web tool for engineers and founders who pay for LLM APIs: describe your workload in plain English or structured form, and get an instant, defensible breakdown of what you spend today, which cheaper models meet your quality needs, and how much prompt caching, batch pricing, routing and committed capacity would save each month and year.

> Status: Round 1 take-home build in progress (6 days, started 15 Dec 2026). Deployed URL, screenshots and demo video land here as they ship.

## Quick start

```bash
npm install
npm run dev        # http://localhost:3000
npm run lint && npm run typecheck && npm test && npm run build
```

Stack: Next.js + TypeScript + Tailwind. Deterministic cost engine in pure TypeScript (not yet implemented); LLM used only for plain-English intake (not yet implemented).

## Decisions

Trade-offs are recorded as they are made; the full list lands with the results page.

1. **Deterministic math, LLM only for intake.** Cost calculation and recommendations are pure code so every number is reproducible and testable; the LLM only turns a plain-English description into structured workload lines, validated against a schema, with a manual-form fallback.
