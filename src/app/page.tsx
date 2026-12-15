import { Hero } from "@/components/landing/Hero";
import { Problem, HowItWorks, Levers, FinalCta } from "@/components/landing/Sections";

export default function Home() {
  return (
    <>
      <Hero />
      <Problem />
      <HowItWorks />
      <Levers />
      <FinalCta />
    </>
  );
}
