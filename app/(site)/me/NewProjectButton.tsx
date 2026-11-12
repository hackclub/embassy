"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";

export default function NewProjectButton({
  variant = "pill",
}: {
  variant?: "pill" | "tile";
}) {
  const router = useRouter();
  const params = useSearchParams();

  const open = () => {
    const next = new URLSearchParams(params.toString());
    next.set("ship", "1");
    router.push(`/me/projects?${next.toString()}`);
  };

  if (variant === "tile") {
    return (
      <button
        type="button"
        onClick={open}
        aria-haspopup="dialog"
        data-tour="new-project"
        className="flex min-h-[210px] flex-col items-center justify-center gap-2.5 border border-govuk-grey-2 bg-white p-4 text-center hover:bg-govuk-grey-1"
      >
        <span className="font-inconsolata text-sm font-bold uppercase tracking-[0.12em] text-govuk-black">
          create project
        </span>
        <span className="font-inconsolata text-[0.65rem] uppercase tracking-[0.08em] text-govuk-grey-4">
          link a repo · import from hackatime
        </span>
      </button>
    );
  }

  return (
    <Button
      size="lg"
      onClick={open}
      data-tour="new-project"
      className="rounded-none bg-govuk-green text-govuk-white hover:bg-govuk-green-dark"
    >
      create project
    </Button>
  );
}
