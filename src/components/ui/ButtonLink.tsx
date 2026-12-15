import Link from "next/link";

type Props = {
  href: string;
  variant?: "primary" | "secondary";
  children: React.ReactNode;
};

const base =
  "inline-flex items-center justify-center rounded-md px-5 py-2.5 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const variants = {
  primary: "bg-accent text-white hover:bg-accent-dark",
  secondary: "border border-line bg-panel text-ink hover:border-ink",
};

export function ButtonLink({ href, variant = "primary", children }: Props) {
  return (
    <Link href={href} className={`${base} ${variants[variant]}`}>
      {children}
    </Link>
  );
}
