"use client";

import { useActionState, useEffect } from "react";
import {
  submitProjectAction,
  type SubmitFormState,
} from "@/app/actions/submissions";
import type { ProjectCardData } from "./ProjectCard";
import PixelButton from "./skin/PixelButton";

const inputClass =
  "pix-field";

export default function SubmitForm({
  project,
  onSuccess,
}: {
  project: ProjectCardData;
  onSuccess?: () => void;
}) {
  const [state, formAction, pending] = useActionState<
    SubmitFormState,
    FormData
  >(submitProjectAction, undefined);

  const link = project.githubUrl ?? project.demoUrl;

  useEffect(() => {
    if (state?.ok) onSuccess?.();
  }, [state, onSuccess]);

  return (
    <form action={formAction} className="space-y-4" noValidate>
      <input type="hidden" name="projectId" value={project.id} />

      <div className="space-y-2 border-2 border-pix-ink/15 bg-pix-ink/5 p-4">
        <h3 className="font-bold">{project.title}</h3>
        {project.description ? (
          <p className="line-clamp-3 text-sm leading-relaxed text-pix-ink/50">
            {project.description}
          </p>
        ) : (
          <p className="text-sm italic text-pix-ink/50">No description.</p>
        )}
        {link ? (
          <p className="text-sm font-semibold break-all text-pix-purple">{link}</p>
        ) : (
          <p className="text-sm italic text-pix-ink/50">
            No code or demo link yet — add one in “Edit” before submitting.
          </p>
        )}
      </div>

      {!project.hackatimeProject && (
        <p className="border-l-4 border-pix-purple bg-pix-purple/10 px-3 py-2 text-sm font-semibold">
          This project isn’t linked to a Hackatime project — no hours will be
          snapshotted, so you’d get 0 credits on acceptance. Add one in “Edit”
          first.
        </p>
      )}

      <div>
        <label
          htmlFor={`note-for-reviewer-${project.id}`}
          className="pix-label"
        >
          Note to reviewer{" "}
          <span className="font-normal text-pix-ink/50">(optional)</span>
        </label>
        <textarea
          id={`note-for-reviewer-${project.id}`}
          name="noteForReviewer"
          rows={4}
          placeholder="Anything the reviewer should know — what to look at, how you built it, what's still rough..."
          className={inputClass}
        />
      </div>

      <p className="text-sm text-pix-ink/50">
        Submitting snapshots your tracked hours on the linked Hackatime project
        (from the start date onward) so reviewers can award credits against a
        consistent number.
      </p>

      {state?.error && (
        <p
          role="alert"
          className="border-l-4 border-pix-magenta bg-pix-magenta/10 px-3 py-2 font-semibold text-pix-magenta"
        >
          {state.error}
        </p>
      )}
      {state?.ok && (
        <p className="border-l-4 border-pix-blue bg-pix-blue/10 px-3 py-2 font-semibold">
          {state.ok}
        </p>
      )}

      <PixelButton type="submit" disabled={pending} cols={10} count={40}>
        {pending ? "Submitting..." : "Submit for review"}
      </PixelButton>
    </form>
  );
}
