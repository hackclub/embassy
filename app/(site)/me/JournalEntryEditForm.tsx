"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { updateJournalAction, type MeFormState } from "@/app/actions/me";
import { cleanLogTitle } from "./logFormat";
import InlineImageButton from "./InlineImageButton";
import LapsePicker from "./LapsePicker";
import { useImagePaste } from "./useImagePaste";

const inputClass = "pix-field";

type JournalEntryData = {
  id: string;
  title: string;
  content: string;
  entryDate: string;
  projectId: string | null;
  imageUrls: string[];
  lapseIds: string[];
  lapseEvidence: { id: string; title: string }[];
};

export default function JournalEntryEditForm({
  entry,
  projects,
  takenIds = [],
  onCancelled,
  onSaved,
}: {
  entry: JournalEntryData;
  projects: { id: string; title: string }[];
  takenIds?: string[];
  onCancelled: () => void;
  onSaved: () => void;
}) {
  const [state, formAction, pending] = useActionState<MeFormState, FormData>(
    updateJournalAction,
    undefined,
  );
  const [content, setContent] = useState(entry.content);
  const [touched, setTouched] = useState(false);
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const contentLength = content.trim().length;
  const tooShort = touched && contentLength < 10;

  useEffect(() => {
    if (state?.ok) onSaved();
  }, [state, onSaved]);

  function insertAtCursor(markdown: string) {
    const el = areaRef.current;
    if (!el) {
      setContent((c) => (c ? `${c}\n\n${markdown}\n` : `${markdown}\n`));
      return;
    }
    const start = el.selectionStart ?? content.length;
    const end = el.selectionEnd ?? content.length;
    const next = `${content.slice(0, start)}\n\n${markdown}\n${content.slice(end)}`;
    setContent(next);
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + markdown.length + 3;
      el.setSelectionRange(pos, pos);
    });
  }

  const { onPaste, pasting, pasteError } = useImagePaste(insertAtCursor);

  // Attachments resolved to evidence keep their real titles; IDs that could not
  // be resolved (Lapse was down at save time) are kept as plain chips so saving
  // an edit can never silently drop them.
  const lapseInitial = [
    ...entry.lapseEvidence.map((l) => ({ id: l.id, title: l.title })),
    ...entry.lapseIds
      .filter((id) => !entry.lapseEvidence.some((l) => l.id === id))
      .map((id) => ({ id, title: `Lapse ${id.slice(0, 6)}` })),
  ];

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
        <div className="flex items-center justify-between gap-3">
          <label htmlFor={`journal-entry-content-${entry.id}`} className="pix-label">
            What did you work on?
          </label>
          <InlineImageButton onInsert={insertAtCursor} />
        </div>
        <textarea
          ref={areaRef}
          id={`journal-entry-content-${entry.id}`}
          name="content"
          rows={8}
          required
          value={content}
          onChange={(e) => setContent(e.target.value)}
          onPaste={(e) => void onPaste(e)}
          onBlur={() => setTouched(true)}
          className={`${inputClass} ${tooShort ? "border-4 border-pix-magenta" : ""}`}
        />
        {pasting && (
          <p className="mt-1 text-sm font-semibold text-pix-ink/50" aria-live="polite">
            Uploading pasted image…
          </p>
        )}
        {pasteError && (
          <p role="alert" className="mt-1 text-sm font-semibold text-pix-magenta">
            {pasteError}
          </p>
        )}
        {contentLength > 0 && contentLength < 10 && (
          <p className="mt-2 text-sm font-semibold text-pix-magenta">
            {10 - contentLength} more character{10 - contentLength === 1 ? "" : "s"} needed
          </p>
        )}
      </div>

      <div>
        <span className="pix-label">Evidence</span>
        <div className="mt-1 flex flex-wrap items-center gap-3">
          <InlineImageButton onInsert={insertAtCursor} />
          <LapsePicker initialItems={lapseInitial} takenIds={takenIds} />
        </div>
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