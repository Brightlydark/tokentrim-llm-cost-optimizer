import type { Metadata } from "next";
import { WorkloadForm } from "@/components/workload/WorkloadForm";

export const metadata: Metadata = { title: "Analyze workload — TokenTrim" };

export default function AnalyzePage() {
  return (
    <section className="mx-auto max-w-4xl px-5 py-12 md:py-16">
      <h1 className="text-3xl font-semibold tracking-tight">What is your LLM workload costing you?</h1>
      <p className="mt-3 text-muted">
        Add a line for each model you run, then analyse. I price your current setup against the
        cheapest models that meet your quality requirement, and add prompt caching, batch pricing
        and routing where they honestly apply — each lever measured after the previous ones, so
        savings are never double-counted. The example below is editable; replace it with your real
        numbers.
      </p>
      <WorkloadForm />
    </section>
  );
}
