import { formatUsd } from "@/lib/cost/engine";
import type { CostReport, LeverName, LineResult } from "@/lib/cost/types";
import { MODELS } from "@/lib/pricing/models";
import { PROVIDER_LABELS } from "@/lib/types/workload";
import { QUALITY_LABELS } from "@/lib/workload-form";

const LEVER_LABELS: Record<LeverName, string> = {
  downgrade: "Model downgrade",
  routing: "Routing easy requests",
  caching: "Prompt caching",
  batch: "Batch pricing",
};
const LEVERS: LeverName[] = ["downgrade", "routing", "caching", "batch"];

const modelName = (id: string) => MODELS.find((m) => m.id === id)?.displayName ?? id;

/** Lightweight SVG bars — no chart library, keeps the page fast. */
function LeverChart({ report }: { report: CostReport }) {
  const values = LEVERS.map((lever) => ({
    lever,
    value: report.displayLeverTotalsUsd[lever],
  }));
  const max = Math.max(...values.map((v) => v.value), 0);
  const width = 640;
  const rowH = 34;
  const labelW = 170;
  const barMax = width - labelW - 110;
  return (
    <figure>
      <svg
        viewBox={`0 0 ${width} ${rowH * values.length}`}
        className="w-full"
        role="img"
        aria-label={`Monthly savings by lever: ${values
          .map((v) => `${LEVER_LABELS[v.lever]} ${formatUsd(v.value)}`)
          .join(", ")}`}
      >
        {values.map(({ lever, value }, i) => (
          <g key={lever} transform={`translate(0 ${i * rowH})`}>
            <text x={0} y={20} fontSize={13} fill="currentColor">
              {LEVER_LABELS[lever]}
            </text>
            <rect
              x={labelW}
              y={6}
              height={18}
              width={max > 0 ? Math.max((value / max) * barMax, value > 0 ? 2 : 0) : 0}
              rx={3}
              fill="var(--color-accent)"
            />
            <text x={labelW + (max > 0 ? (value / max) * barMax : 0) + 8} y={20} fontSize={13} fill="currentColor">
              {formatUsd(value)}/mo
            </text>
          </g>
        ))}
      </svg>
      <figcaption className="mt-1 text-xs text-muted">
        Levers are applied in order — downgrade, routing, caching, then batch — and each saving is
        measured after the previous ones, so nothing is counted twice.
      </figcaption>
    </figure>
  );
}

function LineBreakdown({ line }: { line: LineResult }) {
  return (
    <article className="rounded-lg border border-line bg-panel p-5">
      <h3 className="font-semibold">{line.label ?? modelName(line.currentModelId)}</h3>
      {line.recommendedModelId === null ? (
        <p className="mt-2 text-sm">
          {modelName(line.currentModelId)} at {formatUsd(line.currentMonthlyUsd)}/month —{" "}
          <strong>no supported model meets your quality requirement for this task</strong>, so
          there is no compliant recommendation and no saving is claimed.
        </p>
      ) : !line.meetsQualityRequirement && line.monthlySavingsUsd === 0 ? (
        <p className="mt-2 text-sm">
          Current: {modelName(line.currentModelId)} at {formatUsd(line.currentMonthlyUsd)}/month,
          but it is <strong>below the quality requirement you set</strong>, so it is not the
          recommendation. Cheapest compliant recommendation:{" "}
          <strong>{modelName(line.recommendedModelId)}</strong> at{" "}
          {formatUsd(line.recommendedCompliantMonthlyUsd ?? line.currentMonthlyUsd)}/month
          {line.recommendedCompliantMonthlyUsd !== null &&
          line.recommendedCompliantMonthlyUsd > line.currentMonthlyUsd
            ? ` — upgrading costs ${formatUsd(line.recommendedCompliantMonthlyUsd - line.currentMonthlyUsd)}/month more`
            : ""}
          . No saving is claimed for staying below your quality floor, which is why the optimised
          figure stays at {formatUsd(line.optimisedMonthlyUsd)}/month; that does not mean no
          optimisations exist on the current model, only that I will not claim them against a
          baseline that fails your requirement.
        </p>
      ) : (
        <p className="mt-2 text-sm">
          {modelName(line.currentModelId)} at {formatUsd(line.currentMonthlyUsd)}/month
          {" → "}
          <strong>{modelName(line.recommendedModelId)}</strong> at{" "}
          {formatUsd(line.optimisedMonthlyUsd)}/month — saves{" "}
          <strong>{formatUsd(line.monthlySavingsUsd)}/month</strong> (
          {formatUsd(line.annualSavingsUsd)}/year).
        </p>
      )}
      <p className="mt-1 text-sm text-muted">{line.recommendationReason}</p>
      {line.topOptions.length > 0 && (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[480px] text-left text-sm">
            <caption className="pb-2 text-left font-medium">
              Cheapest models meeting your quality requirement
            </caption>
            <thead>
              <tr className="border-b border-line text-muted">
                <th scope="col" className="py-1 pr-3 font-medium">Model</th>
                <th scope="col" className="py-1 pr-3 font-medium">Provider</th>
                <th scope="col" className="py-1 pr-3 font-medium">Quality tier</th>
                <th scope="col" className="py-1 pr-3 font-medium">This line / month</th>
                <th scope="col" className="py-1 font-medium">Trade-off</th>
              </tr>
            </thead>
            <tbody>
              {line.topOptions.map((option) => (
                <tr key={option.modelId} className="border-b border-line/60">
                  <th scope="row" className="py-1.5 pr-3 font-medium">{option.displayName}</th>
                  <td className="py-1.5 pr-3">{PROVIDER_LABELS[option.provider]}</td>
                  <td className="py-1.5 pr-3">{QUALITY_LABELS[option.tier]}</td>
                  <td className="py-1.5 pr-3">{formatUsd(option.monthlyCostUsd)}</td>
                  <td className="py-1.5">{option.tradeOff}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {line.notes.length > 0 && (
        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-muted">
          {line.notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}
    </article>
  );
}

export function ResultsDashboard({ report }: { report: CostReport }) {
  return (
    <section aria-label="Cost analysis results" className="mt-10 space-y-6">
      <div className="rounded-lg border border-accent bg-accent-soft p-6">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">
          Estimated annual savings
        </h2>
        <p className="mt-1 text-4xl font-bold tracking-tight">
          {formatUsd(report.annualSavingsUsd)}
          <span className="text-base font-medium text-muted"> / year</span>
        </p>
        <dl className="mt-4 grid gap-4 sm:grid-cols-3">
          <div>
            <dt className="text-sm text-muted">Current monthly cost</dt>
            <dd className="text-xl font-semibold">{formatUsd(report.currentMonthlyUsd)}</dd>
          </div>
          <div>
            <dt className="text-sm text-muted">Optimised monthly cost</dt>
            <dd className="text-xl font-semibold">{formatUsd(report.optimisedMonthlyUsd)}</dd>
          </div>
          <div>
            <dt className="text-sm text-muted">Monthly savings</dt>
            <dd className="text-xl font-semibold">{formatUsd(report.monthlySavingsUsd)}</dd>
          </div>
        </dl>
        <p className="mt-3 text-xs text-muted">
          Estimates from published list prices I checked against each provider (see
          PRICING_SOURCES.md in the repo), not a bill. Each line is priced as a single average
          request, so if your real requests vary a lot in length — especially around a
          provider&apos;s long-context threshold — the actual bill can differ; split mixed traffic
          into separate lines by request length for a closer estimate.
        </p>
      </div>

      {report.meterlineProminent && (
        <div className="rounded-lg border-2 border-accent bg-panel p-6">
          <h2 className="text-xl font-semibold">You are leaving over $1,000/month on the table</h2>
          <p className="mt-2 text-sm">
            At this scale, Meterline committed capacity could save a further{" "}
            <strong>{formatUsd(report.committedCapacityAdditionalMonthlyUsd)}/month</strong> on top
            of the optimised figure above, assuming a flat 20% off optimised list spend, subject to
            eligibility and negotiated terms. That is an illustrative scenario, not a guaranteed
            offer — and it is deliberately kept out of the headline savings.
          </p>
        </div>
      )}

      {report.lowSavings && (
        <div className="rounded-lg border border-line bg-panel p-6">
          <h2 className="text-xl font-semibold">Honestly, your setup already looks efficient</h2>
          <p className="mt-2 text-sm">
            The savings I can defend here are under $50/month, and I am not going to invent bigger
            ones. Prices change often, though — leave your email and I will tell you when a price
            drop or a new model changes this answer.
          </p>
          <div className="mt-4 flex flex-col gap-2 sm:flex-row">
            <label htmlFor="price-drop-email" className="sr-only">
              Email for price-drop alerts
            </label>
            <input
              id="price-drop-email"
              type="email"
              disabled
              placeholder="you@company.com"
              className="w-full rounded-md border border-line bg-panel px-3 py-2 text-sm opacity-60"
            />
            <button
              type="button"
              disabled
              className="rounded-md bg-accent px-5 py-2.5 text-sm font-semibold text-white opacity-60"
            >
              Notify me
            </button>
          </div>
          <p className="mt-2 text-xs text-muted">
            Signup is not wired up yet — it lands with the email backend, so nothing is collected
            or sent from this box today.
          </p>
        </div>
      )}

      <div className="rounded-lg border border-line bg-panel p-6">
        <h2 className="mb-3 font-semibold">Where the savings come from</h2>
        <LeverChart report={report} />
        {!report.meterlineProminent && report.committedCapacityAdditionalMonthlyUsd > 0 && (
          <p className="mt-3 text-sm text-muted">
            Separately, Meterline committed capacity could add up to{" "}
            {formatUsd(report.committedCapacityAdditionalMonthlyUsd)}/month (
            {formatUsd(report.committedCapacityAdditionalAnnualUsd)}/year), assuming a flat 20% off
            optimised list spend, subject to eligibility and negotiated terms. It is not included
            in the totals above.
          </p>
        )}
      </div>

      <div className="space-y-4">
        <h2 className="text-xl font-semibold">Line by line</h2>
        {report.lines.map((line) => (
          <LineBreakdown key={line.id} line={line} />
        ))}
      </div>
    </section>
  );
}
