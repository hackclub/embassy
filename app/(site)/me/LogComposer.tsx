"use client";

import { useEffect, useId, useRef, useState, useActionState } from "react";
import { createJournalAction, type MeFormState } from "@/app/actions/me";
import AutoGrowTextarea from "./AutoGrowTextarea";
import InlineImageButton from "./InlineImageButton";
import JournalMarkdown from "./JournalMarkdown";
import LapsePicker from "./LapsePicker";
import PixelButton from "./skin/PixelButton";
import { useImagePaste } from "./useImagePaste";

export default function LogComposer({
  projectId,
  projects,
  tall = false,
  takenLapseIds = [],
  onSuccess,
}: {
  projectId?: string;
  projects?: { id: string; title: string }[];
  tall?: boolean;
  /** Lapse IDs already attached to other journals — offered as taken in the picker. */
  takenLapseIds?: string[];
  onSuccess?: () => void;
}) {
  const [state, action, pending] = useActionState<MeFormState, FormData>(
    createJournalAction,
    undefined,
  );

  // Remounting ComposerForm on success clears its controlled title/content. Keyed
  // on the saved row's id, not state.ok — that message repeats across saves, so
  // the form stays mounted with its old text and submit re-posts a duplicate.
  useEffect(() => {
    if (state?.ok) onSuccess?.();
  }, [state, onSuccess]);

  return (
    <div className="space-y-3">
      <ComposerForm
        key={state?.savedId ?? "idle"}
        action={action}
        pending={pending}
        error={state?.error}
        projectId={projectId}
        projects={projects}
        tall={tall}
        takenLapseIds={takenLapseIds}
      />
      {/* The saved message is the only confirmation a maker gets — the entry
          list is ordered newest-first, so a new entry lands above the fold. */}
      {state?.ok && (
        <p role="status" className="gl-note">
          {state.ok}
        </p>
      )}
    </div>
  );
}

function ComposerForm({
  action,
  pending,
  error,
  projectId,
  projects,
  tall,
  takenLapseIds,
}: {
  action: (formData: FormData) => void;
  pending: boolean;
  error?: string;
  projectId?: string;
  projects?: { id: string; title: string }[];
  tall: boolean;
  takenLapseIds: string[];
}) {
  const [content, setContent] = useState("");
  const [title, setTitle] = useState("");
  const [tab, setTab] = useState<"write" | "preview">("write");
  const contentId = useId();
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const len = content.trim().length;
  const ready = len >= 10;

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

  return (
    <section className="jrnl-sheet" aria-label="Build journal entry">
      <form action={action} className="jrnl-form" noValidate>
        <div className="jrnl-meta">
          {projectId ? (
            <input type="hidden" name="projectId" value={projectId} />
          ) : null}
          {projects && projects.length > 0 && (
            <label className="jrnl-for">
              <span className="jrnl-meta-label">Journaling for</span>
              <select
                name="projectId"
                required
                defaultValue={projects[0]!.id}
                className="jrnl-project"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="jrnl-tabs" role="tablist" aria-label="Composer view">
            {(["write", "preview"] as const).map((t) => (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={tab === t}
                onClick={() => setTab(t)}
                className={tab === t ? "jrnl-tab jrnl-tab--on" : "jrnl-tab"}
              >
                {t}
              </button>
            ))}
          </div>
        </div>

        <div className="jrnl-doc">
          <label htmlFor={`${contentId}-header`} className="jrnl-meta-label">
            Entry title
          </label>
          <input
            id={`${contentId}-header`}
            name="title"
            type="text"
            required
            maxLength={120}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Shipped the login flow"
            className="jrnl-title"
          />
        </div>

        <div className="jrnl-page">
          {tab === "write" ? (
            <AutoGrowTextarea
              ref={areaRef}
              id={contentId}
              name="content"
              required
              rows={tall ? 12 : 5}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              onPaste={(e) => void onPaste(e)}
              placeholder={
                "- shipped the login flow\n- fixed two bugs\n- broke staging (again)"
              }
              className="jrnl-body"
              aria-label="Journal entry, markdown supported"
            />
          ) : (
            <div className="jrnl-body jrnl-body--read" aria-live="polite">
              {len === 0 ? (
                <p className="jrnl-empty">Nothing to preview yet.</p>
              ) : (
                <div className="jrnl-md">
                  <JournalMarkdown content={content} />
                </div>
              )}
            </div>
          )}
        </div>

        <div className="jrnl-tools">
          <InlineImageButton ghost onInsert={insertAtCursor} />
          <LapsePicker takenIds={takenLapseIds} />
          <span className="jrnl-tools-note" aria-live="polite">
            {pasting
              ? "uploading pasted image…"
              : pasteError
                ? pasteError
                : "drag, paste, or attach screenshots"}
          </span>
          <span className="jrnl-count" data-ready={ready}>
            {len === 0
              ? "markdown · 10 characters min"
              : ready
                ? `${len} characters`
                : `${10 - len} more to log`}
          </span>
        </div>

        <div className="jrnl-foot">
          <span className="me-primary-actions inline-flex">
            <PixelButton type="submit" disabled={pending || !ready}>
              {pending ? "Logging…" : "Log entry"}
            </PixelButton>
          </span>
        </div>

        {error && (
          <p role="alert" className="jrnl-error">
            <span aria-hidden="true">▲</span>
            <span>{error}</span>
          </p>
        )}
      </form>
    </section>
  );
}
