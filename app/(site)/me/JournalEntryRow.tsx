"use client";

import { useState } from "react";
import Link from "next/link";
import JournalMarkdown from "./JournalMarkdown";
import JournalEntryEditForm from "./JournalEntryEditForm";
import type { LapseEvidenceItem } from "@/lib/journal-lapse";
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
  lapseIds: string[];
  lapseEvidence: LapseEvidenceItem[];
  /** Seconds of Hackatime time this entry claimed; null when unmeasured. */
  capturedSeconds: number | null;
};

export default function JournalEntryRow({
  entry,
  projects,
  showProject = true,
  takenLapseIds = [],
}: {
  entry: LogEntry;
  projects: { id: string; title: string }[];
  showProject?: boolean;
  takenLapseIds?: string[];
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
              href="/me"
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
              // The action refuses entries that claimed Hackatime time, so the reason has to
              // reach the maker.
              const result = await deleteJournalAction(formData);
              setDeleteError(result?.error ?? null);
            }}
          >
            <input type="hidden" name="journalId" value={entry.id} />
            <button type="submit" className="pix-action pix-action--magenta">
              delete
            </button>
          </form>
          {deleteError && (
            <p role="alert" className="mt-2 text-xs font-semibold text-pix-magenta">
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
              lapseIds: entry.lapseIds,
              lapseEvidence: entry.lapseEvidence.map((l) => ({ id: l.id, title: l.title })),
            }}
            projects={projects}
            takenIds={takenLapseIds}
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

      {entry.lapseEvidence.length > 0 && !editing && (
        <ul className="mt-3 grid gap-2 sm:grid-cols-2" role="list" aria-label="Attached lapses">
          {entry.lapseEvidence.map((lapse) => {
            const href = lapse.playbackUrl ?? `https://lapse.hackclub.com/timelapse/${lapse.id}`;
            return (
              <li key={lapse.id}>
                <a
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group flex items-center gap-3 border-2 border-pix-ink/20 bg-pix-ink p-2 text-left"
                >
                  {lapse.thumbnailUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={lapse.thumbnailUrl}
                      alt=""
                      loading="lazy"
                      className="h-14 w-20 shrink-0 border border-pix-ink/30 object-cover"
                    />
                  ) : (
                    <span aria-hidden="true" className="flex h-14 w-20 shrink-0 items-center justify-center border border-pix-ink/30 text-lg">
                      ⏳
                    </span>
                  )}
                  <span className="min-w-0">
                    <span className="block truncate font-inconsolata text-xs font-bold text-pix-ink">
                      {lapse.title}
                    </span>
                    <span className="block font-inconsolata text-[0.62rem] uppercase tracking-[0.12em] text-pix-lilac group-hover:text-pix-yellow">
                      watch lapse ↗
                    </span>
                  </span>
                </a>
              </li>
            );
          })}
        </ul>
      )}

      {entry.lapseEvidence.length === 0 && entry.lapseIds.length > 0 && !editing && (
        <p className="mt-3 font-inconsolata text-[0.62rem] uppercase tracking-[0.14em] text-pix-ink/50">
          {entry.lapseIds.length} {entry.lapseIds.length === 1 ? "lapse" : "lapses"} attached ·{" "}
          <a
            href="/api/lapse/authorize"
            className="underline underline-offset-4 hover:text-pix-ink"
          >
            reconnect Lapse to preview
          </a>
        </p>
      )}

      <p className="mt-3 flex flex-wrap items-baseline gap-x-2 font-inconsolata text-[0.62rem] uppercase tracking-[0.14em] text-pix-ink/50">
        <span suppressHydrationWarning>{logDateLabel(iso)}</span>
        <span aria-hidden="true">/</span>
        <span suppressHydrationWarning>{timeAgo(iso)} ago</span>
        {entry.capturedSeconds !== null && entry.capturedSeconds > 0 && (
          <>
            <span aria-hidden="true">/</span>
            <span className="text-pix-ink/70">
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
