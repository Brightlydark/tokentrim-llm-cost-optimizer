import { ButtonLink } from "@/components/ui/ButtonLink";

const sample = `{
  "provider": "openai",
  "model": "gpt-4.1",
  "inputTokensPerRequest": 2000,
  "outputTokensPerRequest": 500,
  "requestsPerMonth": 100000
}`;

export function Hero() {
  return (
    <section className="mx-auto grid max-w-6xl gap-12 px-5 py-16 md:py-24 lg:grid-cols-2 lg:items-center">
      <div>
        <p className="mb-4 font-mono text-sm text-accent">LLM cost optimizer</p>
        <h1 className="text-4xl font-semibold leading-tight tracking-tight sm:text-5xl">
          Stop paying frontier prices for routine tokens.
        </h1>
        <p className="mt-5 max-w-xl text-lg text-muted">
          Describe how your application uses LLM APIs. TokenTrim calculates what you spend today, finds cheaper
          models and settings that fit, and shows the assumptions behind every saving.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <ButtonLink href="/analyze">Analyze my workload</ButtonLink>
          <ButtonLink href="/#how" variant="secondary">See how it works</ButtonLink>
        </div>
      </div>

      <div className="rounded-lg border border-line bg-panel p-5 shadow-sm" aria-label="Example pipeline">
        <p className="mb-2 font-mono text-xs text-muted">workload.json</p>
        <pre className="overflow-x-auto rounded-md bg-ink p-4 font-mono text-xs leading-relaxed text-paper">{sample}</pre>
        <ol className="mt-5 space-y-3 text-sm">
          <li className="flex gap-3"><span className="font-mono text-accent">01</span> Look up sourced, dated list prices</li>
          <li className="flex gap-3"><span className="font-mono text-accent">02</span> Run the deterministic cost engine</li>
          <li className="flex gap-3"><span className="font-mono text-accent">03</span> Apply downgrade, caching, batch and routing levers</li>
        </ol>
      </div>
    </section>
  );
}
