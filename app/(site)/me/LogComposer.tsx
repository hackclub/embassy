"use client";

import { useId, useRef, useState, useActionState } from "react";
import { createJournalAction, type MeFormState } from "@/app/actions/me";
import InlineImageButton from "./InlineImageButton";
import JournalMarkdown from "./JournalMarkdown";
import { useImagePaste } from "./useImagePaste";

export default function LogComposer({
  projectId,
  projects,
  tall = false,
}: {
  projectId?: string;
  projects?: { id: string; title: string }[];
  tall?: boolean;
}) {
  const [state, action, pending] = useActionState<MeFormState, FormData>(
    createJournalAction,
    undefined,
  );

  return (
    <div key={state?.ok ?? "idle"}>
      <ComposerForm
        action={action}
        pending={pending}
        error={state?.error}
        projectId={projectId}
        projects={projects}
        tall={tall}
      />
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
}: {
  action: (formData: FormData) => void;
  pending: boolean;
  error?: string;
  projectId?: string;
  projects?: { id: string; title: string }[];
  tall: boolean;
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
    <div className="gl-form">
      <div className="-mt-1 flex items-center justify-between gap-3">
        <p className="gl-subtitle">What did you build today?</p>
        <div className="flex gap-1" role="tablist" aria-label="Composer view">
          {(["write", "preview"] as const).map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={`font-inconsolata text-[0.65rem] font-bold uppercase tracking-[0.12em] underline underline-offset-4 ${
                tab === t
                  ? "text-pix-yellow"
                  : "text-pix-ink/50 hover:text-pix-ink"
              }`}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      <form action={action} className="gl-form" noValidate>
        {projectId && <input type="hidden" name="projectId" value={projectId} />}
        {projects && projects.length > 0 && (
          <div className="gl-field">
            <label htmlFor={`${contentId}-project`} className="gl-label">
              Project
            </label>
            <select
              id={`${contentId}-project`}
              name="projectId"
              required
              defaultValue={projects[0]!.id}
              className="gl-select"
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="gl-field">
          <label htmlFor={`${contentId}-header`} className="gl-label">
            Title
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
            className="gl-input"
          />
        </div>
        <div className="gl-field">
          <div className="flex items-center justify-between gap-3">
            <label htmlFor={contentId} className="gl-label">
              What happened
            </label>
            <InlineImageButton ghost onInsert={insertAtCursor} />
          </div>
          {tab === "write" ? (
            <>
              <textarea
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
                className="gl-textarea"
              />
              {pasting && (
                <p className="gl-hint" aria-live="polite">
                  Uploading pasted image…
                </p>
              )}
              {pasteError && (
                <p role="alert" className="text-sm font-semibold text-pix-magenta">
                  {pasteError}
                </p>
              )}
            </>
          ) : (
            <div
              className={`gl-preview${tall ? " gl-preview--tall" : ""}`}
              aria-live="polite"
            >
              {len === 0 ? (
                <p className="text-pix-ink/40">Nothing to preview yet.</p>
              ) : (
                <div className="pix-md text-sm text-pix-ink/75">
                  <JournalMarkdown content={content} />
                </div>
              )}
            </div>
          )}
        </div>
        <div className="gl-row">
          <p className="gl-hint">
            {len === 0
              ? "Markdown welcome · 10 characters minimum"
              : ready
                ? `${len} characters`
                : `${10 - len} more to log`}
          </p>
          <button
            type="submit"
            className="gl-btn-primary"
            disabled={pending || !ready}
          >
            {pending ? "Logging…" : "Log entry"}
          </button>
        </div>
        {error && (
          <p role="alert" className="gl-error">
            <span aria-hidden="true">▲</span>
            <span>{error}</span>
          </p>
        )}
      </form>
    </div>
  );
}
