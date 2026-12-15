import Link from "next/link";
import { ButtonLink } from "@/components/ui/ButtonLink";

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-10 border-b border-line bg-paper/90 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5">
        <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight">
          <span aria-hidden className="grid h-6 w-6 place-items-center rounded bg-ink font-mono text-xs text-paper">
            T
          </span>
          TokenTrim
        </Link>
        <nav className="hidden items-center gap-7 text-sm text-muted md:flex">
          <Link href="/#problem" className="hover:text-ink">Problem</Link>
          <Link href="/#how" className="hover:text-ink">How it works</Link>
          <Link href="/#levers" className="hover:text-ink">Savings levers</Link>
        </nav>
        <ButtonLink href="/analyze">Analyze workload</ButtonLink>
      </div>
    </header>
  );
}
