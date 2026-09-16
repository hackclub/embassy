"use client";

import { useActionState, useEffect } from "react";
import {
  retryAriSendAction,
  submitProjectAction,
  type SubmitFormState,
} from "@/app/actions/submissions";
import type { ProjectCardData } from "./ProjectCard";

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

  useEffect(() => {
    if (state?.ok) onSuccess?.();
  }, [state, onSuccess]);

  return (
    <form action={formAction} className="gl-form" noValidate>
      <input type="hidden" name="projectId" value={project.id} />

      {!project.hackatimeProject && (
        <p className="gl-note gl-note--warn">
          This project isn’t linked to a Hackatime project — no hours will be
          snapshotted, so you’d get 0 credits on acceptance. Add one in “Edit”
          first.
        </p>
      )}

      {project.ariEnabled && !project.thumbnailUrl && (
        <p className="gl-note gl-note--warn">
          Add a thumbnail image in “Edit” — Ari requires one before review.
        </p>
      )}

      {project.ariSendError && (
        <AriRetry projectId={project.id} error={project.ariSendError} />
      )}

      {project.ariPhase && !project.ariSendError && (
        <p className="gl-note">
          With Ari: {project.ariPhase.replace(/_/g, " ")}
        </p>
      )}

      <div className="gl-field">
        <label
          htmlFor={`note-for-reviewer-${project.id}`}
          className="gl-label"
        >
          Note to reviewer <span className="opacity-50">(optional)</span>
        </label>
        <textarea
          id={`note-for-reviewer-${project.id}`}
          name="noteForReviewer"
          rows={4}
          placeholder="Anything the reviewer should know — what to look at, how you built it, what's still rough..."
          className="gl-textarea"
        />
      </div>

      <p className="gl-hint">
        Submitting snapshots your tracked hours on the linked Hackatime project
        (from the start date onward) so reviewers can award credits against a
        consistent number.
      </p>

      {state?.error && (
        <p role="alert" className="gl-error">
          <span aria-hidden="true">▲</span>
          <span>{state.error}</span>
        </p>
      )}
      {state?.ok && <p className="gl-note">{state.ok}</p>}

      <button type="submit" className="gl-btn-primary self-start" disabled={pending}>
        {pending ? "Submitting…" : "Submit for review"}
      </button>
    </form>
  );
}

function AriRetry({ projectId, error }: { projectId: string; error: string }) {
  const [state, formAction, pending] = useActionState<
    SubmitFormState,
    FormData
  >(retryAriSendAction, undefined);

  return (
    <div className="gl-error">
      <span aria-hidden="true">▲</span>
      <div>
        <p>Ari couldn’t take this submission: {error}</p>
        <form action={formAction} className="mt-2">
          <input type="hidden" name="projectId" value={projectId} />
          <button
            type="submit"
            disabled={pending}
            className="font-inconsolata text-xs font-bold uppercase tracking-[0.12em] text-pix-ink underline underline-offset-4 hover:text-pix-yellow disabled:opacity-50"
          >
            {pending ? "Retrying…" : "Retry sending to Ari"}
          </button>
        </form>
        {state?.error && (
          <p role="alert" className="mt-1">
            {state.error}
          </p>
        )}
        {state?.ok && <p className="mt-1">{state.ok}</p>}
      </div>
    </div>
  );
}
