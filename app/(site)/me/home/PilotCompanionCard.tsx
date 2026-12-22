"use client";

import Image from "next/image";
import { useState } from "react";
import type { OnboardingStep } from "@/lib/onboarding";
import { fredoka } from "./fredoka";
import { rememberGuide } from "./pilotScript";
import StepCard from "./StepCard";

export default function PilotCompanionCard({
  steps,
  currentPath,
}: {
  steps: OnboardingStep[];
  currentPath: string;
}) {
  const [hidden, setHidden] = useState(false);
  if (hidden) return null;

  return (
    <aside
      aria-label="Your next step"
      className={`${fredoka.className} pointer-events-none fixed right-0 bottom-0 z-40 flex max-w-full items-end pr-3 sm:pr-5`}
    >
      <Image
        src="/home/pilotSalute.webp"
        alt=""
        width={974}
        height={1018}
        sizes="12rem"
        className="-mb-2 -ml-2 h-auto w-24 shrink-0 sm:w-40"
      />
      <div className="pointer-events-auto relative mb-9 -ml-2 w-88 min-w-0 rounded-3xl bg-white px-4 py-3 text-[#1a1a6a] dark:bg-[#24246a] dark:text-[#f3f1ff] shadow-[0_6px_24px_rgb(26_26_106/0.28)] after:absolute after:bottom-8 after:-left-2 after:size-5 after:rotate-45 after:rounded-sm after:bg-white dark:after:bg-[#24246a] sm:px-5 sm:py-4">
        <StepCard
          steps={steps}
          currentPath={currentPath}
          onHide={() => {
            rememberGuide("hidden");
            setHidden(true);
          }}
        />
      </div>
    </aside>
  );
}
