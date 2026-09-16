"use client";

import { useState } from "react";
import Link from "next/link";
import JournalMarkdown from "./JournalMarkdown";
import JournalEntryEditForm from "./JournalEntryEditForm";
import { displayLogTitle, logDateLabel, previewLog, timeAgo } from "./logFormat";
import { deleteJournalAction } from "@/app/actions/me";

export type LogEntry = {
  id: string;
  title: string;
  content: string;
  /** ISO date or datetime of the entry */
  entryDate: string;
  projectId: string | null;
  project: { id: string; title: string } | null;
  imageUrls: string[];
};

export default function JournalEntryRow({
  entry,
  projects,
  showProject = true,
}: {
  entry: LogEntry;
  projects: { id: string; title: string }[];
  showProject?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState(false);

  const { title, auto } = displayLogTitle(entry.title);
  const iso =
    entry.entryDate.length <= 10
      ? `${entry.entryDate}T12:00:00Z`
      : entry.entryDate;
  const { text: preview, truncated } = previewLog(entry.content, 30);

  return (
    <li className="pix-card p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3
            className={`font-inconsolata text-base font-bold leading-tight ${
              auto ? "text-pix-ink/70" : "text-pix-ink"
            }`}
          >
            {title}
          </h3>
          {showProject && entry.project && (
            <Link
              href="/me/projects"
              className="mt-1 inline-block font-inconsolata text-[0.65rem] font-bold uppercase tracking-[0.1em] text-pix-yellow underline decoration-pix-yellow/40 underline-offset-4 hover:text-pix-ink hover:decoration-pix-ink/40"
            >
              {entry.project.title}
            </Link>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => setEditing((e) => !e)}
            className="pix-action pix-action--muted"
          >
            {editing ? "cancel" : "edit"}
          </button>
          <form
            action={async (formData) => {
              if (!window.confirm("Delete this journal entry?")) return;
              await deleteJournalAction(formData);
            }}
          >
            <input type="hidden" name="journalId" value={entry.id} />
            <button type="submit" className="pix-action pix-action--magenta">
              delete
            </button>
          </form>
        </div>
      </div>

      {editing ? (
        <div className="mt-4">
          <JournalEntryEditForm
            entry={{
              id: entry.id,
              title: entry.title,
              content: entry.content,
              entryDate: entry.entryDate.slice(0, 10),
              projectId: entry.projectId,
              imageUrls: entry.imageUrls,
            }}
            projects={projects}
            onCancelled={() => setEditing(false)}
            onSaved={() => setEditing(false)}
          />
        </div>
      ) : open || !truncated ? (
        <div className="pix-md mt-2 text-sm text-pix-ink/75">
          <JournalMarkdown content={entry.content} />
        </div>
      ) : (
        <div className="mt-2">
          <p className="text-sm leading-relaxed text-pix-ink/75">
            {preview}
            <span className="text-pix-ink/40">…</span>
          </p>
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="mt-1.5 font-inconsolata text-[0.65rem] font-bold uppercase tracking-[0.12em] text-pix-lilac underline underline-offset-4 hover:text-pix-yellow"
          >
            read more
          </button>
        </div>
      )}

      {entry.imageUrls.length > 0 && !editing && (
        <ul className="mt-3 flex flex-wrap gap-2" role="list">
          {entry.imageUrls.map((url) => (
            <li key={url}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={url}
                alt="Journal entry attachment"
                loading="lazy"
                className="h-28 border-2 border-pix-ink/20 object-cover"
              />
            </li>
          ))}
        </ul>
      )}

      <p className="mt-3 flex flex-wrap items-baseline gap-x-2 font-inconsolata text-[0.62rem] uppercase tracking-[0.14em] text-pix-ink/50">
        <span suppressHydrationWarning>{logDateLabel(iso)}</span>
        <span aria-hidden="true">/</span>
        <span suppressHydrationWarning>{timeAgo(iso)} ago</span>
      </p>
    </li>
  );
}
