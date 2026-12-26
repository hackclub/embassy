"use client";

import { useState } from "react";
import JournalMarkdown from "@/app/(admin)/admin/journals/JournalMarkdown";
import { slickPanelClass as panelClass } from "../cardFinish";
import { formatSeconds } from "./formatSeconds";
import { runJournalAction } from "./runJournalAction";
import type { JournalEntryData } from "./journalTypes";
import { deleteJournalEntry } from "@/app/actions/journal";
import { signedOutDeleteMessage } from "@/lib/journalSignedOut";

function ClipChips({ entry }: { entry: JournalEntryData }) {
  return (
    <ul role="list" className="flex flex-wrap gap-2">
      {entry.lapses.map((clip) => (
        <li
          key={clip.id}
          className="rounded-lg border border-black/10 bg-black/[0.03] px-2.5 py-1 text-xs tabular-nums dark:border-white/10 dark:bg-white/[0.05]"
        >
          Lapse · {clip.name || "Untitled timelapse"} ·{" "}
          {formatSeconds(clip.durationSeconds)}
        </li>
      ))}
    </ul>
  );
}

export default function JournalEntryList({
  entries,
  onEdit,
  onDeleted,
}: {
  entries: JournalEntryData[];
  onEdit: (entry: JournalEntryData) => void;
  onDeleted: () => void;
}) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<{
    id: string;
    text: string;
  } | null>(null);

  async function remove(entry: JournalEntryData) {
    if (!window.confirm(`Delete "${entry.title}"?`)) return;
    setDeleteError(null);
    setBusyId(entry.id);
    const result = await runJournalAction(() => deleteJournalEntry(entry.id), {
      failed: "Could not delete. Try again.",
      signedOut: signedOutDeleteMessage,
    });
    setBusyId(null);
    if (result.error) {
      setDeleteError({ id: entry.id, text: result.error });
      return;
    }
    onDeleted();
  }

  if (entries.length === 0) {
    return (
      <p className="text-sm text-govuk-text-muted">
        No entries yet. After your first build session, add one with its Lapse
        attached.
      </p>
    );
  }

  return (
    <ol role="list" className="space-y-6">
      {entries.map((entry) => (
        <li key={entry.id} className={`${panelClass} p-5 sm:p-7`}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="min-w-0 text-lg font-bold break-words">{entry.title}</h2>
            <span className="text-sm tabular-nums text-govuk-text-muted">
              {entry.entryDateLabel}
            </span>
          </div>

          <div className="mt-2">
            <JournalMarkdown markdown={entry.content} />
          </div>

          {entry.imageUrls.length > 0 && (
            <ul role="list" className="mt-3 flex flex-wrap gap-2">
              {entry.imageUrls.map((imageUrl, imageIndex) => (
                <li key={imageUrl}>
                  <a
                    href={imageUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-govuk-blue"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={imageUrl}
                      alt={`Photo ${imageIndex + 1} for ${entry.title}`}
                      loading="lazy"
                      className="h-24 rounded-lg border border-black/10 object-cover dark:border-white/10"
                    />
                  </a>
                </li>
              ))}
            </ul>
          )}

          {(entry.lapses.length > 0 || entry.unrecordedSeconds > 0) && (
            <div className="mt-4 space-y-2 rounded-xl border border-black/10 p-3 dark:border-white/10">
              <p className="text-sm tabular-nums">
                <span className="font-semibold">
                  {formatSeconds(entry.entrySeconds)}
                </span>{" "}
                counted for this entry
                {entry.lapses.length > 0
                  ? ` · ${formatSeconds(entry.lapseSeconds)} from Lapse`
                  : ""}
                {entry.unrecordedSeconds > 0
                  ? ` · ${formatSeconds(entry.unrecordedSeconds)} not recorded on Lapse`
                  : ""}
              </p>
              {entry.lapses.length > 0 && <ClipChips entry={entry} />}
              {entry.unrecordedSeconds > 0 && (
                <p className="text-xs text-govuk-text-muted">
                  Time without a Lapse may be cut by reviewers.
                </p>
              )}
            </div>
          )}

          {entry.editable ? (
            <div className="mt-4 flex flex-wrap items-center gap-4 border-t border-black/10 pt-3 dark:border-white/10">
              <button
                type="button"
                onClick={() => onEdit(entry)}
                className="text-sm underline underline-offset-4 hover:opacity-80 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-govuk-blue"
              >
                Edit
              </button>
              <button
                type="button"
                onClick={() => void remove(entry)}
                disabled={busyId === entry.id}
                className="text-sm text-govuk-red underline underline-offset-4 hover:opacity-80 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-govuk-blue disabled:opacity-50"
              >
                {busyId === entry.id ? "Deleting…" : "Delete"}
              </button>
            </div>
          ) : (
            entry.lockedReason && (
              <p className="mt-4 border-t border-black/10 pt-3 text-xs text-govuk-text-muted dark:border-white/10">
                {entry.lockedReason}
              </p>
            )
          )}
          {deleteError?.id === entry.id && (
            <p role="alert" className="mt-2 text-sm font-bold text-govuk-red">
              {deleteError.text}
            </p>
          )}
        </li>
      ))}
    </ol>
  );
}
