"use client";

import { useActionState, useEffect, useState } from "react";
import { updateJournalAction, type MeFormState } from "@/app/actions/me";
import { cleanLogTitle } from "./logFormat";

const inputClass = "pix-field";

type JournalEntryData = {
  id: string;
  title: string;
  content: string;
  entryDate: string;
  projectId: string | null;
};

export default function JournalEntryEditForm({
  entry,
  projects,
  onCancelled,
  onSaved,
}: {
  entry: JournalEntryData;
  projects: { id: string; title: string }[];
  onCancelled: () => void;
  onSaved: () => void;
}) {
  const [state, formAction, pending] = useActionState<MeFormState, FormData>(
    updateJournalAction,
    undefined,
  );
  const [content, setContent] = useState(entry.content);
  const [touched, setTouched] = useState(false);
  const contentLength = content.trim().length;
  const tooShort = touched && contentLength < 10;

  useEffect(() => {
    if (state?.ok) onSaved();
  }, [state, onSaved]);

  return (
    <form action={formAction} className="space-y-4" noValidate>
      <input type="hidden" name="journalId" value={entry.id} />

      <div>
        <label htmlFor={`journal-entry-project-${entry.id}`} className="pix-label">
          Project
        </label>
        <select
          id={`journal-entry-project-${entry.id}`}
          name="projectId"
          required
          defaultValue={entry.projectId ?? ""}
          className={inputClass}
        >
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.title}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label htmlFor={`journal-entry-title-${entry.id}`} className="pix-label">
          Header <span className="font-normal normal-case tracking-normal opacity-50">(optional)</span>
        </label>
        <input
          id={`journal-entry-title-${entry.id}`}
          name="title"
          type="text"
          defaultValue={cleanLogTitle(entry.title)}
          className={inputClass}
        />
      </div>

      <div>
        <label htmlFor={`journal-entry-date-${entry.id}`} className="pix-label">
          Entry date
        </label>
        <input
          id={`journal-entry-date-${entry.id}`}
          name="entryDate"
          type="date"
          required
          defaultValue={entry.entryDate}
          className={inputClass}
        />
      </div>

      <div>
        <label htmlFor={`journal-entry-content-${entry.id}`} className="pix-label">
          What did you work on?
        </label>
        <textarea
          id={`journal-entry-content-${entry.id}`}
          name="content"
          rows={8}
          required
          value={content}
          onChange={(e) => setContent(e.target.value)}
          onBlur={() => setTouched(true)}
          className={`${inputClass} ${tooShort ? "border-4 border-pix-magenta" : ""}`}
        />
        {contentLength > 0 && contentLength < 10 && (
          <p className="mt-2 text-sm font-semibold text-pix-magenta">
            {10 - contentLength} more character{10 - contentLength === 1 ? "" : "s"} needed
          </p>
        )}
      </div>

      {state?.error && (
        <p role="alert" className="border-l-4 border-pix-magenta bg-pix-magenta/10 px-3 py-2 font-semibold text-pix-magenta">
          {state.error}
        </p>
      )}

      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={pending || contentLength < 10}
          className="pix-btn pix-btn--sm"
        >
          <span className="pix-btn__label">
            {pending ? "Saving..." : "Save changes"}
          </span>
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={onCancelled}
          className="font-inconsolata text-sm font-semibold text-pix-ink/50 underline underline-offset-4 hover:text-black"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}