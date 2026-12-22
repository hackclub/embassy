"use client";

import { PlusIcon } from "lucide-react";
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
      className="flex h-full min-h-48 cursor-pointer items-center justify-center rounded-md border border-dashed border-black/25 bg-white/60 text-govuk-text-muted transition-colors hover:border-black/45 hover:bg-white hover:text-govuk-black focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-govuk-blue dark:border-white/25 dark:bg-white/[0.03] dark:text-white/70 dark:hover:border-white/45 dark:hover:bg-white/[0.07] dark:hover:text-white"
    >
      <PlusIcon aria-hidden="true" className="size-6" />
    </button>
  );
}
