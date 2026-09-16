"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import ProjectForm from "./ProjectForm";
import SubmitForm from "./SubmitForm";
import LogComposer from "./LogComposer";
import { useBodyScrollLock } from "./useBodyScrollLock";
import { fmtCount } from "./logFormat";
import { deleteProjectAction } from "@/app/actions/me";
import { rescindSubmissionAction } from "@/app/actions/submissions";
import type { RepoMeta } from "@/lib/github";

export type SubmissionStatus =
  | "DRAFT"
  | "SUBMITTED"
  | "ACCEPTED"
  | "REJECTED";

export type ProjectCardData = {
  id: string;
  title: string;
  description: string | null;
  githubUrl: string | null;
  demoUrl: string | null;
  hackatimeProject: string | null;
  aiDeclaration: string | null;
  thumbnailUrl: string | null;
  submissionStatus: SubmissionStatus | null;
  reviewReason: string | null;
  hackatimeHours: number | null;
  ariPhase: string | null;
  ariSendError: string | null;
  ariEnabled?: boolean;
  topLanguage?: string | null;
  journalEntries: {
    id: string;
    title: string;
    content: string;
    entryDate: string;
  }[];
  github?: RepoMeta;
};

type Dialog = "journal" | "edit" | "submit" | null;

const TAG_STYLES: Record<SubmissionStatus, { cls: string; label: string }> = {
  DRAFT: { cls: "text-pix-ink/40", label: "draft" },
  SUBMITTED: { cls: "text-pix-lilac", label: "under review" },
  ACCEPTED: { cls: "text-pix-yellow", label: "accepted" },
  REJECTED: { cls: "text-pix-magenta", label: "rejected" },
};

export default function ProjectCard({ project }: { project: ProjectCardData }) {
  const [dialog, setDialog] = useState<Dialog>(null);
  useBodyScrollLock(dialog !== null);

  const submitted =
    project.submissionStatus === "SUBMITTED" ||
    project.submissionStatus === "ACCEPTED";

  const gh = project.github;
  const blurb = project.description ?? gh?.description ?? null;
  const entryCount = project.journalEntries.length;
  const status = project.submissionStatus
    ? TAG_STYLES[project.submissionStatus]
    : null;
  const canRescind = project.submissionStatus === "SUBMITTED";
  const modern = dialog !== null;

  return (
    <div className="pix-card relative transition-colors hover:border-[rgba(255,251,241,0.45)]">
      <button
        type="button"
        onClick={() => setDialog("journal")}
        className="absolute inset-0 z-0 cursor-pointer"
        aria-haspopup="dialog"
        aria-label={`Open build log for ${project.title}`}
      />
      <div className="pointer-events-none relative z-10">
        <div className="flex min-h-[9rem] flex-col p-4 sm:p-5">
          <div className="flex min-w-0 items-start justify-between gap-2">
            <h3 className="truncate font-polysans text-[1.05rem] font-semibold leading-tight text-pix-ink">
              {project.title}
            </h3>
            {project.hackatimeHours !== null && (
              <span className="shrink-0 font-polysans text-[0.72rem] font-medium text-pix-ink/50">
                {project.hackatimeHours}h
              </span>
            )}
          </div>

          <div className="mt-2.5 min-w-0 flex-1">
            {blurb ? (
              <p className="font-polysans text-sm font-normal leading-relaxed text-pix-ink/60">
                {blurb}
              </p>
            ) : (
              <p className="font-polysans text-sm font-normal leading-relaxed text-pix-ink/30">
                No description yet.
              </p>
            )}
            {gh && (
              <p className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1 font-polysans text-[0.62rem] tracking-wide text-pix-ink/35">
                <span className="lowercase">
                  {gh.owner}/{gh.repo}
                </span>
                <span className="text-pix-ink/55">★ {fmtCount(gh.stars)}</span>
                {gh.languages.length > 0 && (
                  <span>{gh.languages.map((l) => l.name).join(" · ")}</span>
                )}
              </p>
            )}
            {project.reviewReason &&
              (project.submissionStatus === "REJECTED" ||
                project.submissionStatus === "ACCEPTED") && (
                <p className="mt-2 text-xs leading-relaxed text-pix-ink/55">
                  <span className="font-bold text-pix-ink/80">
                    {status?.label}:
                  </span>{" "}
                  {project.reviewReason}
                </p>
              )}
          </div>

          <div className="mt-3.5 flex min-w-0 items-baseline justify-between gap-2 font-polysans text-[0.72rem] font-medium text-pix-ink/45">
            <span className="truncate">
              {entryCount} {entryCount === 1 ? "entry" : "entries"}
              {status && (
                <span className={status.cls}> · {status.label}</span>
              )}
            </span>
            {project.topLanguage && (
              <span className="shrink-0 text-pix-ink/60">
                {project.topLanguage}
              </span>
            )}
          </div>
        </div>
      </div>

      {dialog &&
        createPortal(
          <div
            className="game-popup-backdrop"
            onClick={() => setDialog(null)}
            role="presentation"
          >
            <div
              className={
                modern
                  ? `gl-modal${dialog === "journal" ? " gl-modal--wide" : ""}`
                  : "pix-popup"
              }
              role="dialog"
              aria-modal="true"
              aria-label={
                dialog === "edit"
                  ? "Edit project"
                  : dialog === "submit"
                    ? `Submit ${project.title}`
                    : `${project.title} build log`
              }
              onClick={(e) => e.stopPropagation()}
            >
              <div
                className={
                  modern
                    ? "gl-head"
                    : "mb-4 flex items-start justify-between gap-4"
                }
              >
                <h2
                  className={
                    modern
                      ? "gl-title"
                      : "font-pixel-hackers text-2xl leading-tight"
                  }
                >
                  {dialog === "edit"
                    ? "Edit project"
                    : dialog === "submit"
                      ? `Submit ${project.title}`
                      : `${project.title} build log`}
                </h2>
                <button
                  type="button"
                  onClick={() => setDialog(null)}
                  className={
                    modern
                      ? "gl-close"
                      : "font-inconsolata text-2xl leading-none text-pix-ink/50 hover:text-pix-yellow"
                  }
                  aria-label="Close"
                >
                  ×
                </button>
              </div>

              {submitted && (
                <p
                  className={
                    modern
                      ? "mt-5 rounded-md border border-white/10 bg-white/5 px-3 py-2 text-sm text-pix-ink/70"
                      : "mb-4 border-l-4 border-pix-blue bg-pix-ink/5 px-3 py-2 text-sm font-semibold"
                  }
                >
                  {project.submissionStatus === "ACCEPTED"
                    ? "This project was accepted. Its details are locked."
                    : "This project is under review. Its details are locked."}
                </p>
              )}

              {dialog === "edit" ? (
                <div className={modern ? "mt-5" : undefined}>
                  <ProjectForm
                    projectId={project.id}
                    modern={modern}
                    defaultValues={{
                      title: project.title,
                      description: project.description ?? undefined,
                      githubUrl: project.githubUrl ?? undefined,
                      demoUrl: project.demoUrl ?? undefined,
                      hackatimeProject: project.hackatimeProject,
                      aiDeclaration: project.aiDeclaration ?? undefined,
                      thumbnailUrl: project.thumbnailUrl,
                    }}
                    onSuccess={() => setDialog(null)}
                  />
                  <form
                    action={async (formData) => {
                      if (
                        !window.confirm(
                          `Delete "${project.title}"? This also deletes its ${project.journalEntries.length} journal ${project.journalEntries.length === 1 ? "entry" : "entries"}.`,
                        )
                      ) {
                        return;
                      }
                      await deleteProjectAction(formData);
                      setDialog(null);
                    }}
                    className={
                      modern
                        ? "gl-footer mt-5"
                        : "mt-4 border-t-2 border-dashed border-pix-ink/15 pt-3"
                    }
                  >
                    <input type="hidden" name="projectId" value={project.id} />
                    <button
                      type="submit"
                      className={
                        modern
                          ? "gl-btn-danger"
                          : "font-inconsolata text-sm font-bold uppercase text-pix-magenta underline underline-offset-4 hover:opacity-80"
                      }
                    >
                      Delete project
                    </button>
                  </form>
                </div>
              ) : dialog === "submit" ? (
                <SubmitForm
                  project={project}
                  onSuccess={() => setDialog(null)}
                />
              ) : (
                <div className={modern ? "mt-5" : ""}>
                  <LogComposer projectId={project.id} tall />
                </div>
              )}

              {dialog !== "submit" && (
                <div
                  className={
                    modern
                      ? "gl-footer mt-5"
                      : "mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-t-2 border-dashed border-pix-ink/15 pt-3"
                  }
                >
                  {!submitted && (
                    <button
                      type="button"
                      onClick={() =>
                        setDialog(dialog === "edit" ? "journal" : "edit")
                      }
                      className={
                        modern
                          ? "gl-btn-ghost"
                          : "font-inconsolata text-sm font-bold uppercase text-pix-lilac underline underline-offset-4 hover:text-pix-ink"
                      }
                    >
                      {dialog === "edit"
                        ? "back to the log"
                        : "edit project details"}
                    </button>
                  )}
                  {!submitted && dialog !== "edit" && (
                    <button
                      type="button"
                      onClick={() => setDialog("submit")}
                      className={
                        modern
                          ? "gl-btn-ghost"
                          : "font-inconsolata text-sm font-bold uppercase text-pix-purple underline underline-offset-4 hover:text-pix-ink"
                      }
                    >
                      submit for review
                    </button>
                  )}
                  {canRescind && dialog === "journal" && (
                    <RescindButton
                      projectId={project.id}
                      title={project.title}
                    />
                  )}
                  {project.githubUrl && (
                    <a
                      href={project.githubUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={
                        modern
                          ? "gl-btn-quiet ml-auto"
                          : "pointer-events-auto font-inconsolata text-sm font-bold uppercase text-pix-ink/60 underline underline-offset-4 hover:text-pix-ink ml-auto"
                      }
                    >
                      code
                    </a>
                  )}
                  {project.demoUrl && (
                    <a
                      href={project.demoUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={
                        modern
                          ? "gl-btn-quiet"
                          : "pointer-events-auto font-inconsolata text-sm font-bold uppercase text-pix-ink/60 underline underline-offset-4 hover:text-pix-ink"
                      }
                    >
                      demo
                    </a>
                  )}
                </div>
              )}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}


function RescindButton({
  projectId,
  title,
}: {
  projectId: string;
  title: string;
}) {
  const [busy, setBusy] = useState(false);

  return (
    <form
      action={async () => {
        if (
          !window.confirm(
            `Rescind "${title}"? Reviewers will no longer see this submission and you'll be able to edit and resubmit.`,
          )
        ) {
          return;
        }
        setBusy(true);
        await rescindSubmissionAction(projectId);
      }}
      className="pointer-events-auto ml-auto"
    >
      <button
        type="submit"
        disabled={busy}
        className="gl-btn-ghost disabled:opacity-50"
      >
        {busy ? "Rescinding…" : "Rescind"}
      </button>
    </form>
  );
}
