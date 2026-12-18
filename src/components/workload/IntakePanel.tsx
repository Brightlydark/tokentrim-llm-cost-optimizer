"use client";

import { useState } from "react";
import { inputClass } from "@/components/ui/Field";
import { MAX_DESCRIPTION_CHARS } from "@/lib/intake/parse";
import type { ExtractedLine } from "@/lib/intake/parse";

/**
 * Plain-English intake panel above the manual form. On success it hands the
 * extracted lines to the form for review/edit — it never runs the analysis
 * itself. On any failure it shows the server's message and the manual form
 * below remains fully usable.
 */
export function IntakePanel({
  onExtracted,
}: {
  onExtracted: (lines: ExtractedLine[]) => void;
}) {
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function extract() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/intake", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ description }),
      });
      const data = (await res.json().catch(() => null)) as
        | { ok: true; lines: ExtractedLine[] }
        | { ok: false; error: string }
        | null;
      if (!data?.ok) {
        setError(
          data?.error ??
            "AI intake failed. The manual form below does the same analysis.",
        );
        return;
      }
      onExtracted(data.lines);
      setNotice(
        `I extracted ${data.lines.length} workload line${data.lines.length === 1 ? "" : "s"} into the form below. Fields marked "inferred" are ones the AI itself declared as guesses — that marking is the model's own claim, not verified, so check every field (marked or not), edit as needed, then press Analyse. Nothing has been calculated yet.`,
      );
    } catch {
      setError("Could not reach the AI intake service. The manual form below does the same analysis.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      aria-labelledby="intake-heading"
      className="mt-8 rounded-lg border border-line bg-panel p-6"
    >
      <h2 id="intake-heading" className="font-semibold">
        Describe it in plain English (optional)
      </h2>
      <p className="mt-1 text-sm text-muted">
        Tell me what you run — models, volumes, token sizes — and I will fill in the form for you
        to review. The AI only extracts; all pricing maths is deterministic code, and nothing runs
        until you press Analyse. Prefer typing numbers? Skip this and use the form.
      </p>
      <label htmlFor="intake-description" className="mt-4 block text-sm font-medium">
        Your workload description
      </label>
      <textarea
        id="intake-description"
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        maxLength={MAX_DESCRIPTION_CHARS}
        rows={4}
        placeholder="e.g. We run Claude Fable 5.2 for support chat, about 200k requests a month, roughly 3k input and 600 output tokens each, most of the input is the same system prompt. Plus nightly summarisation on GPT-6.3 Astra, 50k a month, can wait for batch."
        aria-describedby="intake-count"
        className={`${inputClass} mt-1.5`}
      />
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={extract}
          disabled={busy || description.trim() === ""}
          className="rounded-md bg-accent px-5 py-2.5 text-sm font-semibold text-white hover:bg-accent-dark disabled:opacity-50"
        >
          {busy ? "Extracting…" : "Fill the form from my description"}
        </button>
        <span id="intake-count" className="text-xs text-muted">
          {description.length}/{MAX_DESCRIPTION_CHARS} characters. Your description is sent to the
          AI provider for extraction only.
        </span>
      </div>
      {error && (
        <p role="alert" className="mt-3 text-sm text-danger">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="mt-3 text-sm">
          {notice}
        </p>
      )}
    </section>
  );
}
