# Pricing Sources

Every price the cost engine uses, grouped by provider. All prices are USD per 1M tokens at the standard/base tier, checked against the provider's official pricing page on 2026-12-16. This file was generated from the same data as `src/lib/pricing/models.ts` so the two agree exactly. A feature a provider does not offer at a stated rate is recorded as not offered (null in code), never assumed.

Two honest exceptions to a clean 6 x 3 ladder: DeepSeek lists only two current models, so it has no mid tier; and Llama is no longer priced per-token on Groq or Together (checked 2026-12-16), so the open-weight slot uses current Together serverless open-weight models instead.

## OpenAI

- **GPT-6.3 Astra** (`gpt-6.3-astra`, flagship): input $8 / output $40 per 1M tokens; cache write $10; cache read $0.4; batch 30% discount; context not stated on pricing page — https://developers.openai.com/api/docs/pricing — checked 2026-12-16. Standard short-context (<=272K input). Cache write shown is 30m TTL; 12h write $20. Background/batch 30% below Standard (2h window), 40% below (8h). Long context >272K costs more.
- **GPT-6.2 Sol** (`gpt-6.2-sol`, mid): input $2 / output $10 per 1M tokens; cache write $2.5; cache read $0.1; batch 30% discount; context not stated on pricing page — https://developers.openai.com/api/docs/pricing — checked 2026-12-16. Standard short-context. Cache write 30m TTL; 12h write $5. Background/batch 30% below Standard (2h), 40% below (8h).
- **GPT-6 Luna** (`gpt-6-luna`, smallest): input $0.1 / output $0.5 per 1M tokens; cache write $0.125; cache read $0.01; batch 30% discount; context not stated on pricing page — https://developers.openai.com/api/docs/pricing — checked 2026-12-16. Standard short-context. Cache write 30m TTL; 12h write $0.25. Background/batch 30% below Standard (2h), 40% below (8h).

## Anthropic

- **Claude Fable 5.2** (`claude-fable-5-2`, flagship): input $8 / output $40 per 1M tokens; cache write $10; cache read $0.2; batch input $4 / output $20; context not stated on pricing page — https://platform.claude.com/docs/en/about-claude/pricing — checked 2026-12-16. Cache write shown is 5-minute TTL (1.25x input); 1-hour write $16. Batch API 50% discount.
- **Claude Sonnet 5.5** (`claude-sonnet-5-5`, mid): input $2 / output $10 per 1M tokens; cache write $2.5; cache read $0.1; batch input $1 / output $5; context not stated on pricing page — https://platform.claude.com/docs/en/about-claude/pricing — checked 2026-12-16. Cache write 5-minute TTL; 1-hour write $4. Batch API 50% discount. Claude Opus 5.5 ($4/$20) sits between flagship and mid and is not catalogued.
- **Claude Haiku 5.5** (`claude-haiku-5-5`, smallest): input $0.1 / output $0.5 per 1M tokens; cache write $0.125; cache read $0.01; batch input $0.05 / output $0.25; context not stated on pricing page — https://platform.claude.com/docs/en/about-claude/pricing — checked 2026-12-16. Prices for prompts up to 100,000 tokens; over 100K input $0.50/output $2.50. Cache write 5-minute TTL; 1-hour write $0.20.

## Google Gemini

- **Gemini 4 Carbon** (`gemini-4-carbon`, flagship): input $4 / output $20 per 1M tokens; cache write not offered at a stated rate; cache read $0.2; batch input $2 / output $10; context 1,048,576 tokens — https://ai.google.dev/gemini-api/docs/pricing — checked 2026-12-16. Paid tier, Standard. Implicit caching only; no cache-write price today (from 12 Jan 2027 cache writes 1.25x input). Batch 50% reduction.
- **Gemini 4 Neon** (`gemini-4-neon`, mid): input $3 / output $15 per 1M tokens; cache write not offered at a stated rate; cache read $0.15; batch input $1.5 / output $7.5; context 1,000,000 tokens — https://ai.google.dev/gemini-api/docs/pricing — checked 2026-12-16. Paid tier, Standard. Implicit caching only; cache-write not priced today.
- **Gemini 4 Hydrogen** (`gemini-4-hydrogen`, smallest): input $1.5 / output $7.5 per 1M tokens; cache write not offered at a stated rate; cache read $0.075; batch input $0.75 / output $3.75; context 1,000,000 tokens — https://ai.google.dev/gemini-api/docs/pricing — checked 2026-12-16. Paid tier, Standard, smallest within Gemini 4 family; cheaper older Gemini models exist. Implicit caching only.

## Mistral

- **Mistral Large 4** (`mistral-large-4-0`, flagship): input $0.7 / output $2.1 per 1M tokens; cache write not offered at a stated rate; cache read $0.07; batch 50% discount; context not stated on pricing page — https://docs.mistral.ai/inference/pricing — checked 2026-12-16. No separate cache-write rate listed. Batch 50% discount per Mistral batch-processing docs.
- **Mistral Small 4** (`mistral-small-2603`, mid): input $0.15 / output $0.6 per 1M tokens; cache write not offered at a stated rate; cache read not offered at a stated rate; batch 50% discount; context not stated on pricing page — https://docs.mistral.ai/inference/pricing — checked 2026-12-16. Cached input listed as '-' (not offered at a stated rate), so cache-read is null, never assumed. Batch 50% discount.
- **Ministral 3 (3B)** (`ministral-3b-2512`, smallest): input $0.1 / output $0.1 per 1M tokens; cache write not offered at a stated rate; cache read not offered at a stated rate; batch 50% discount; context not stated on pricing page — https://docs.mistral.ai/inference/pricing — checked 2026-12-16. Cached input listed as '-' so cache-read is null. Batch 50% discount.

## DeepSeek

- **DeepSeek V4 Pro** (`deepseek-v4-pro`, flagship): input $1.32 / output $3.96 per 1M tokens; cache write not offered at a stated rate; cache read $0.044; batch not offered / no discount claimed; context 1,000,000 tokens — https://api-docs.deepseek.com/quick_start/pricing/ — checked 2026-12-16. Peak rates recorded (01:00-04:00 and 06:00-10:00 UTC Mon-Fri excl. Chinese holidays); off-peak exactly 50%. No batch pricing. DeepSeek lists only two current models, so there is no mid tier.
- **DeepSeek Flash** (`deepseek-flash`, smallest): input $0.3 / output $1.2 per 1M tokens; cache write not offered at a stated rate; cache read $0.006; batch not offered / no discount claimed; context 1,000,000 tokens — https://api-docs.deepseek.com/quick_start/pricing/ — checked 2026-12-16. Peak rates; off-peak 50%. Served by DeepSeek-V4.1-Flash-1214. No batch pricing.

## Together (open-weight host)

- **Muse Spark Open 816B A42B (Together)** (`meta-models/Muse-Spark-Open-816B-A42B`, flagship): input $1.25 / output $4.25 per 1M tokens; cache write not offered at a stated rate; cache read $0.15; batch not offered / no discount claimed; context 1,048,576 tokens — https://docs.together.ai/docs/serverless/models — checked 2026-12-16. Open-weight model hosted on Together serverless. Llama is no longer priced per-token on Groq or Together (checked 2026-12-16), so this open-weight ladder substitutes. Batch bills at standard rate for this model, so no batch discount is claimed. US-only inference +25%.
- **Muse Glimmer 30B (Together)** (`meta-models/Muse-Glimmer-30B`, mid): input $0.35 / output $1.5 per 1M tokens; cache write not offered at a stated rate; cache read $0.04; batch not offered / no discount claimed; context 131,072 tokens — https://docs.together.ai/docs/serverless/models — checked 2026-12-16. Open-weight, Together serverless. Batch at standard rate; no discount claimed.
- **Qwen3.5 9B (Together)** (`Qwen/Qwen3.5-9B`, smallest): input $0.17 / output $0.25 per 1M tokens; cache write not offered at a stated rate; cache read not offered at a stated rate; batch not offered / no discount claimed; context 262,144 tokens — https://docs.together.ai/docs/serverless/models — checked 2026-12-16. Open-weight, Together serverless. No cached-input price listed, so cache-read is null. Batch at standard rate.
