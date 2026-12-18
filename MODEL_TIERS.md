# Model Tiers

These tiers are heuristic quality assumptions, not verified guarantees: I use them to constrain recommendations, and a recommendation is only ever the cheapest qualifying model among the supported models under these assumptions.

Quality is judged per task type, not globally. Task types: chat, classification/extraction, summarisation, code generation, RAG/Q&A, agentic/multi-step. Quality tiers, highest first: **frontier** (must stay frontier), **good-enough**, **cheapest-that-works**. A model meets a requirement when its tier for that task is at or above the requirement — the requirement is a floor, so the engine can downgrade only to models that clear it.

## How placements were made

Placements follow each provider's own positioning of its current flagship/mid/smallest ladder on its official pricing and model pages (sources in PRICING_SOURCES.md, checked 2026-12-16): flagship models are frontier for every task; mid models are good-enough generally and frontier for classification/extraction and summarisation; smallest models are cheapest-that-works generally and good-enough for classification/extraction. Classification/extraction is treated as more permissive because it is a constrained, verifiable task where small models are explicitly positioned by providers (for example Anthropic positions Haiku 5.5 for classification, extraction and routing); agentic work is treated as least permissive because errors compound across steps.

**Judgement call, stated plainly:** these placements are provider-positioning judgements, not benchmark measurements. No benchmark score is cited anywhere in this file, because I did not verify one at its source for every model x task pair, and inventing scores would be worse than admitting the judgement. The tier table in `src/lib/pricing/tiers.ts` is the single place to change a placement when better evidence arrives, and the results page will show the tier behind every recommendation so users can challenge it.

DeepSeek has no mid model (only two current models listed), so its ladder is flagship/smallest. The open-weight slot is Together serverless (Muse Spark Open / Muse Glimmer 30B / Qwen3.5 9B) because Llama is no longer priced per-token on Groq or Together as of 2026-12-16.

## Placement table

| Model | Provider tier | Chat | Classification/extraction | Summarisation | Code generation | RAG/Q&A | Agentic |
|---|---|---|---|---|---|---|---|
| GPT-6.3 Astra | flagship | frontier | frontier | frontier | frontier | frontier | frontier |
| GPT-6.2 Sol | mid | good-enough | frontier | frontier | good-enough | good-enough | good-enough |
| GPT-6 Luna | smallest | cheapest-that-works | good-enough | cheapest-that-works | cheapest-that-works | cheapest-that-works | cheapest-that-works |
| Claude Fable 5.2 | flagship | frontier | frontier | frontier | frontier | frontier | frontier |
| Claude Sonnet 5.5 | mid | good-enough | frontier | frontier | good-enough | good-enough | good-enough |
| Claude Haiku 5.5 | smallest | cheapest-that-works | good-enough | cheapest-that-works | cheapest-that-works | cheapest-that-works | cheapest-that-works |
| Gemini 4 Carbon | flagship | frontier | frontier | frontier | frontier | frontier | frontier |
| Gemini 4 Neon | mid | good-enough | frontier | frontier | good-enough | good-enough | good-enough |
| Gemini 4 Hydrogen | smallest | cheapest-that-works | good-enough | cheapest-that-works | cheapest-that-works | cheapest-that-works | cheapest-that-works |
| Mistral Large 4 | flagship | frontier | frontier | frontier | frontier | frontier | frontier |
| Mistral Small 4 | mid | good-enough | frontier | frontier | good-enough | good-enough | good-enough |
| Ministral 3 (3B) | smallest | cheapest-that-works | good-enough | cheapest-that-works | cheapest-that-works | cheapest-that-works | cheapest-that-works |
| DeepSeek V4 Pro | flagship | frontier | frontier | frontier | frontier | frontier | frontier |
| DeepSeek Flash | smallest | cheapest-that-works | good-enough | cheapest-that-works | cheapest-that-works | cheapest-that-works | cheapest-that-works |
| Muse Spark Open 816B A42B (Together) | flagship | frontier | frontier | frontier | frontier | frontier | frontier |
| Muse Glimmer 30B (Together) | mid | good-enough | frontier | frontier | good-enough | good-enough | good-enough |
| Qwen3.5 9B (Together) | smallest | cheapest-that-works | good-enough | cheapest-that-works | cheapest-that-works | cheapest-that-works | cheapest-that-works |

Sanity check: no provider's smallest model outranks its flagship on any task. Sources per placement: the provider's official pricing/model pages listed in PRICING_SOURCES.md (checked 2026-12-16), used for ladder positioning as described above.
