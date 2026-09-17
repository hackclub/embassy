"use client";

import { useState } from "react";
import JournalMarkdown from "./JournalMarkdown";
import JournalEntryEditForm from "./JournalEntryEditForm";
import { displayLogTitle, logDateLabel, previewLog, timeAgo } from "./logFormat";
import { deleteJournalAction } from "@/app/actions/me";

export type ProjectLog = {
  id: string;
  title: string;
  content: string;
  entryDate: string;
  imageUrls: string[];
};

export default function PreviousLogs({
  projectId,
  projects,
  logs,
}: {
  projectId: string;
  projects: { id: string; title: string }[];
  logs: ProjectLog[];
}) {
  const [editingId, setEditingId] = useState<string | null>(null);

  if (logs.length === 0) {
    return (
      <p className="jrnl-prev jrnl-prev--empty">
        No devlogs for this project yet — the first one goes in the sheet
        above.
      </p>
    );
  }

  return (
    <section className="jrnl-prev" aria-label="Previous devlogs">
      <span className="jrnl-meta-label">Previous devlogs</span>
      <ul className="jrnl-prev-list" role="list">
        {logs.map((log) =>
          editingId === log.id ? (
            <li key={log.id} className="jrnl-prev-card jrnl-prev-card--editing">
              <JournalEntryEditForm
                entry={{
                  id: log.id,
                  title: log.title,
                  content: log.content,
                  projectId,
                  imageUrls: log.imageUrls,
                }}
                projects={projects}
                onCancelled={() => setEditingId(null)}
                onSaved={() => setEditingId(null)}
              />
            </li>
          ) : (
            <LogCard
              key={log.id}
              log={log}
              onEdit={() => setEditingId(log.id)}
            />
          ),
        )}
      </ul>
    </section>
  );
}

function LogCard({
  log,
  onEdit,
}: {
  log: ProjectLog;
  onEdit: () => void;
}) {
  const [open, setOpen] = useState(false);

  const { title, auto } = displayLogTitle(log.title);
  const iso =
    log.entryDate.length <= 10
      ? `${log.entryDate}T12:00:00Z`
      : log.entryDate;
  const { text: preview, truncated } = previewLog(log.content, 24);

  return (
    <li className="jrnl-prev-card">
      <div className="jrnl-prev-card-head">
        <h4 className={auto ? "jrnl-prev-title is-auto" : "jrnl-prev-title"}>
          {title}
        </h4>
        <div className="jrnl-prev-actions">
          <button type="button" onClick={onEdit} className="jrnl-prev-btn">
            edit
          </button>
          <form
            action={async (formData) => {
              if (!window.confirm("Delete this journal entry?")) return;
              await deleteJournalAction(formData);
            }}
          >
            <input type="hidden" name="journalId" value={log.id} />
            <button
              type="submit"
              className="jrnl-prev-btn jrnl-prev-btn--danger"
            >
              delete
            </button>
          </form>
        </div>
      </div>
      <p className="jrnl-prev-meta">
        <span suppressHydrationWarning>{logDateLabel(iso)}</span>
        <span aria-hidden="true"> · </span>
        <span suppressHydrationWarning>{timeAgo(iso)} ago</span>
      </p>
      {open || !truncated ? (
        <div className="jrnl-md jrnl-prev-body">
          <JournalMarkdown content={log.content} />
        </div>
      ) : (
        <p className="jrnl-prev-preview">
          {preview}
          <span>…</span>{" "}
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="jrnl-prev-btn jrnl-prev-link"
          >
            read more
          </button>
        </p>
      )}
    </li>
  );
}