"use client";

import { useActionState, useEffect, useState } from "react";
import PixelButton from "./skin/PixelButton";
import AutoGrowTextarea from "./AutoGrowTextarea";
import ImageUpload from "./ImageUpload";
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
    hackatimeProject?: string | null;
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
  const [linkedHackatime, setLinkedHackatime] = useState(
    defaultValues?.hackatimeProject ?? null,
  );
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

  const options =
    linkedHackatime && !hackatimeProjects.includes(linkedHackatime)
      ? [linkedHackatime, ...hackatimeProjects]
      : hackatimeProjects;

  const labelCls = modern ? "gl-label" : "pix-label";
  const textCls = modern ? "gl-input" : "pix-field";
  const areaCls = modern ? "gl-textarea" : "pix-field";
  const selCls = modern ? "gl-select" : "pix-field";
  const muted = "(optional)";

  return (
    <form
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
          rows={4}
          defaultValue={defaultValues?.description}
          className={areaCls}
        />
      </div>

      <div className={modern ? "gl-field" : undefined}>
        <label htmlFor={`project-hackatime-${projectId ?? "new"}`} className={labelCls}>
          Hackatime project{" "}
          <span className="font-normal text-pix-ink/50">
            (you can link one later)
          </span>
        </label>
        {loadingProjects ? (
          <select
            disabled
            aria-busy="true"
            className={selCls}
            style={{ opacity: 0.6 }}
          >
            <option value="">Loading hackatime projects...</option>
          </select>
        ) : options.length > 0 || linkedHackatime ? (
          <select
            id={`project-hackatime-${projectId ?? "new"}`}
            name="hackatimeProject"
            value={linkedHackatime ?? ""}
            onChange={(e) => {
              const value = e.target.value;
              setLinkedHackatime(value || null);
              if (value) setTitle(value);
            }}
            className={selCls}
          >
            <option value="">-- None Selected --</option>
            {options.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        ) : (
          <select disabled className={selCls} style={{ opacity: 0.6 }}>
            <option value="">Hackatime not connected...</option>
          </select>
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
