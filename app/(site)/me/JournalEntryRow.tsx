"use client";

import { useState } from "react";
import Link from "next/link";
import JournalMarkdown from "./JournalMarkdown";
import JournalEntryEditForm from "./JournalEntryEditForm";
import { displayLogTitle, logDateLabel, previewLog, timeAgo } from "./logFormat";
import { deleteJournalAction } from "@/app/actions/me";
import { Button } from "@/components/ui/button";

export type LogEntry = {
  id: string;
  title: string;
  content: string;
  entryDate: string;
  projectId: string | null;
  project: { id: string; title: string; approved: boolean } | null;
  imageUrls: string[];
  capturedSeconds: number | null;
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
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const { title, auto } = displayLogTitle(entry.title);
  const iso =
    entry.entryDate.length <= 10
      ? `${entry.entryDate}T12:00:00Z`
      : entry.entryDate;
  const { text: preview, truncated } = previewLog(entry.content, 30);

  return (
    <li className="border border-govuk-grey-2 bg-white p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3
            className={`font-inconsolata text-base font-bold leading-tight ${
              auto ? "text-govuk-grey-4" : "text-govuk-black"
            }`}
          >
            {title}
          </h3>
          {showProject && entry.project && (
            <Link
              href="/me"
              className="mt-1 inline-block font-inconsolata text-[0.65rem] font-bold uppercase tracking-[0.1em] text-govuk-blue underline underline-offset-4 hover:text-govuk-blue-hover"
            >
              {entry.project.title}
            </Link>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {!entry.project?.approved && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setEditing((e) => !e)}
            >
              {editing ? "cancel" : "edit"}
            </Button>
          )}
          <form
            action={async (formData) => {
              if (!window.confirm("Delete this journal entry?")) return;
              const result = await deleteJournalAction(formData);
              setDeleteError(result?.error ?? null);
            }}
          >
            <input type="hidden" name="journalId" value={entry.id} />
            <Button
              type="submit"
              variant="outline"
              size="sm"
              className="text-govuk-red hover:text-govuk-red-dark"
            >
              delete
            </Button>
          </form>
          {deleteError && (
            <p role="alert" className="mt-2 text-xs font-semibold text-govuk-red">
              {deleteError}
            </p>
          )}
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
        <div className="mt-2 text-sm leading-relaxed text-govuk-black">
          <JournalMarkdown content={entry.content} />
        </div>
      ) : (
        <div className="mt-2">
          <p className="break-words text-sm leading-relaxed text-govuk-black">
            {preview}
            <span className="text-govuk-grey-4">…</span>
          </p>
          <Button
            type="button"
            variant="link"
            size="sm"
            onClick={() => setOpen(true)}
            className="mt-1.5 font-inconsolata text-[0.65rem] font-bold uppercase tracking-[0.12em] text-govuk-blue"
          >
            read more
          </Button>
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
                className="h-28 border border-govuk-grey-2 object-cover"
              />
            </li>
          ))}
        </ul>
      )}

      <p className="mt-3 flex flex-wrap items-baseline gap-x-2 font-inconsolata text-[0.62rem] uppercase tracking-[0.14em] text-govuk-grey-4">
        <span suppressHydrationWarning>{logDateLabel(iso)}</span>
        <span aria-hidden="true">/</span>
        <span suppressHydrationWarning>{timeAgo(iso)} ago</span>
        {entry.capturedSeconds !== null && entry.capturedSeconds > 0 && (
          <>
            <span aria-hidden="true">/</span>
            <span className="text-govuk-grey-4">
              {entry.capturedSeconds < 60
                ? `${entry.capturedSeconds}s`
                : `${Math.floor(entry.capturedSeconds / 60)} min`}{" "}
              claimed
            </span>
          </>
        )}
      </p>
    </li>
  );
}