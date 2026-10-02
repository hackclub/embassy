"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import PixelButton from "./skin/PixelButton";
import AutoGrowTextarea from "./AutoGrowTextarea";
import ImageUpload from "./ImageUpload";
import { saveProjectDraft } from "./projectDraft";
import {
  createProjectAction,
  updateProjectAction,
  type MeFormState,
} from "@/app/actions/me";

interface ProjectFormProps {
  projectId?: string;
  modern?: boolean;
  defaultValues?: {
    title?: string;
    description?: string;
    githubUrl?: string;
    demoUrl?: string;
    hackatimeProjects?: string[];
    aiDeclaration?: string;
    thumbnailUrl?: string | null;
  };
  onSuccess?: () => void;
}

export default function ProjectForm({
  projectId,
  modern = false,
  defaultValues,
  onSuccess,
}: ProjectFormProps) {
  const [state, formAction, pending] = useActionState<MeFormState, FormData>(
    projectId ? updateProjectAction : createProjectAction,
    undefined,
  );

  const [title, setTitle] = useState(defaultValues?.title ?? "");
  const [thumbnail, setThumbnail] = useState<string[]>(
    defaultValues?.thumbnailUrl ? [defaultValues.thumbnailUrl] : [],
  );
  const [linkedHackatime, setLinkedHackatime] = useState<string[]>(
    defaultValues?.hackatimeProjects ?? [],
  );
  const [pickerOpen, setPickerOpen] = useState(false);
  const pickerRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [hackatimeProjects, setHackatimeProjects] = useState<string[]>([]);
  const [loadingProjects, setLoadingProjects] = useState(true);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/hackatime/projects")
      .then((res) => (res.ok ? res.json() : Promise.resolve({ projects: [] })))
      .then((data: { projects?: string[] }) => {
        if (cancelled) return;
        setHackatimeProjects(data.projects ?? []);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setLoadingProjects(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (state?.ok) onSuccess?.();
  }, [state, onSuccess]);

  useEffect(() => {
    if (!pickerOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(event.target as Node)) {
        setPickerOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPickerOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [pickerOpen]);

  // Already-linked names stay selectable even if Hackatime no longer lists them.
  const options = [
    ...new Set([...linkedHackatime, ...hackatimeProjects].filter(Boolean)),
  ].sort((a, b) => a.localeCompare(b));

  const MAX_HACKATIME_PROJECTS = 10;
  const atLimit = linkedHackatime.length >= MAX_HACKATIME_PROJECTS;

  function toggleHackatime(name: string, checked: boolean) {
    setLinkedHackatime((current) =>
      checked
        ? [...current, name]
        : current.filter((n) => n !== name),
    );
  }

  /**
   * Stash the in-progress form before the Hackatime OAuth round-trip: the link
   * is a full navigation that unmounts this dialog. Edit forms skip it, since
   * there is no edit dialog to restore them into.
   */
  function stashDraft() {
    if (projectId) return;
    const form = formRef.current;
    const text = (name: string): string | undefined => {
      if (!form) return undefined;
      const value = new FormData(form).get(name);
      return typeof value === "string" && value.trim() ? value : undefined;
    };
    saveProjectDraft({
      title: title.trim() || undefined,
      description: text("description"),
      githubUrl: text("githubUrl"),
      demoUrl: text("demoUrl"),
      aiDeclaration: text("aiDeclaration"),
      thumbnailUrl: thumbnail[0] ?? null,
      hackatimeProjects:
        linkedHackatime.length > 0 ? linkedHackatime : undefined,
    });
  }

  const labelCls = modern ? "gl-label" : "pix-label";
  const textCls = modern ? "gl-input" : "pix-field";
  const areaCls = modern ? "gl-textarea" : "pix-field";
  const selCls = modern ? "gl-select" : "pix-field";
  const muted = "(optional)";

  return (
    <form
      ref={formRef}
      action={formAction}
      className={modern ? "gl-form" : "text-left space-y-4"}
      noValidate
    >
      {projectId && <input type="hidden" name="projectId" value={projectId} />}

      <div className={modern ? "gl-field" : undefined}>
        <label
          htmlFor={`project-title-${projectId ?? "new"}`}
          className={labelCls}
        >
          Project title
        </label>
        <input
          id={`project-title-${projectId ?? "new"}`}
          name="title"
          type="text"
          required
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className={textCls}
        />
      </div>

      <div className={modern ? "gl-field" : undefined}>
        <label
          htmlFor={`project-description-${projectId ?? "new"}`}
          className={labelCls}
        >
          Description{" "}
          <span className="font-normal text-pix-ink/50">
            (you can add one later)
          </span>
        </label>
        <AutoGrowTextarea
          id={`project-description-${projectId ?? "new"}`}
          name="description"
          rows={2}
          defaultValue={defaultValues?.description}
          className={areaCls}
        />
      </div>

      <div className={modern ? "gl-field" : undefined}>
        <span className={labelCls} id={`project-hackatime-${projectId ?? "new"}`}>
          Hackatime projects{" "}
          <span className="font-normal text-pix-ink/50">
            (select all that this project covers)
          </span>
        </span>
        {/* Tells the server the picker has rendered, so an empty selection means
            "deselected all" rather than "not loaded yet". Saving mid-load
            would otherwise wipe the linked projects. */}
        <input
          type="hidden"
          name="hackatimeProjectsReady"
          value={loadingProjects || options.length === 0 ? "0" : "1"}
        />
        {loadingProjects ? (
          <p className={selCls} style={{ opacity: 0.6 }} aria-busy="true">
            Loading hackatime projects...
          </p>
        ) : options.length > 0 ? (
          <>
            <div ref={pickerRef} className="relative">
              <button
                type="button"
                aria-expanded={pickerOpen}
                aria-controls={`hackatime-picker-${projectId ?? "new"}`}
                aria-labelledby={`project-hackatime-${projectId ?? "new"}`}
                onClick={() => setPickerOpen((v) => !v)}
                className={`${selCls} flex w-full items-center justify-between gap-2 text-left`}
              >
                <span className="min-w-0 flex-1 truncate">
                  {linkedHackatime.length === 0
                    ? "Select Hackatime projects..."
                    : linkedHackatime.join(", ")}
                </span>
                <span aria-hidden="true">{pickerOpen ? "▴" : "▾"}</span>
              </button>
              {/* Stay mounted while closed so checked boxes still submit. */}
              <ul
                id={`hackatime-picker-${projectId ?? "new"}`}
                hidden={!pickerOpen}
                className="absolute inset-x-0 top-full z-10 mt-1 flex max-h-48 flex-col gap-1 overflow-y-auto border border-pix-ink/20 bg-white p-2"
              >
                {options.map((name) => {
                  const checked = linkedHackatime.includes(name);
                  return (
                    <li key={name}>
                      <label className="flex items-center gap-2 font-inconsolata text-sm">
                        <input
                          type="checkbox"
                          name="hackatimeProject"
                          value={name}
                          checked={checked}
                          disabled={!checked && atLimit}
                          onChange={(e) => toggleHackatime(name, e.target.checked)}
                        />
                        <span className="overflow-wrap-anywhere">{name}</span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </div>
            {atLimit && (
              <p className="mt-1 font-inconsolata text-xs text-pix-ink/60">
                {MAX_HACKATIME_PROJECTS} selected — the maximum.
              </p>
            )}
          </>
        ) : (
          <div className="flex flex-col items-start gap-2">
            <p className={selCls} style={{ opacity: 0.6 }}>
              Hackatime not connected — link it to track time on this project.
            </p>
            {/* Plain anchor, not a submit: clicking leaves for the OAuth flow
                (stashDraft runs first via onClick) without submitting. */}
            {modern ? (
              <a
                href="/api/hackatime/authorize"
                onClick={stashDraft}
                className="gl-btn-primary self-start no-underline"
              >
                Link Hackatime
              </a>
            ) : (
              <a
                href="/api/hackatime/authorize"
                onClick={stashDraft}
                className="font-inconsolata text-sm font-bold uppercase tracking-wide text-pix-purple underline decoration-2 underline-offset-4"
              >
                Link Hackatime
              </a>
            )}
          </div>
        )}
      </div>

      <div className={modern ? "gl-field" : undefined}>
        <label
          htmlFor={`project-github-${projectId ?? "new"}`}
          className={labelCls}
        >
          Code URL{" "}
          <span className="font-normal text-pix-ink/50">
            (a git repository link; you can add it later)
          </span>
        </label>
        <input
          id={`project-github-${projectId ?? "new"}`}
          name="githubUrl"
          type="url"
          placeholder="https://github.com/you/your-project"
          defaultValue={defaultValues?.githubUrl}
          className={textCls}
        />
      </div>

      <div className={modern ? "gl-field" : undefined}>
        <label
          htmlFor={`project-demo-${projectId ?? "new"}`}
          className={labelCls}
        >
          Demo URL{" "}
          <span className="font-normal text-pix-ink/50">
            (you can add one later)
          </span>
        </label>
        <input
          id={`project-demo-${projectId ?? "new"}`}
          name="demoUrl"
          type="url"
          placeholder="https://your-project.demo.dev"
          defaultValue={defaultValues?.demoUrl}
          className={textCls}
        />
      </div>

      <div className={modern ? "gl-field" : undefined}>
        <ImageUpload
          prefix="thumbnails"
          label="Thumbnail"
          hint="required to submit for review"
          max={1}
          value={thumbnail}
          onChange={setThumbnail}
          fieldClass={textCls}
          labelClass={labelCls}
        />
        {thumbnail[0] && (
          <input type="hidden" name="thumbnailUrl" value={thumbnail[0]} />
        )}
      </div>

      <div className={modern ? "gl-field" : undefined}>
        <label htmlFor={`project-ai-${projectId ?? "new"}`} className={labelCls}>
          AI declaration <span className="font-normal text-pix-ink/50">{muted}</span>
        </label>
        <AutoGrowTextarea
          id={`project-ai-${projectId ?? "new"}`}
          name="aiDeclaration"
          rows={3}
          defaultValue={defaultValues?.aiDeclaration}
          placeholder="If you used AI to help build this, say how here (e.g. which tools, for what)."
          className={areaCls}
        />
      </div>

      {state?.error &&
        (modern ? (
          <p role="alert" className="gl-error">
            <span aria-hidden="true">▲</span>
            <span>{state.error}</span>
          </p>
        ) : (
          <p
            role="alert"
            className="border-l-4 border-pix-magenta bg-pix-magenta/10 px-3 py-2 font-semibold text-pix-magenta"
          >
            {state.error}
          </p>
        ))}

      {modern ? (
        <button
          type="submit"
          className="gl-btn-primary self-start"
          disabled={pending}
        >
          {pending ? "Saving…" : projectId ? "Save changes" : "Create project"}
        </button>
      ) : (
        <PixelButton type="submit" disabled={pending} cols={8} count={32}>
          {pending ? "Saving..." : projectId ? "Save changes" : "Create project"}
        </PixelButton>
      )}
    </form>
  );
}
