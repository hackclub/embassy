"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { updateJournalAction, type MeFormState } from "@/app/actions/me";
import { cleanLogTitle } from "./logFormat";
import InlineImageButton from "./InlineImageButton";
import LapsePicker from "./LapsePicker";
import { useImagePaste } from "./useImagePaste";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

const fieldClass =
  "border-govuk-grey-2 bg-white text-govuk-black focus-visible:border-govuk-blue";
const labelClass = "text-sm font-bold text-govuk-black";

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

  const lapseInitial = [
    ...entry.lapseEvidence.map((l) => ({ id: l.id, title: l.title })),
    ...entry.lapseIds
      .filter((id) => !entry.lapseEvidence.some((l) => l.id === id))
      .map((id) => ({ id, title: `Lapse ${id.slice(0, 6)}` })),
  ];

  return (
    <form action={formAction} className="space-y-4" noValidate>
      <input type="hidden" name="journalId" value={entry.id} />

      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`journal-entry-project-${entry.id}`} className={labelClass}>
          Project
        </Label>
        <select
          id={`journal-entry-project-${entry.id}`}
          name="projectId"
          required
          defaultValue={entry.projectId ?? ""}
          className={`h-9 w-full rounded-lg border border-govuk-grey-2 bg-white px-2 text-sm text-govuk-black focus-visible:border-govuk-blue focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-govuk-blue`}
        >
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.title}
            </option>
          ))}
        </select>
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`journal-entry-title-${entry.id}`} className={labelClass}>
          Header <span className="font-normal text-govuk-grey-4">(optional)</span>
        </Label>
        <Input
          id={`journal-entry-title-${entry.id}`}
          name="title"
          type="text"
          defaultValue={cleanLogTitle(entry.title)}
          className={fieldClass}
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`journal-entry-date-${entry.id}`} className={labelClass}>
          Entry date
        </Label>
        <Input
          id={`journal-entry-date-${entry.id}`}
          name="entryDate"
          type="date"
          required
          defaultValue={entry.entryDate}
          className={fieldClass}
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-3">
          <Label htmlFor={`journal-entry-content-${entry.id}`} className={labelClass}>
            What did you work on?
          </Label>
          <InlineImageButton onInsert={insertAtCursor} />
        </div>
        <Textarea
          ref={areaRef}
          id={`journal-entry-content-${entry.id}`}
          name="content"
          rows={8}
          required
          value={content}
          onChange={(e) => setContent(e.target.value)}
          onPaste={(e) => void onPaste(e)}
          onBlur={() => setTouched(true)}
          className={`${fieldClass} ${tooShort ? "border-govuk-red border-2" : ""}`}
        />
        {pasting && (
          <p className="text-sm font-semibold text-govuk-grey-4" aria-live="polite">
            Uploading pasted image…
          </p>
        )}
        {pasteError && (
          <p role="alert" className="text-sm font-semibold text-govuk-red">
            {pasteError}
          </p>
        )}
        {contentLength > 0 && contentLength < 10 && (
          <p className="text-sm font-semibold text-govuk-red">
            {10 - contentLength} more character{10 - contentLength === 1 ? "" : "s"} needed
          </p>
        )}
      </div>

      <div className="flex flex-col gap-1.5">
        <span className={labelClass}>Evidence</span>
        <div className="flex flex-wrap items-center gap-3">
          <InlineImageButton onInsert={insertAtCursor} />
          <LapsePicker initialItems={lapseInitial} takenIds={takenIds} />
        </div>
      </div>

      {state?.error && (
        <p
          role="alert"
          className="border-l-4 border-govuk-red bg-govuk-grey-1 px-3 py-2 font-semibold text-govuk-black"
        >
          {state.error}
        </p>
      )}

      <div className="flex items-center gap-3">
        <Button
          type="submit"
          disabled={pending || contentLength < 10}
          className="rounded-none bg-govuk-green text-govuk-white hover:bg-govuk-green-dark"
        >
          {pending ? "Saving..." : "Save changes"}
        </Button>
        <Button
          type="button"
          disabled={pending}
          variant="link"
          onClick={onCancelled}
          className="text-govuk-blue"
        >
          Cancel
        </Button>
      </div>
    </form>
  );
}