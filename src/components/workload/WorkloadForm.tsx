"use client";

import { useState } from "react";
import { Field, inputClass } from "@/components/ui/Field";
import { PROVIDERS, PROVIDER_LABELS } from "@/lib/types/workload";
import type { WorkloadApiResponse } from "@/lib/types/workload";
import { parseWorkload, type Workload } from "@/lib/validation/workload";

const initial = { provider: "openai", model: "", inputTokens: "", outputTokens: "", requests: "", description: "" };
type FormState = typeof initial;

// Blank -> NaN so validation reports it instead of silently becoming 0.
const num = (v: string) => (v.trim() === "" ? NaN : Number(v));

export function WorkloadForm() {
  const [form, setForm] = useState<FormState>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [result, setResult] = useState<Workload | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const set = (k: keyof FormState) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setResult(null);
    const payload = {
      provider: form.provider,
      model: form.model,
      inputTokensPerRequest: num(form.inputTokens),
      outputTokensPerRequest: num(form.outputTokens),
      requestsPerMonth: num(form.requests),
      taskDescription: form.description.trim() || undefined,
    };
    const local = parseWorkload(payload);
    if (!local.success) return setErrors(local.fieldErrors);
    setErrors({});
    setSubmitting(true);
    try {
      const res = await fetch("/api/workload", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(local.data),
      });
      const data = (await res.json()) as WorkloadApiResponse;
      if (data.ok) setResult(data.workload);
      else setErrors(data.fieldErrors);
    } catch {
      setErrors({ form: "Could not reach the server. Try again." });
    } finally {
      setSubmitting(false);
    }
  }

  const err = (k: string) => errors[k];

  return (
    <>
      <form onSubmit={onSubmit} noValidate className="mt-8 space-y-5 rounded-lg border border-line bg-panel p-6">
        <div className="grid gap-5 sm:grid-cols-2">
          <Field id="provider" label="Provider" error={err("provider")}>
            <select id="provider" value={form.provider} onChange={set("provider")} className={inputClass}>
              {PROVIDERS.map((p) => (
                <option key={p} value={p}>{PROVIDER_LABELS[p]}</option>
              ))}
            </select>
          </Field>
          <Field id="model" label="Model" error={err("model")}>
            <input id="model" value={form.model} onChange={set("model")} placeholder="e.g. gpt-4.1" className={inputClass} />
          </Field>
          <Field id="inputTokens" label="Input tokens per request" error={err("inputTokensPerRequest")}>
            <input id="inputTokens" inputMode="numeric" value={form.inputTokens} onChange={set("inputTokens")} placeholder="2000" className={inputClass} />
          </Field>
          <Field id="outputTokens" label="Output tokens per request" error={err("outputTokensPerRequest")}>
            <input id="outputTokens" inputMode="numeric" value={form.outputTokens} onChange={set("outputTokens")} placeholder="500" className={inputClass} />
          </Field>
        </div>
        <Field id="requests" label="Requests per month" error={err("requestsPerMonth")}>
          <input id="requests" inputMode="numeric" value={form.requests} onChange={set("requests")} placeholder="100000" className={inputClass} />
        </Field>
        <Field id="description" label="What does this workload do? (optional)" hint="e.g. customer support chat that answers from our help docs" error={err("taskDescription")}>
          <textarea id="description" rows={3} value={form.description} onChange={set("description")} className={inputClass} />
        </Field>
        {err("form") && <p role="alert" className="text-sm text-danger">{err("form")}</p>}
        <button
          type="submit"
          disabled={submitting}
          className="rounded-md bg-accent px-5 py-2.5 text-sm font-semibold text-white hover:bg-accent-dark disabled:opacity-60"
        >
          {submitting ? "Validating…" : "Validate workload"}
        </button>
      </form>

      {result && (
        <div role="status" className="mt-6 rounded-lg border border-accent bg-accent-soft p-6">
          <h2 className="font-semibold">Workload validated</h2>
          <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
            <dt className="text-muted">Provider</dt><dd>{PROVIDER_LABELS[result.provider]}</dd>
            <dt className="text-muted">Model</dt><dd>{result.model}</dd>
            <dt className="text-muted">Input tokens</dt><dd>{result.inputTokensPerRequest.toLocaleString("en-US")}</dd>
            <dt className="text-muted">Output tokens</dt><dd>{result.outputTokensPerRequest.toLocaleString("en-US")}</dd>
            <dt className="text-muted">Requests / month</dt><dd>{result.requestsPerMonth.toLocaleString("en-US")}</dd>
          </dl>
          <p className="mt-4 text-sm text-muted">Cost calculation is not implemented yet. No prices or savings are shown.</p>
        </div>
      )}
    </>
  );
}
