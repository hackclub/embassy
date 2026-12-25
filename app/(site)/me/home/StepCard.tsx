"use client";

import { CheckIcon } from "lucide-react";
import { useState } from "react";
import IntentLink from "@/app/components/IntentLink";
import type { OnboardingStep } from "@/lib/onboarding";

export const mainButtonClass =
  "inline-flex min-h-11 cursor-pointer items-center rounded-full bg-[#2a2ad1] px-5 font-semibold text-white transition-transform dark:bg-[#ffc93c] dark:text-[#1a1a4a] hover:scale-103 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[#2a2ad1] dark:focus-visible:outline-white motion-reduce:transition-none";
export const quietButtonClass =
  "inline-flex min-h-11 cursor-pointer items-center rounded-full px-3 text-[#1a1a6a]/75 hover:text-[#1a1a6a] hover:underline dark:text-white/80 dark:hover:text-white focus-visible:outline-3 focus-visible:outline-[#2a2ad1] dark:focus-visible:outline-white";

function StepAction({ step }: { step: OnboardingStep }) {
  // the hackatime route redirects to another site, which a client navigation can't follow
  if (step.href.startsWith("/api/")) {
    return (
      <a href={step.href} className={mainButtonClass}>
        {step.actionLabel}
      </a>
    );
  }
  if (!step.href.startsWith("/")) {
    return (
      <a href={step.href} target="_blank" rel="noreferrer" className={mainButtonClass}>
        {step.actionLabel}
      </a>
    );
  }
  return (
    <IntentLink href={step.href} className={mainButtonClass}>
      {step.actionLabel}
    </IntentLink>
  );
}

function pointAt(key: string) {
  const target = document.querySelector(`[data-guide="${key}"]`);
  if (!target) return;
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const color = document.documentElement.classList.contains("dark") ? "#ffc93c" : "#2a2ad1";
  target.scrollIntoView({ block: "center", behavior: calm ? "auto" : "smooth" });
  target.animate(
    [
      { outline: `4px solid ${color}`, outlineOffset: "6px", borderRadius: "12px", offset: 0 },
      { outline: `4px solid ${color}`, outlineOffset: "6px", borderRadius: "12px", offset: 0.8 },
      { outline: "4px solid transparent", outlineOffset: "6px", borderRadius: "12px", offset: 1 },
    ],
    { duration: 3500 },
  );
}

export default function StepCard({
  steps,
  currentPath,
  onHide,
}: {
  steps: OnboardingStep[];
  currentPath: string;
  onHide: () => void;
}) {
  const [skipped, setSkipped] = useState<string[]>([]);
  const open = steps.filter((step) => !step.done);
  const step = open.find((candidate) => !skipped.includes(candidate.key)) ?? open[0];
  if (!step) return null;
  const onPage = step.href === currentPath && step.onPageDescription !== undefined;
  const canSkip = open.some(
    (candidate) => candidate.key !== step.key && !skipped.includes(candidate.key),
  );

  return (
    <>
      <ol className="mb-3 flex gap-1.5">
        {steps.map((entry) => (
          <li
            key={entry.key}
            aria-current={entry.key === step.key ? "step" : undefined}
            className={`grid size-6 place-items-center rounded-full ${
              entry.done
                ? "bg-[#ffc93c] text-[#1a1a4a]"
                : entry.key === step.key
                  ? "bg-[#2a2ad1] dark:bg-white"
                  : "bg-[#1a1a6a]/15 dark:bg-white/20"
            }`}
          >
            {entry.done && <CheckIcon aria-hidden="true" strokeWidth={3.5} className="size-4" />}
            <span className="sr-only">
              {entry.title}
              {entry.done ? ", done" : ""}
            </span>
          </li>
        ))}
      </ol>
      <p className="text-xl leading-tight font-semibold sm:text-2xl">{step.title}</p>
      <p className="mt-1 text-base leading-snug sm:text-lg">
        {onPage ? step.onPageDescription : step.description}
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-x-1 gap-y-1">
        {onPage ? (
          <button type="button" className={mainButtonClass} onClick={() => pointAt(step.key)}>
            Show me
          </button>
        ) : (
          <StepAction step={step} />
        )}
        {canSkip && (
          <button
            type="button"
            className={quietButtonClass}
            onClick={() => setSkipped((current) => [...current, step.key])}
          >
            Later
          </button>
        )}
        <button type="button" className={quietButtonClass} onClick={onHide}>
          Hide
        </button>
      </div>
    </>
  );
}
