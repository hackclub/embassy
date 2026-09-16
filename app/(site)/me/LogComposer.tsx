"use client";

import { useId, useState, useActionState } from "react";
import { createJournalAction, type MeFormState } from "@/app/actions/me";

export default function LogComposer({
  projectId,
  projects,
}: {
  projectId?: string;
  projects?: { id: string; title: string }[];
}) {
  const [state, action, pending] = useActionState<MeFormState, FormData>(
    createJournalAction,
    undefined,
  );

  return (
    <div key={state?.ok ?? "idle"}>
      <ComposerForm
        action={action}
        pending={pending}
        error={state?.error}
        projectId={projectId}
        projects={projects}
      />
    </div>
  );
}

function ComposerForm({
  action,
  pending,
  error,
  projectId,
  projects,
}: {
  action: (formData: FormData) => void;
  pending: boolean;
  error?: string;
  projectId?: string;
  projects?: { id: string; title: string }[];
}) {
  const [content, setContent] = useState("");
  const [title, setTitle] = useState("");
  const contentId = useId();
  const len = content.trim().length;
  const ready = len >= 10;

  return (
    <div className="gl-form">
      <p className="gl-subtitle -mt-1">What did you build today?</p>

      <form action={action} className="gl-form" noValidate>
        {projectId && <input type="hidden" name="projectId" value={projectId} />}
        {projects && projects.length > 0 && (
          <div className="gl-field">
            <label htmlFor={`${contentId}-project`} className="gl-label">
              Project
            </label>
            <select
              id={`${contentId}-project`}
              name="projectId"
              required
              defaultValue={projects[0]!.id}
              className="gl-select"
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="gl-field">
          <label htmlFor={`${contentId}-header`} className="gl-label">
            Title
          </label>
          <input
            id={`${contentId}-header`}
            name="title"
            type="text"
            required
            maxLength={120}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Shipped the login flow"
            className="gl-input"
          />
        </div>
        <div className="gl-field">
          <label htmlFor={contentId} className="gl-label">
            What happened
          </label>
          <textarea
            id={contentId}
            name="content"
            required
            rows={5}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder={
              "- shipped the login flow\n- fixed two bugs\n- broke staging (again)"
            }
            className="gl-textarea"
          />
        </div>
        <div className="gl-row">
          <p className="gl-hint">
            {len === 0
              ? "Markdown welcome · 10 characters minimum"
              : ready
                ? `${len} characters`
                : `${10 - len} more to log`}
          </p>
          <button
            type="submit"
            className="gl-btn-primary"
            disabled={pending || !ready}
          >
            {pending ? "Logging…" : "Log entry"}
          </button>
        </div>
        {error && (
          <p role="alert" className="gl-error">
            <span aria-hidden="true">▲</span>
            <span>{error}</span>
          </p>
        )}
      </form>
    </div>
  );
}
