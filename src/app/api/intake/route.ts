import { MAX_DESCRIPTION_CHARS, parseIntakeResponse } from "@/lib/intake/parse";
import { INTAKE_SYSTEM_PROMPT, buildIntakeUserPrompt } from "@/lib/intake/prompt";
import {
  createRateLimiter,
  extractClientIp,
  extractProviderText,
  mapFetchError,
} from "@/lib/intake/route-helpers";

/**
 * Plain-English intake: description -> Anthropic API (extraction only) ->
 * schema-validated workload lines for the user to review/edit in the form.
 * The API key is server-only; the LLM never calculates prices or savings.
 * Every failure returns a clear error and the manual form keeps working —
 * the tool is fully usable with AI off / unconfigured.
 *
 * Abuse limits here are deliberately basic: input cap + in-memory per-IP
 * rate limit keyed only on platform-set IP headers (see route-helpers.ts;
 * raw x-forwarded-for is never trusted, and callers with no trusted header
 * share one "unknown" bucket). The limiter is per-instance and resets on
 * redeploy. It is NOT a spend cap: the durable limiter and hard $5/day LLM
 * spend cap land with the Day 5 hardening, and this route must not be
 * exposed as a public paid API before then. The live API path is untested
 * until a real key is configured and exercised end to end.
 */

const limiter = createRateLimiter(5, 10 * 60 * 1000); // 5 requests / 10 min / IP
const LLM_TIMEOUT_MS = 15_000;
const DEFAULT_MODEL = "claude-haiku-5-5"; // cheap Haiku-class; override via ANTHROPIC_MODEL

const fail = (error: string, status: number) =>
  Response.json({ ok: false, error }, { status });

export async function POST(request: Request) {
  // Validate the input before consuming any rate-limit allowance, so
  // malformed/oversized requests cannot burn a legitimate user's quota.
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return fail("Request body must be valid JSON.", 400);
  }
  const description =
    typeof (body as { description?: unknown })?.description === "string"
      ? (body as { description: string }).description.trim()
      : "";
  if (!description)
    return fail("Describe your workload first, or use the manual form below.", 400);
  if (description.length > MAX_DESCRIPTION_CHARS)
    return fail(
      `That description is too long (max ${MAX_DESCRIPTION_CHARS} characters). Shorten it, or use the manual form below.`,
      400,
    );

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey)
    return fail(
      "AI intake is not configured on this deployment. The manual form below does the same analysis — add your workload lines there.",
      503,
    );

  if (limiter.check(extractClientIp(request.headers), Date.now()))
    return fail(
      "Too many AI intake requests from this connection. Wait a few minutes, or use the manual form below — it does the same analysis.",
      429,
    );

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), LLM_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      signal: controller.signal,
      headers: {
        "content-type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: process.env.ANTHROPIC_MODEL || DEFAULT_MODEL,
        max_tokens: 1500,
        system: INTAKE_SYSTEM_PROMPT,
        messages: [{ role: "user", content: buildIntakeUserPrompt(description) }],
      }),
    });
  } catch (err) {
    const { error, status } = mapFetchError(err);
    return fail(error, status);
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok)
    return fail(
      "The AI service returned an error. Try again, or use the manual form below.",
      502,
    );

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    return fail("The AI service returned an unreadable response. Use the manual form below.", 502);
  }
  const extracted = extractProviderText(payload);
  if (!extracted.ok) return fail(extracted.error, extracted.status);

  const parsed = parseIntakeResponse(extracted.text);
  if (!parsed.ok)
    return fail(
      `${parsed.error} Try rewording your description, or use the manual form below.`,
      422,
    );
  return Response.json({ ok: true, lines: parsed.lines });
}
