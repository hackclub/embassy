"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import JournalEntryForm from "./journalEntryForm";
import JournalEntryList from "./journalEntryList";
import type { JournalEntryData } from "./journalTypes";
import { slickPanelClass as panelClass } from "../cardFinish";

const introCopy =
  "Every time you work on this project, record it with Lapse and write a journal entry with that Lapse attached. Time without a Lapse may be cut.";
const lockedCopy =
  "This project is under review, so its journal can't be changed right now.";
const addButtonClass =
  "rounded-xl bg-strong px-5 py-3 font-polysans text-sm font-medium text-on-strong shadow-[0_1px_2px_rgba(0,0,0,0.08)] transition-opacity hover:opacity-85 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-govuk-blue";

export default function JournalPanel({
  projectId,
  entries,
  journalLocked,
}: {
  projectId: string;
  entries: JournalEntryData[];
  journalLocked: boolean;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState<JournalEntryData | null>(null);
  const [formOpen, setFormOpen] = useState(false);

  function openCreate() {
    setEditing(null);
    setFormOpen(true);
  }

  function openEdit(entry: JournalEntryData) {
    setEditing(entry);
    setFormOpen(true);
  }

  function closeForm() {
    setFormOpen(false);
    setEditing(null);
  }

  return (
    <>
      <div className="mb-4 mt-3 flex flex-wrap items-end justify-between gap-4">
        <h1 className="font-pixel-hackers text-4xl leading-[0.95] text-govuk-black sm:text-5xl">
          Journal
        </h1>
        {!journalLocked && !formOpen && (
          <button type="button" onClick={openCreate} className={addButtonClass}>
            Add an entry
          </button>
        )}
      </div>
      <p className="mb-6 max-w-2xl text-sm text-govuk-text-muted">
        {introCopy}
      </p>
      {journalLocked && (
        <p
          role="note"
          className="mb-6 rounded-xl bg-black/[0.04] px-4 py-3 text-sm dark:bg-white/[0.05]"
        >
          {lockedCopy}
        </p>
      )}
      {formOpen && (
        <section
          aria-label={editing ? "Edit journal entry" : "New journal entry"}
          className={`${panelClass} mb-6 p-5 sm:p-7`}
        >
          <div className="project-sheet">
            <JournalEntryForm
              key={editing?.id ?? "new"}
              projectId={projectId}
              entry={editing}
              onDone={() => {
                closeForm();
                router.refresh();
              }}
              onCancel={closeForm}
            />
          </div>
        </section>
      )}
      <JournalEntryList
        entries={entries}
        onEdit={openEdit}
        onDeleted={() => router.refresh()}
      />
    </>
  );
}
