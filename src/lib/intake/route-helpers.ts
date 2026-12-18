/**
 * Pure helpers for the intake route, extracted so the abuse-limit and
 * provider-error branches are unit-testable without a live API.
 */

/**
 * Client IP for rate limiting. Only headers set/overwritten by the hosting
 * platform's edge are trusted: `x-vercel-forwarded-for` (Vercel) and
 * `cf-connecting-ip` (Cloudflare). The raw `x-forwarded-for` header is NOT
 * trusted — a client can put anything in it, so keying a limiter on its
 * first hop would let one abuser mint unlimited buckets. If neither
 * trusted header is present (e.g. local dev, or a host that sets neither),
 * every caller shares the "unknown" bucket: safer against abuse, but it
 * can rate-limit legitimate users behind it. That trade-off is temporary —
 * the durable limiter and hard $5/day LLM spend cap are Day 5 hardening,
 * and the live API must not be exposed publicly before they land.
 */
const TRUSTED_IP_HEADERS = ["x-vercel-forwarded-for", "cf-connecting-ip"] as const;

function looksLikeIp(value: string): boolean {
  // IPv4 dotted quad, or IPv6 (contains a colon, hex/colons/dots only).
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(value))
    return value.split(".").every((part) => Number(part) <= 255);
  return value.includes(":") && /^[0-9a-fA-F:.]+$/.test(value);
}

export function extractClientIp(headers: { get(name: string): string | null }): string {
  for (const name of TRUSTED_IP_HEADERS) {
    const first = headers.get(name)?.split(",")[0]?.trim();
    if (first && looksLikeIp(first)) return first;
  }
  return "unknown";
}

/**
 * Fixed-window in-memory rate limiter. Per-instance and reset on redeploy —
 * a basic abuse brake, not a spend cap. `check` returns true when the
 * caller is over the limit (and records the hit either way, so hammering
 * does not extend anyone's allowance).
 */
export function createRateLimiter(max: number, windowMs: number) {
  const hits = new Map<string, { count: number; windowStart: number }>();
  return {
    check(key: string, now: number): boolean {
      const entry = hits.get(key);
      if (!entry || now - entry.windowStart >= windowMs) {
        hits.set(key, { count: 1, windowStart: now });
        return false;
      }
      entry.count += 1;
      return entry.count > max;
    },
  };
}

export interface IntakeHttpError {
  error: string;
  status: number;
}

/** Map a failed fetch to the Anthropic API onto a user-facing error. */
export function mapFetchError(err: unknown): IntakeHttpError {
  const timedOut = err instanceof Error && err.name === "AbortError";
  return timedOut
    ? {
        error: "The AI took too long to respond. Try again, or use the manual form below.",
        status: 504,
      }
    : {
        error: "Could not reach the AI service. Try again, or use the manual form below.",
        status: 502,
      };
}

/**
 * Pull the extraction text out of an Anthropic Messages payload. A
 * `max_tokens` stop means the JSON is truncated — say so explicitly
 * instead of feeding a half-object to the parser and blaming the user.
 */
export function extractProviderText(
  payload: unknown,
): { ok: true; text: string } | { ok: false; error: string; status: number } {
  const body = payload as {
    stop_reason?: unknown;
    content?: Array<{ type?: string; text?: string }>;
  } | null;
  if (body?.stop_reason === "max_tokens")
    return {
      ok: false,
      error:
        "The AI extraction was cut off before it finished (output limit). Try a shorter description, or use the manual form below.",
      status: 422,
    };
  const text = body?.content
    ?.filter((block) => block.type === "text" && typeof block.text === "string")
    .map((block) => block.text)
    .join("\n");
  if (!text)
    return {
      ok: false,
      error: "The AI returned no extraction. Try rewording, or use the manual form below.",
      status: 422,
    };
  return { ok: true, text };
}
