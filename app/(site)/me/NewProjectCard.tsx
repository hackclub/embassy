"use client";

import { useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { createProjectAction } from "@/app/actions/me";
import { slickPanelClass, slickPillClass } from "./cardFinish";
import NewProjectButton from "./NewProjectButton";

function NewProjectDraft({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const createKey = useRef<string>(null);

  async function create() {
    const trimmed = title.trim();
    if (trimmed.length < 2) {
      setError("Enter a name (at least 2 characters)");
      return;
    }
    setPending(true);
    setError(null);
    try {
      const formData = new FormData();
      formData.set("title", trimmed);
      // one key per card so a retry cannot create the project twice
      formData.set("createKey", (createKey.current ??= crypto.randomUUID()));
      const result = await createProjectAction(undefined, formData);
      if (result?.savedId) {
        router.replace(
          `/me/projects?created=${encodeURIComponent(result.savedId)}`,
          {
            scroll: false,
          },
        );
        return;
      }
      setError(result?.error ?? "Couldn't create project. Try again.");
    } catch {
      setError("Couldn't create project. Check your connection and try again.");
    }
    setPending(false);
  }

  return (
    <form
      className={`${slickPanelClass} rounded-md! relative flex flex-col overflow-hidden`}
      data-new-project
      aria-label="New project"
      onSubmit={(event) => {
        event.preventDefault();
        if (!pending) void create();
      }}
    >
      <div className="flex aspect-[16/9] items-center justify-center border-b border-black/10 bg-black/[0.04] text-xs text-govuk-text-muted dark:border-white/10 dark:bg-white/[0.04]">
        new project
      </div>
      <div className="flex flex-1 flex-col px-3.5 pt-3 pb-3">
        <label htmlFor="new-project-title" className="sr-only">
          Project name
        </label>
        <input
          id="new-project-title"
          className="w-full rounded-lg border border-black/12 bg-black/[0.035] px-2.5 py-1.5 text-sm text-govuk-black placeholder:text-govuk-text-muted focus:border-govuk-black focus:outline-none dark:border-white/12 dark:bg-white/[0.04] dark:text-white dark:focus:border-white/60"
          value={title}
          maxLength={80}
          placeholder="Project name"
          autoFocus
          autoComplete="off"
          disabled={pending}
          aria-invalid={error ? true : undefined}
          aria-describedby="new-project-help"
          onChange={(event) => {
            setTitle(event.target.value);
            setError(null);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") onClose();
          }}
        />
        {error ? (
          <p
            id="new-project-help"
            role="alert"
            className="mt-1 text-xs font-bold text-govuk-red"
          >
            {error}
          </p>
        ) : (
          <p
            id="new-project-help"
            className="mt-1 text-xs text-govuk-text-muted"
          >
            Name it now. You can add the details later.
          </p>
        )}
        <div className="mt-auto flex items-center gap-1.5 pt-3">
          <button
            type="submit"
            disabled={pending}
            className={`${slickPillClass} disabled:opacity-50`}
          >
            {pending ? "Creating…" : "Create"}
          </button>
          <button
            type="button"
            onClick={onClose}
            disabled={pending}
            className={`${slickPillClass} disabled:opacity-50`}
          >
            Cancel
          </button>
        </div>
      </div>
    </form>
  );
}

export default function NewProjectCard() {
  const router = useRouter();
  const params = useSearchParams();
  if (!params.get("ship")) return <NewProjectButton />;

  const close = () => {
    const next = new URLSearchParams(params.toString());
    next.delete("ship");
    const query = next.toString();
    router.replace(`/me/projects${query ? `?${query}` : ""}`, {
      scroll: false,
    });
  };

  return <NewProjectDraft onClose={close} />;
}
