import { ButtonLink } from "@/components/ui/ButtonLink";

function Section({ id, title, intro, children }: { id?: string; title: string; intro?: string; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-20 border-t border-line py-16">
      <div className="mx-auto max-w-6xl px-5">
        <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h2>
        {intro && <p className="mt-3 max-w-2xl text-muted">{intro}</p>}
        <div className="mt-10">{children}</div>
      </div>
    </section>
  );
}

const problems = [
  ["Oversized models", "Expensive models handle tasks a smaller model would complete just as well."],
  ["Bloated prompts", "Repeated boilerplate and unused context inflate every request."],
  ["Repeated work", "Identical or near-identical requests are paid for again and again."],
  ["No visibility", "Teams rarely know the true cost per workload or which alternatives exist."],
];

const steps = [
  ["Describe", "Enter provider, model, token counts and monthly volume, or describe the workload in words."],
  ["Validate", "Input is parsed into a strict schema. An LLM may help interpret text, but never does the maths."],
  ["Calculate", "Application code prices your workload from a catalogue that records its source and retrieval date."],
  ["Recommend", "Each lever returns a saving with its assumptions stated, so you can challenge any number."],
];

const levers = [
  ["Model downgrade", "Swap in a cheaper model where the task allows it."],
  ["Caching", "Skip repeat API calls with exact-match or semantic caching."],
  ["Prompt trimming", "Cut input tokens that do not change the output."],
  ["Batch processing", "Use batch APIs for work that does not need instant answers."],
  ["Model routing", "Send simple requests to small models and hard ones to large models."],
];

export function Problem() {
  return (
    <Section id="problem" title="LLM bills grow faster than usage" intro="Most overspend comes from a handful of repeatable causes.">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {problems.map(([t, d]) => (
          <div key={t} className="rounded-lg border border-line bg-panel p-5">
            <h3 className="font-semibold">{t}</h3>
            <p className="mt-2 text-sm text-muted">{d}</p>
          </div>
        ))}
      </div>
    </Section>
  );
}

export function HowItWorks() {
  return (
    <Section id="how" title="How TokenTrim works" intro="Every number comes from code you can inspect and test.">
      <ol className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
        {steps.map(([t, d], i) => (
          <li key={t}>
            <span className="font-mono text-sm text-accent">0{i + 1}</span>
            <h3 className="mt-1 font-semibold">{t}</h3>
            <p className="mt-2 text-sm text-muted">{d}</p>
          </li>
        ))}
      </ol>
    </Section>
  );
}

export function Levers() {
  return (
    <Section id="levers" title="Five ways to cut spend" intro="Savings are estimates. Quality equivalence is never assumed without evidence.">
      <ul className="grid gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-2 lg:grid-cols-3">
        {levers.map(([t, d]) => (
          <li key={t} className="bg-panel p-5">
            <h3 className="font-semibold">{t}</h3>
            <p className="mt-2 text-sm text-muted">{d}</p>
          </li>
        ))}
      </ul>
    </Section>
  );
}

export function FinalCta() {
  return (
    <section className="border-t border-line bg-accent-soft py-16">
      <div className="mx-auto flex max-w-6xl flex-col items-start gap-5 px-5 md:flex-row md:items-center md:justify-between">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">See where your tokens go</h2>
          <p className="mt-2 text-muted">Start with your current model and monthly volume.</p>
        </div>
        <ButtonLink href="/analyze">Analyze my workload</ButtonLink>
      </div>
    </section>
  );
}
