"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Field, inputClass } from "@/components/ui/Field";
import { IntakePanel } from "@/components/workload/IntakePanel";
import { ResultsDashboard } from "@/components/workload/ResultsDashboard";
import type { ExtractedLine, InferredField } from "@/lib/intake/parse";
import { MODELS } from "@/lib/pricing/models";
import { analyseWorkload } from "@/lib/cost/engine";
import type { CostReport } from "@/lib/cost/types";
import { TASK_TYPES, QUALITY_TIERS } from "@/lib/pricing/tiers";
import type { QualityTier, TaskType } from "@/lib/pricing/tiers";
import { PROVIDER_LABELS } from "@/lib/types/workload";
import type { Provider } from "@/lib/types/workload";
import {
  FORM_PROVIDERS,
  MAX_LINES,
  QUALITY_LABELS,
  STORAGE_KEY,
  TASK_LABELS,
  defaultLine,
  deserializeLines,
  exampleLines,
  modelsForProvider,
  serializeLines,
  validateLines,
} from "@/lib/workload-form";
import type { FormLine, LineErrors } from "@/lib/workload-form";

function analyse(lines: FormLine[]): { report: CostReport | null; errors: Record<string, LineErrors>; formError: string | null } {
  const { engineLines, errorsByLineId } = validateLines(lines);
  if (Object.keys(errorsByLineId).length > 0)
    return { report: null, errors: errorsByLineId, formError: "Fix the highlighted fields, then analyse again." };
  try {
    return { report: analyseWorkload(engineLines), errors: {}, formError: null };
  } catch {
    return { report: null, errors: {}, formError: "I could not analyse that workload. Check the values and try again." };
  }
}

export function WorkloadForm() {
  const [lines, setLines] = useState<FormLine[]>(exampleLines);
  const [errors, setErrors] = useState<Record<string, LineErrors>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [report, setReport] = useState<CostReport | null>(null);
  // Fields the AI guessed, per line id, shown as "inferred" until edited.
  const [inferred, setInferred] = useState<Record<string, InferredField[]>>({});
  const counter = useRef(3);
  // True only on the client after hydration; server render uses the example.
  const hydrated = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  const [restored, setRestored] = useState(false);
  // Restore persisted lines once hydrated (localStorage is client-only), then
  // analyse whatever is on screen so the first view already shows a result.
  // Adjusting state during render is the React-blessed pattern for this.
  if (hydrated && !restored) {
    setRestored(true);
    const saved = deserializeLines(window.localStorage.getItem(STORAGE_KEY));
    if (saved) setLines(saved);
    setReport(analyse(saved ?? lines).report);
  }

  useEffect(() => {
    if (hydrated) window.localStorage.setItem(STORAGE_KEY, serializeLines(lines));
  }, [lines, hydrated]);

  const update = (id: string, patch: Partial<FormLine>) => {
    setLines((prev) => prev.map((l) => (l.id === id ? { ...l, ...patch } : l)));
    // Editing a field means the user has reviewed it: drop its inferred mark.
    const edited = Object.keys(patch);
    setInferred((prev) => {
      if (!prev[id]) return prev;
      const formToExtracted: Record<string, InferredField> = {
        modelId: "currentModelId",
        repeatedPrefixPct: "repeatedPrefixShare",
        batchEligiblePct: "batchEligibleShare",
      };
      const cleared = new Set(edited.map((f) => formToExtracted[f] ?? f));
      return { ...prev, [id]: prev[id].filter((f) => !cleared.has(f)) };
    });
  };

  // AI extraction populates the form for review. It never runs the analysis:
  // the previous report is cleared so stale numbers cannot be mistaken for
  // results from unreviewed extraction.
  const applyExtraction = (extracted: ExtractedLine[]) => {
    const formLines: FormLine[] = extracted.slice(0, MAX_LINES).map((line) => ({
      id: line.id,
      label: line.label ?? "",
      provider: MODELS.find((m) => m.id === line.currentModelId)?.provider ?? "anthropic",
      modelId: line.currentModelId,
      requestsPerMonth: String(line.requestsPerMonth),
      avgInputTokens: String(line.avgInputTokens),
      avgOutputTokens: String(line.avgOutputTokens),
      taskType: line.taskType,
      qualityRequirement: line.qualityRequirement,
      repeatedPrefixPct: String(Math.round(line.repeatedPrefixShare * 100)),
      batchEligiblePct: String(Math.round(line.batchEligibleShare * 100)),
    }));
    counter.current = Math.max(counter.current, formLines.length + 1);
    setLines(formLines);
    setInferred(Object.fromEntries(extracted.map((l) => [l.id, l.inferredFields])));
    setErrors({});
    setFormError(null);
    setReport(null);
  };

  const changeProvider = (line: FormLine, provider: Provider) =>
    update(line.id, { provider, modelId: modelsForProvider(provider)[0].id });

  const addLine = () => {
    if (lines.length >= MAX_LINES) return;
    counter.current += 1;
    setLines((prev) => [...prev, defaultLine(`line-${counter.current}`)]);
  };

  const removeLine = (id: string) =>
    setLines((prev) => (prev.length <= 1 ? prev : prev.filter((l) => l.id !== id)));

  const resetExample = () => {
    const fresh = exampleLines();
    setLines(fresh);
    setErrors({});
    setFormError(null);
    setReport(analyse(fresh).report);
  };

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const result = analyse(lines);
    setErrors(result.errors);
    setFormError(result.formError);
    setReport(result.report);
  }

  return (
    <>
      <IntakePanel onExtracted={applyExtraction} />

      <form onSubmit={onSubmit} noValidate className="mt-8 space-y-6">
        {lines.map((line, index) => {
          const lineErrors = errors[line.id] ?? {};
          const fid = (field: string) => `${line.id}-${field}`;
          const describedBy = (field: keyof FormLine) =>
            lineErrors[field] ? `${fid(field)}-error` : undefined;
          const inferredMark = (field: InferredField) =>
            inferred[line.id]?.includes(field) ? " (inferred — please check)" : "";
          return (
            <fieldset key={line.id} className="rounded-lg border border-line bg-panel p-6">
              <legend className="px-1 font-semibold">Workload line {index + 1}</legend>
              <div className="grid gap-5 sm:grid-cols-2">
                <Field id={fid("label")} label={`Label (optional)${inferredMark("label")}`}>
                  <input
                    id={fid("label")}
                    value={line.label}
                    onChange={(e) => update(line.id, { label: e.target.value })}
                    placeholder="e.g. Support chat"
                    className={inputClass}
                  />
                </Field>
                <Field id={fid("taskType")} label={`Task type${inferredMark("taskType")}`}>
                  <select
                    id={fid("taskType")}
                    value={line.taskType}
                    onChange={(e) => update(line.id, { taskType: e.target.value as TaskType })}
                    className={inputClass}
                  >
                    {TASK_TYPES.map((t) => (
                      <option key={t} value={t}>{TASK_LABELS[t]}</option>
                    ))}
                  </select>
                </Field>
                <Field id={fid("provider")} label="Current provider">
                  <select
                    id={fid("provider")}
                    value={line.provider}
                    onChange={(e) => changeProvider(line, e.target.value as Provider)}
                    className={inputClass}
                  >
                    {FORM_PROVIDERS.map((p) => (
                      <option key={p} value={p}>{PROVIDER_LABELS[p]}</option>
                    ))}
                  </select>
                </Field>
                <Field id={fid("modelId")} label={`Current model${inferredMark("currentModelId")}`} error={lineErrors.modelId}>
                  <select
                    id={fid("modelId")}
                    value={line.modelId}
                    onChange={(e) => update(line.id, { modelId: e.target.value })}
                    aria-invalid={Boolean(lineErrors.modelId)}
                    aria-describedby={describedBy("modelId")}
                    className={inputClass}
                  >
                    {modelsForProvider(line.provider).map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.displayName} (${m.inputUsdPerMillionTokens}/${m.outputUsdPerMillionTokens} per 1M)
                      </option>
                    ))}
                  </select>
                </Field>
                <Field id={fid("requestsPerMonth")} label={`Requests per month${inferredMark("requestsPerMonth")}`} error={lineErrors.requestsPerMonth}>
                  <input
                    id={fid("requestsPerMonth")}
                    inputMode="numeric"
                    value={line.requestsPerMonth}
                    onChange={(e) => update(line.id, { requestsPerMonth: e.target.value })}
                    aria-invalid={Boolean(lineErrors.requestsPerMonth)}
                    aria-describedby={describedBy("requestsPerMonth")}
                    className={inputClass}
                  />
                </Field>
                <Field id={fid("qualityRequirement")} label={`Quality requirement${inferredMark("qualityRequirement")}`}>
                  <select
                    id={fid("qualityRequirement")}
                    value={line.qualityRequirement}
                    onChange={(e) => update(line.id, { qualityRequirement: e.target.value as QualityTier })}
                    className={inputClass}
                  >
                    {QUALITY_TIERS.map((q) => (
                      <option key={q} value={q}>{QUALITY_LABELS[q]}</option>
                    ))}
                  </select>
                </Field>
                <Field
                  id={fid("avgInputTokens")}
                  label={`Average input tokens per request${inferredMark("avgInputTokens")}`}
                  hint="Each line is priced as one average request. If request lengths vary widely around a long-context threshold, add separate lines per length band — an average can price differently from the real mix."
                  error={lineErrors.avgInputTokens}
                >
                  <input
                    id={fid("avgInputTokens")}
                    inputMode="numeric"
                    value={line.avgInputTokens}
                    onChange={(e) => update(line.id, { avgInputTokens: e.target.value })}
                    aria-invalid={Boolean(lineErrors.avgInputTokens)}
                    aria-describedby={describedBy("avgInputTokens")}
                    className={inputClass}
                  />
                </Field>
                <Field id={fid("avgOutputTokens")} label={`Average output tokens per request${inferredMark("avgOutputTokens")}`} error={lineErrors.avgOutputTokens}>
                  <input
                    id={fid("avgOutputTokens")}
                    inputMode="numeric"
                    value={line.avgOutputTokens}
                    onChange={(e) => update(line.id, { avgOutputTokens: e.target.value })}
                    aria-invalid={Boolean(lineErrors.avgOutputTokens)}
                    aria-describedby={describedBy("avgOutputTokens")}
                    className={inputClass}
                  />
                </Field>
                <Field
                  id={fid("repeatedPrefixPct")}
                  label={`Repeated prefix share (%)${inferredMark("repeatedPrefixShare")}`}
                  hint="Share of input tokens that are the same system prompt / context every request. This is what prompt caching can discount."
                  error={lineErrors.repeatedPrefixPct}
                >
                  <input
                    id={fid("repeatedPrefixPct")}
                    inputMode="decimal"
                    value={line.repeatedPrefixPct}
                    onChange={(e) => update(line.id, { repeatedPrefixPct: e.target.value })}
                    aria-invalid={Boolean(lineErrors.repeatedPrefixPct)}
                    aria-describedby={describedBy("repeatedPrefixPct")}
                    className={inputClass}
                  />
                </Field>
                <Field
                  id={fid("batchEligiblePct")}
                  label={`Batch-eligible share (%)${inferredMark("batchEligibleShare")}`}
                  hint="Share of requests that can wait for batch/background processing instead of answering instantly."
                  error={lineErrors.batchEligiblePct}
                >
                  <input
                    id={fid("batchEligiblePct")}
                    inputMode="decimal"
                    value={line.batchEligiblePct}
                    onChange={(e) => update(line.id, { batchEligiblePct: e.target.value })}
                    aria-invalid={Boolean(lineErrors.batchEligiblePct)}
                    aria-describedby={describedBy("batchEligiblePct")}
                    className={inputClass}
                  />
                </Field>
              </div>
              <button
                type="button"
                onClick={() => removeLine(line.id)}
                disabled={lines.length <= 1}
                className="mt-5 rounded-md border border-line px-4 py-2 text-sm font-medium hover:bg-accent-soft disabled:opacity-50"
              >
                Remove line {index + 1}
              </button>
            </fieldset>
          );
        })}

        {formError && <p role="alert" className="text-sm text-danger">{formError}</p>}

        <div className="flex flex-wrap gap-3">
          <button
            type="submit"
            className="rounded-md bg-accent px-5 py-2.5 text-sm font-semibold text-white hover:bg-accent-dark"
          >
            Analyse my workload
          </button>
          <button
            type="button"
            onClick={addLine}
            disabled={lines.length >= MAX_LINES}
            className="rounded-md border border-line bg-panel px-5 py-2.5 text-sm font-medium hover:bg-accent-soft disabled:opacity-50"
          >
            Add workload line
          </button>
          <button
            type="button"
            onClick={resetExample}
            className="rounded-md border border-line bg-panel px-5 py-2.5 text-sm font-medium hover:bg-accent-soft"
          >
            Reset to example
          </button>
        </div>
        <p className="text-xs text-muted">
          Your lines are saved in this browser only (localStorage), so they survive a reload. Nothing
          is sent to a server to run this analysis.
        </p>
      </form>

      {report && <ResultsDashboard report={report} />}
    </>
  );
}
