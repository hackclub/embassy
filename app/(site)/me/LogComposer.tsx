"use client";

import { useEffect, useId, useRef, useState, useActionState } from "react";
import { createJournalAction, type MeFormState } from "@/app/actions/me";
import {
  saveJournalDraft,
  readJournalDraft,
  clearJournalDraft,
} from "./journalDraft";
import AutoGrowTextarea from "./AutoGrowTextarea";
import InlineImageButton from "./InlineImageButton";
import JournalMarkdown from "./JournalMarkdown";
import { useImagePaste } from "./useImagePaste";
import { Button } from "@/components/ui/button";

export default function LogComposer({
  projectId,
  projects,
  tall = false,
  onSuccess,
}: {
  projectId?: string;
  projects?: { id: string; title: string }[];
  tall?: boolean;
  onSuccess?: () => void;
}) {
  const [state, action, pending] = useActionState<MeFormState, FormData>(
    createJournalAction,
    undefined,
  );
  const [activeProjectId, setActiveProjectId] = useState(
    projectId ?? projects?.[0]?.id ?? "",
  );

  useEffect(() => {
    if (state?.ok) onSuccess?.();
  }, [state, onSuccess]);

  return (
    <div className="space-y-3">
      <ComposerForm
        action={action}
        pending={pending}
        error={state?.error}
        savedId={state?.savedId}
        projectId={projectId}
        projects={projects}
        activeProjectId={activeProjectId}
        onSelectProjectId={setActiveProjectId}
        tall={tall}
      />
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
  savedId,
  projectId,
  projects,
  activeProjectId,
  onSelectProjectId,
  tall,
}: {
  action: (formData: FormData) => void;
  pending: boolean;
  error?: string;
  savedId?: string;
  projectId?: string;
  projects?: { id: string; title: string }[];
  activeProjectId: string;
  onSelectProjectId: (id: string) => void;
  tall: boolean;
}) {
  const [content, setContent] = useState(
    () => readJournalDraft(activeProjectId)?.content ?? "",
  );
  const [title, setTitle] = useState(
    () => readJournalDraft(activeProjectId)?.title ?? "",
  );
  const [tab, setTab] = useState<"write" | "preview">("write");
  const contentId = useId();
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const lastSavedId = useRef(savedId);
  const len = content.trim().length;
  const ready = len >= 10;

  // a fresh entry clears the draft and the form; switching projects loads that
  // project's draft instead
  useEffect(() => {
    if (savedId && savedId !== lastSavedId.current) {
      lastSavedId.current = savedId;
      if (activeProjectId) clearJournalDraft(activeProjectId);
      setTitle("");
      setContent("");
      return;
    }
    setTitle(readJournalDraft(activeProjectId)?.title ?? "");
    setContent(readJournalDraft(activeProjectId)?.content ?? "");
  }, [savedId, activeProjectId]);

  function setBoth(nextTitle: string, nextContent: string) {
    setTitle(nextTitle);
    setContent(nextContent);
    if (activeProjectId) {
      saveJournalDraft(activeProjectId, {
        title: nextTitle.trim() || undefined,
        content: nextContent.trim() || undefined,
      });
    }
  }

  function insertAtCursor(markdown: string) {
    const el = areaRef.current;
    let next: string;
    if (!el) {
      next = content ? `${content}\n\n${markdown}\n` : `${markdown}\n`;
    } else {
      const start = el.selectionStart ?? content.length;
      const end = el.selectionEnd ?? content.length;
      next = `${content.slice(0, start)}\n\n${markdown}\n${content.slice(end)}`;
    }
    setBoth(title, next);
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      const pos = (el.selectionStart ?? next.length) + markdown.length + 3;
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
                value={activeProjectId}
                onChange={(e) => onSelectProjectId(e.target.value)}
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
            onChange={(e) => setBoth(e.target.value, content)}
            placeholder="Shipped the login flow"
            className="jrnl-title"
          />
        </div>

        <input type="hidden" name="content" value={content} />
        <div className="jrnl-page">
          {tab === "write" ? (
            <AutoGrowTextarea
              ref={areaRef}
              id={contentId}
              rows={tall ? 12 : 5}
              value={content}
              onChange={(e) => setBoth(title, e.target.value)}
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
          <Button
            type="submit"
            disabled={pending || !ready}
            className="rounded-none bg-govuk-green text-govuk-white hover:bg-govuk-green-dark"
          >
            {pending ? "Logging…" : "Log entry"}
          </Button>
        </div>

        {error && (
          <p role="alert" className="jrnl-error">
            {error}
          </p>
        )}
      </form>
    </section>
  );
}