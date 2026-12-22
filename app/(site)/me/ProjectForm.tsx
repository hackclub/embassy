"use client";

import { useActionState, useEffect, useMemo, useRef, useState } from "react";
import AutoGrowTextarea from "./AutoGrowTextarea";
import ImageUpload from "./ImageUpload";
import HackatimeProjectPicker from "./HackatimeProjectPicker";
import { Button } from "@/components/ui/button";
import { saveProjectDraft, type ProjectDraft } from "./projectDraft";
import { normalizeProjectTrack, type ProjectTrack } from "@/lib/project-track";
import PendingLabel from "./PendingLabel";
import { journalUrlHint } from "@/lib/journal-url";
import {
  createProjectAction,
  updateProjectAction,
  type MeFormState,
} from "@/app/actions/me";

interface ProjectFormProps {
  projectId?: string;
  modern?: boolean;
  mode?: "create" | "edit";
  defaultValues?: {
    title?: string;
    description?: string;
    githubUrl?: string;
    demoUrl?: string;
    journalUrl?: string;
    track?: string;
    hackatimeProjects?: string[];
    aiDeclaration?: string;
    thumbnailUrl?: string | null;
  };
  onSuccess?: (state?: MeFormState) => void;
  onDraftChange?: (draft: ProjectDraft) => void;
  thumbnailUrl?: string | null;
  zineUrl?: string | null;
}

export default function ProjectForm({
  projectId,
  modern = false,
  mode = "edit",
  defaultValues,
  onSuccess,
  onDraftChange,
  thumbnailUrl,
  zineUrl,
}: ProjectFormProps) {
  const [state, formAction, pending] = useActionState<MeFormState, FormData>(
    projectId ? updateProjectAction : createProjectAction,
    undefined,
  );
  // after a create the panel stays up until navigation lands, so keep the button locked
  const busy = pending || (!projectId && Boolean(state?.ok));
  const createKey = useRef<string>(null);
  const submit = (formData: FormData) => {
    if (!projectId)
      formData.set("createKey", (createKey.current ??= crypto.randomUUID()));
    formAction(formData);
  };

  const [title, setTitle] = useState(defaultValues?.title ?? "");
  const [description, setDescription] = useState(
    defaultValues?.description ?? "",
  );
  const [githubUrl, setGithubUrl] = useState(defaultValues?.githubUrl ?? "");
  const [demoUrl, setDemoUrl] = useState(defaultValues?.demoUrl ?? "");
  const [journalUrl, setJournalUrl] = useState(defaultValues?.journalUrl ?? "");
  // projects that already link a journal.md keep the old field
  const legacyJournal = Boolean(defaultValues?.journalUrl);
  const [track, setTrack] = useState<ProjectTrack>(
    normalizeProjectTrack(defaultValues?.track),
  );
  const [aiDeclaration, setAiDeclaration] = useState(
    defaultValues?.aiDeclaration ?? "",
  );
  const [ownThumbnail, setThumbnail] = useState<string[]>(
    defaultValues?.thumbnailUrl ? [defaultValues.thumbnailUrl] : [],
  );
  // the detail page uploads from its screenshot band and passes the url in
  const thumbnailControlled = thumbnailUrl !== undefined;
  const thumbnail = useMemo(
    () =>
      thumbnailControlled ? (thumbnailUrl ? [thumbnailUrl] : []) : ownThumbnail,
    [thumbnailControlled, thumbnailUrl, ownThumbnail],
  );
  const [linkedHackatime, setLinkedHackatime] = useState<string[]>(
    defaultValues?.hackatimeProjects ?? [],
  );
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok) onSuccess?.(state);
  }, [state, onSuccess]);

  const emitDraftRef = useRef(onDraftChange);
  useEffect(() => {
    emitDraftRef.current = onDraftChange;
  });
  useEffect(() => {
    emitDraftRef.current?.({
      title: title.trim() || undefined,
      description: description.trim() || undefined,
      githubUrl: githubUrl.trim() || undefined,
      demoUrl: demoUrl.trim() || undefined,
      aiDeclaration: aiDeclaration.trim() || undefined,
      thumbnailUrl: thumbnail[0] ?? null,
      hackatimeProjects:
        linkedHackatime.length > 0 ? linkedHackatime : undefined,
    });
  }, [
    title,
    description,
    githubUrl,
    demoUrl,
    aiDeclaration,
    thumbnail,
    linkedHackatime,
  ]);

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
      track,
      aiDeclaration: text("aiDeclaration"),
      thumbnailUrl: thumbnail[0] ?? null,
      hackatimeProjects:
        linkedHackatime.length > 0 ? linkedHackatime : undefined,
    });
  }

  const labelCls = modern ? "gl-label" : "text-sm font-bold text-govuk-black";
  const textCls = modern
    ? "gl-input"
    : "h-9 w-full rounded-lg border border-govuk-grey-2 bg-white px-2 text-sm text-govuk-black focus-visible:border-govuk-blue focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-govuk-blue";
  const areaCls = textCls;
  const hintCls = "mt-1 font-inconsolata text-xs text-govuk-grey-4";
  const muted = "(optional)";

  return (
    <form
      ref={formRef}
      action={submit}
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
          onChange={(event) => setTitle(event.target.value)}
          className={textCls}
        />
      </div>

      <div className={modern ? "gl-field" : undefined}>
        <label
          htmlFor={`project-description-${projectId ?? "new"}`}
          className={labelCls}
        >
          Description
        </label>
        <AutoGrowTextarea
          id={`project-description-${projectId ?? "new"}`}
          name="description"
          rows={2}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          placeholder="What does it do?"
          className={areaCls}
        />
      </div>

      <div data-guide="logTime">
        <HackatimeProjectPicker
          modern={modern}
          optional={track === "hardware"}
          projectTitle={title}
          selected={linkedHackatime}
          onChange={setLinkedHackatime}
          onLink={stashDraft}
          labelClass={labelCls}
          inputClass={textCls}
          hintClass={hintCls}
        />
      </div>

      <div className={modern ? "gl-field" : undefined}>
        <label
          className={labelCls}
          htmlFor={`project-track-${projectId ?? "new"}`}
        >
          Project type
        </label>
        <select
          id={`project-track-${projectId ?? "new"}`}
          name="track"
          value={track}
          onChange={(event) => setTrack(event.target.value as ProjectTrack)}
          className={textCls}
        >
          <option value="software">Software</option>
          <option value="hardware">Hardware</option>
        </select>
      </div>

      <div className={modern ? "gl-field" : undefined}>
        <label
          htmlFor={`project-github-${projectId ?? "new"}`}
          className={labelCls}
        >
          Code URL
        </label>
        <input
          id={`project-github-${projectId ?? "new"}`}
          name="githubUrl"
          type="url"
          placeholder="https://github.com/you/your-project"
          value={githubUrl}
          onChange={(event) => setGithubUrl(event.target.value)}
          className={textCls}
        />
      </div>

      {track === "software" && mode === "edit" && (
        <div className={modern ? "gl-field" : undefined}>
          <label
            htmlFor={`project-demo-${projectId ?? "new"}`}
            className={labelCls}
          >
            Demo URL{" "}
            <span className="font-normal text-govuk-grey-4">
              (software needs a working demo)
            </span>
          </label>
          <input
            id={`project-demo-${projectId ?? "new"}`}
            name="demoUrl"
            type="url"
            placeholder="https://your-project.demo.dev"
            value={demoUrl}
            onChange={(event) => setDemoUrl(event.target.value)}
            className={textCls}
          />
        </div>
      )}

      {track === "hardware" && mode === "edit" && legacyJournal && (
        <div className={modern ? "gl-field" : undefined}>
          <label
            htmlFor={`project-journal-${projectId ?? "new"}`}
            className={labelCls}
          >
            Journal URL{" "}
            <span className="font-normal text-govuk-grey-4">
              (the journal.md in your GitHub repo)
            </span>
          </label>
          <input
            id={`project-journal-${projectId ?? "new"}`}
            name="journalUrl"
            type="url"
            placeholder="https://github.com/you/your-project/blob/main/journal.md"
            value={journalUrl}
            onChange={(event) => setJournalUrl(event.target.value)}
            className={textCls}
          />
          <p className={hintCls}>{journalUrlHint}</p>
        </div>
      )}

      {track === "hardware" && mode === "edit" && !legacyJournal && (
        <div className={modern ? "gl-field" : undefined}>
          <p className={hintCls}>
            You journal in this project&apos;s Journal tab: every time you work,
            record it with Lapse and attach it to a journal entry. Time without a
            Lapse may be cut.
          </p>
        </div>
      )}

      {mode === "edit" && zineUrl !== undefined && (
        <input type="hidden" name="zineUrl" value={zineUrl ?? ""} />
      )}

      {mode === "edit" && thumbnailControlled && thumbnail[0] && (
        <input type="hidden" name="thumbnailUrl" value={thumbnail[0]} />
      )}

      {mode === "edit" && !thumbnailControlled && (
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
      )}

      {mode === "edit" && (
        <div className={modern ? "gl-field" : undefined}>
          <label
            htmlFor={`project-ai-${projectId ?? "new"}`}
            className={labelCls}
          >
            AI declaration{" "}
            <span className="font-normal text-govuk-grey-4">{muted}</span>
          </label>
          <AutoGrowTextarea
            id={`project-ai-${projectId ?? "new"}`}
            name="aiDeclaration"
            rows={3}
            value={aiDeclaration}
            onChange={(event) => setAiDeclaration(event.target.value)}
            placeholder="If you used AI to help build this, say how here (e.g. which tools, for what)."
            className={areaCls}
          />
        </div>
      )}

      {mode === "create" && demoUrl && (
        <input type="hidden" name="demoUrl" value={demoUrl} />
      )}
      {mode === "create" && journalUrl && (
        <input type="hidden" name="journalUrl" value={journalUrl} />
      )}
      {mode === "create" && thumbnail[0] && (
        <input type="hidden" name="thumbnailUrl" value={thumbnail[0]} />
      )}
      {mode === "create" && aiDeclaration && (
        <input type="hidden" name="aiDeclaration" value={aiDeclaration} />
      )}

      {state?.error && (
        <p className="gl-error" role="alert">
          {state.error}
        </p>
      )}

      {state?.ok && !state.error && (
        <p className="gl-empty" role="status">
          {state.ok}
        </p>
      )}

      {modern ? (
        <button
          type="submit"
          className="gl-btn-primary self-start"
          disabled={busy}
        >
          <PendingLabel pending={busy}>
            {projectId ? "Save changes" : "Create project"}
          </PendingLabel>
        </button>
      ) : (
        <Button
          type="submit"
          disabled={busy}
          className="self-start bg-govuk-green text-govuk-white hover:bg-govuk-green-dark"
        >
          <PendingLabel pending={busy}>
            {projectId ? "Save changes" : "Create project"}
          </PendingLabel>
        </Button>
      )}
    </form>
  );
}
