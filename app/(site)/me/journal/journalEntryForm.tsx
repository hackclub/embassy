"use client";

import { useState } from "react";
import { unstable_rethrow } from "next/navigation";
import AutoGrowTextarea from "../AutoGrowTextarea";
import ImageUpload from "../ImageUpload";
import PendingLabel from "../PendingLabel";
import LapsePicker from "./lapsePicker";
import type { JournalEntryData } from "./journalTypes";
import { createJournalEntry, updateJournalEntry } from "@/app/actions/journal";

const maxImages = 8;
const maxUnrecordedMinutes = 24 * 60;

function todayIsoDate(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

export default function JournalEntryForm({
  projectId,
  entry,
  onDone,
  onCancel,
}: {
  projectId: string;
  entry: JournalEntryData | null;
  onDone: () => void;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState(entry?.title ?? "");
  const [content, setContent] = useState(entry?.content ?? "");
  const [entryDate, setEntryDate] = useState(entry?.isoDate ?? todayIsoDate());
  const [images, setImages] = useState<string[]>(entry?.imageUrls ?? []);
  const [timelapseIds, setTimelapseIds] = useState<string[]>(
    entry?.lapses.map((clip) => clip.id) ?? [],
  );
  const [unrecordedMinutes, setUnrecordedMinutes] = useState(
    String(Math.round((entry?.unrecordedSeconds ?? 0) / 60)),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    setError(null);
    const minutes = Math.round(Number(unrecordedMinutes));
    const fields = {
      title,
      content,
      entryDate,
      imageUrls: images,
      unrecordedSeconds: Number.isFinite(minutes)
        ? Math.max(0, Math.round(minutes * 60))
        : 0,
      timelapseIds,
    };
    let result: { error?: string };
    try {
      result = entry
        ? await updateJournalEntry({ entryId: entry.id, ...fields })
        : await createJournalEntry({ projectId, ...fields });
    } catch (failure) {
      // a signed out maker is redirected by throwing
      unstable_rethrow(failure);
      result = { error: "Could not save. Check your connection. Try again." };
    }
    setBusy(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    onDone();
  }

  return (
    <form
      className="gl-form text-left"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <div className="gl-field">
        <label htmlFor="journal-entry-title" className="gl-label">
          Title
        </label>
        <input
          id="journal-entry-title"
          name="title"
          type="text"
          required
          maxLength={120}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="What was this session about?"
          className="gl-input"
        />
      </div>

      <div className="gl-field">
        <label htmlFor="journal-entry-date" className="gl-label">
          Date
        </label>
        <input
          id="journal-entry-date"
          name="entryDate"
          type="date"
          required
          value={entryDate}
          onChange={(event) => setEntryDate(event.target.value)}
          className="gl-input"
        />
      </div>

      <div className="gl-field">
        <label htmlFor="journal-entry-content" className="gl-label">
          What did you do? <span className="gl-hint">(markdown works)</span>
        </label>
        <AutoGrowTextarea
          id="journal-entry-content"
          name="content"
          rows={5}
          required
          value={content}
          onChange={(event) => setContent(event.target.value)}
          placeholder="Say what you built, what went wrong, and what is on the desk in front of you."
          className="gl-textarea"
        />
      </div>

      <div className="gl-field">
        <ImageUpload
          prefix="journals"
          max={maxImages}
          label="Photos"
          hint="of the build, including ugly middle stages"
          value={images}
          onChange={setImages}
          labelClass="gl-label"
          fieldClass="gl-input"
        />
      </div>

      <div className="gl-field">
        <LapsePicker
          selected={timelapseIds}
          onChange={setTimelapseIds}
          editingEntryId={entry?.id ?? null}
        />
      </div>

      <div className="gl-field">
        <label htmlFor="journal-entry-unrecorded" className="gl-label">
          Time not recorded on Lapse (minutes){" "}
          <span className="gl-hint">(reviewers may cut it)</span>
        </label>
        <input
          id="journal-entry-unrecorded"
          name="unrecordedMinutes"
          type="number"
          min={0}
          max={maxUnrecordedMinutes}
          step={1}
          value={unrecordedMinutes}
          onChange={(event) => setUnrecordedMinutes(event.target.value)}
          className="gl-input"
        />
        <p className="gl-hint">
          Only for time you worked with no Lapse recording. The clips above
          count on their own.
        </p>
      </div>

      {error && (
        <p className="gl-error" role="alert">
          {error}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className="gl-btn-primary" disabled={busy}>
          <PendingLabel pending={busy}>
            {entry ? "Save entry" : "Add entry"}
          </PendingLabel>
        </button>
        <button
          type="button"
          onClick={onCancel}
          disabled={busy}
          className="text-sm text-govuk-text-muted underline underline-offset-4 hover:text-govuk-black focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-govuk-blue disabled:opacity-50 dark:hover:text-white"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
