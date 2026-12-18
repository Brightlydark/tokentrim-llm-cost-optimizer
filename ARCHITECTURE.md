# Architecture

## Stack choice

Next.js + TypeScript. Reasons: one codebase for the marketing/results pages and the serverless API routes (LLM intake, lead capture, report storage), first-class Open Graph image generation for shareable report URLs, and TypeScript so the cost engine's money math is typed and testable. Tailwind for styling speed without a dashboard template.

## System diagram (target architecture)

This is the target architecture for the finished tool. Implemented today:
the manual workload form and its validation, the pricing catalogue and
quality tiers, and the deterministic cost engine. Still planned: plain-English
intake, results dashboard, email capture, report storage, and shareable
report URLs.

```mermaid
flowchart LR
  A[Visitor] --> B[Plain-English intake]
  A --> C[Manual workload form]
  B --> D[LLM extraction + schema validation]
  D -->|invalid / timeout| C
  D --> E[Review extracted lines]
  C --> E
  E --> F[Deterministic cost engine]
  F --> G[Results page + lever chart]
  G --> H[Email capture]
  H --> I[(Report storage)]
  I --> J[Transactional email with report link]
  G --> K[Shareable public URL + OG image]
```

## Data flow

Plain-English description -> LLM structured output -> schema validation in code -> user reviews/edits inferred fields -> deterministic engine (current cost, downgrade, caching, batch, routing, committed capacity, applied in a fixed order to avoid double-counting) -> results -> optional email capture -> stored report -> public share URL with email/company stripped.

## Keeping LLM cost and latency bounded

LLM is used only for intake extraction, never for math. Rate limiting per IP, maximum input length, and a hard daily spend cap on the API key; when the cap is hit, intake falls back to the manual form with a clear message. The tool must work with the AI turned off.

## Handling 10,000 reports a day

Stateless API routes scale horizontally; report storage moves to indexed Postgres with the public report rendered from a cached snapshot; OG images generated once and CDN-cached; LLM intake stays the bottleneck, so extraction results are cached by input hash and the daily cap becomes a per-IP fair-use queue.

## Code layout (initial Day 1 structure, historical)

```
src/app/                 Routes. page.tsx = landing, analyze/ = workload form, api/workload/ = validation endpoint
src/components/layout/   Header and footer shared by all pages
src/components/landing/  Landing page sections
src/components/ui/       Small reusable primitives (ButtonLink, Field)
src/components/workload/ Client-side workload form
src/lib/types/           Shared constants and API response types
src/lib/validation/      Zod schema + parseWorkload (used by both client and server)
src/lib/pricing/         Interfaces only; catalogue arrives Day 2 with sourced, dated prices
src/lib/cost/            Interfaces only; pure cost engine arrives Day 2
```

Rule: `src/lib` has no React or Next imports, so the engine stays pure and unit-testable.

## Current implementation map (Day 3)

```
src/app/                 Routes. page.tsx = landing, analyze/ = workload form, api/workload/ = validation endpoint
src/components/          Layout, landing sections, UI primitives, workload form
src/lib/types/           Shared constants and API response types
src/lib/validation/      Zod schema + parseWorkload (client and server)
src/lib/pricing/         Implemented: 17-model catalogue with sourced, dated prices
                         (incl. long-context bands) and per-task quality tiers
src/lib/cost/            Implemented: pure deterministic cost engine + tests
```

Not yet built: plain-English intake, results dashboard, lead capture/email,
report storage and shareable URLs.

## Cost engine (Day 3)

The engine in `src/lib/cost/` is pure deterministic TypeScript: no LLM, no
I/O, no clock, no randomness. I keep the LLM strictly for intake extraction;
every number in a report comes from this code and the dated pricing catalogue
in `src/lib/pricing/`, so a reviewer can reproduce any figure by hand.

Levers are applied in one fixed order — current cost, downgrade, routing,
caching, batch — and each lever's saving is measured against the cost left
after the previous levers. I chose sequential marginal attribution because
the levers interact: if I valued caching at the original model's cache
prices and also claimed the downgrade, I would count the same tokens twice.
In this order, caching is valued at the final models' cache prices, and
batch is applied only to the non-cached portion, because I do not want to
assume batch and cache discounts stack on the same tokens. Lever
contributions therefore sum exactly to the total saving; when I round them
to cents for display, any residue goes on the largest lever so the displayed
numbers still add up. A lever that cannot help contributes exactly zero with
a note explaining why — savings are never negative and never invented.

Downgrade picks the cheapest model for the line's actual input/output token
mix whose quality tier for the task meets the user's requirement (the
requirement is a floor). Routing then sends an assumed "easy" share of
requests to the cheapest model one tier below the requirement, but only when
the post-downgrade model sits above the cheapest tier and the routing target
is genuinely cheaper for that mix. My easy-share assumptions are explicit
constants in the engine: classification/extraction 70%, summarisation 60%,
RAG/Q&A 50%, chat 40%, code generation 30%, agentic 20%. They are judgement
calls — constrained, verifiable tasks route most; open-ended multi-step work
routes least — and the report states the assumption wherever routing is
claimed, so a customer can challenge it.

Caching prices the repeated-prefix share of input at each final model's
cache-read price, weighted across the routing split. I also charge cache
writes: one unique prefix refreshed daily, 30 writes a month of the
per-request prefix size at the cache-write price. It is small, but leaving
it out would overstate the saving. Where a provider publishes no cache
pricing, that portion gets no caching saving and the report says caching is
unavailable for that model; where it publishes a cache-read price but no
write price, I charge no write cost and say so. The same honesty rule
applies to batch: no published batch pricing means no batch saving.

Committed capacity is an illustrative flat 20% scenario off the optimised
monthly spend, subject to eligibility and negotiated terms — not a
guaranteed offer. It is reported separately as additional upside ("with
Meterline committed capacity"), deliberately not inside the optimised total,
the lever chart or the lever sum, and the 20% assumption is stated wherever
the number appears.

Two correctness rules sit underneath the pipeline. First, long-context
price bands: where a provider publishes one (the three OpenAI models above
272,000 input tokens, Claude Haiku 5.5 above 100,000 prompt tokens), the
band rates replace the base rates for the whole request when the line's
average input exceeds the threshold — at the threshold, base rates apply —
and the report says so.

**Average-request assumption (important):** each workload line models a
single average request — average input/output tokens per request — not a
distribution of request lengths. The long-context decision therefore uses
that average. For mixed traffic straddling a threshold this can misprice
in either direction: an average above the threshold reprices short
requests that never crossed it, and an average below it hides the long
requests that did. The form and the results page both disclose this, and
the supported remedy is to split mixed traffic into separate lines, one
per request-length band, so each band is priced against the threshold on
its own average. Tests pin both directions of this behaviour.

Second, the quality floor applies to the baseline too, and the engine's
output contract keeps three numbers distinct. `recommendedModelId` is
always the cheapest model meeting the user's quality requirement (null
when no supported model meets it) — it is never the current model when
that model sits below the requirement. `recommendedCompliantMonthlyUsd`
is what that compliant recommendation costs at list prices, which can be
more than the current spend. `optimisedMonthlyUsd` is the cost after
claimed lever savings and is never above the current cost, so savings are
never negative. If the current model is below the requirement and no
cheaper qualifying model exists, I claim no lever savings at all against
that non-compliant baseline: optimised stays at the current cost, savings
stay zero, and the report shows the compliant upgrade and what it costs
extra instead of dressing the current model up as the recommendation. If
a qualifying model is cheaper, the switch saving is real and is claimed.

Money is USD at full precision internally; rounding (half-up to cents)
happens only for display, and annual figures are the unrounded monthly
figure times 12. The catalogue and quality tiers are injected into the
engine, which is how the tests substitute a small fixture catalogue with
hand-calculated expected values, including a proof that the levers do not
double-count.
