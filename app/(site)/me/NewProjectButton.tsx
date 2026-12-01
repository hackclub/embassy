"use client";

import { useSearchParams } from "next/navigation";

export default function NewProjectButton() {
  const params = useSearchParams();

  const open = () => {
    const next = new URLSearchParams(params.toString());
    next.set("ship", "1");
    window.history.pushState(null, "", `/me/projects?${next.toString()}`);
  };

  return (
    <button
      type="button"
      onClick={open}
      data-tour="new-project"
      aria-label="Create project"
      className="group flex h-full min-h-56 flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-black/15 font-polysans text-govuk-text-muted transition-colors hover:border-black/30 hover:bg-white/50 hover:text-govuk-black focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-govuk-blue dark:border-white/15 dark:hover:border-white/30 dark:hover:bg-white/[0.04] dark:hover:text-white"
    >
      <span
        aria-hidden="true"
        className="flex size-11 items-center justify-center rounded-full bg-black/[0.05] text-2xl leading-none transition-transform group-hover:scale-105 dark:bg-white/[0.07]"
      >
        +
      </span>
      <span className="text-sm">New project</span>
    </button>
  );
}
