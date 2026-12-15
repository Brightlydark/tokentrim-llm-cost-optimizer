import type { Metadata } from "next";
import { WorkloadForm } from "@/components/workload/WorkloadForm";

export const metadata: Metadata = { title: "Analyze workload — TokenTrim" };

export default function AnalyzePage() {
  return (
    <section className="mx-auto max-w-3xl px-5 py-12 md:py-16">
      <h1 className="text-3xl font-semibold tracking-tight">Describe your workload</h1>
      <p className="mt-3 text-muted">
        Enter your current LLM usage. Cost analysis is coming next; for now your input is validated and echoed back.
      </p>
      <WorkloadForm />
    </section>
  );
}
