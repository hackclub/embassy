"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import ProjectForm from "./ProjectForm";
import LogComposer from "./LogComposer";
import TicketStub from "./TicketStub";
import PixelButton from "./skin/PixelButton";
import { useBodyScrollLock } from "./useBodyScrollLock";
import { fmtCount, displayLogTitle, logDateLabel, previewLog } from "./logFormat";
import { deleteProjectAction } from "@/app/actions/me";
import { submitProjectAction, type SubmitFormState } from "@/app/actions/submissions";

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
    lapseIds: string[];
    lapseEvidence: { id: string; title: string; playbackUrl: string | null }[];
  }[];
  github?: RepoMeta;
};

type Dialog = "journal" | "edit" | "submit" | null;

const STATUS_LABELS: Record<SubmissionStatus, string> = {
  DRAFT: "draft",
  SUBMITTED: "under review",
  ACCEPTED: "accepted",
  REJECTED: "rejected",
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
    ? STATUS_LABELS[project.submissionStatus]
    : "draft";
  const modern = dialog !== null;

  const [cutPending, setCutPending] = useState(false);
  const [cutError, setCutError] = useState<string | null>(null);
  const [journalView, setJournalView] = useState<"list" | "write">("list");

  function openJournal() {
    setJournalView(project.journalEntries.length > 0 ? "list" : "write");
    setDialog("journal");
  }

  async function cutAndSubmit(): Promise<SubmitFormState> {
    setCutPending(true);
    setCutError(null);
    try {
      const formData = new FormData();
      formData.set("projectId", project.id);
      const result = await submitProjectAction(undefined, formData);
      if (result?.error) setCutError(result.error);
      return result;
    } finally {
      setCutPending(false);
    }
  }

  return (
    <div className="boarding-pass" data-status={project.submissionStatus ?? "DRAFT"}>
      <div className="boarding-main">
        <button
          type="button"
          onClick={openJournal}
          className="boarding-open"
          aria-haspopup="dialog"
          aria-label={`Open build log for ${project.title}`}
        />
        <div className="boarding-content">
          <div className="boarding-heading">
            <span className="boarding-label">Project boarding pass</span>
            <span className="boarding-label">{status}</span>
          </div>
          <h3 className="boarding-title">{project.title}</h3>
          <p className="boarding-description">{blurb || "No description yet."}</p>
          {gh && (
            <p className="boarding-repo">
              {gh.owner}/{gh.repo} · ★ {fmtCount(gh.stars)}
              {gh.languages.length > 0 && ` · ${gh.languages.map((language) => language.name).join(" · ")}`}
            </p>
          )}
          {project.reviewReason &&
            (project.submissionStatus === "REJECTED" || project.submissionStatus === "ACCEPTED") && (
              <p className="boarding-review"><strong>{status}:</strong> {project.reviewReason}</p>
            )}
          <div className="boarding-data">
            <span><span className="boarding-label">Build time</span><strong>{project.hackatimeHours === null ? "—" : `${project.hackatimeHours}h`}</strong></span>
            <span><span className="boarding-label">Log entries</span><strong>{entryCount}</strong></span>
            {project.topLanguage && <span><span className="boarding-label">Language</span><strong>{project.topLanguage}</strong></span>}
          </div>
        </div>
        <div className="boarding-links">
          <span className="boarding-label">Open build log ↗</span>
          {!submitted && <button type="button" onClick={() => setDialog("edit")}>Edit</button>}
          {project.githubUrl && <a href={project.githubUrl} target="_blank" rel="noopener noreferrer">Code</a>}
          {project.demoUrl && <a href={project.demoUrl} target="_blank" rel="noopener noreferrer">Demo</a>}
        </div>
      </div>
      {!submitted && (
        <>
          <TicketStub
            title={project.title}
            status={status}
            pending={cutPending}
            onCut={cutAndSubmit}
          />
          {cutError && (
            <p role="alert" className="boarding-review">
              <strong>Not submitted:</strong> {cutError}
            </p>
          )}
        </>
      )}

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
                  ? `gl-modal${dialog !== "submit" ? " gl-modal--wide gl-modal--journal" : ""}${dialog === "edit" ? " gl-modal--ticket" : ""}`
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
              {dialog === "edit" && (
                <div className="project-ticket-meta">
                  <span className="project-ticket-reference">Project no. {project.id.slice(-6).toUpperCase()}</span>
                </div>
              )}
              {dialog !== "journal" && (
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
                      : `Submit ${project.title}`}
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
                <div className="gl-form">
                  {cutError && (
                    <p role="alert" className="gl-error">
                      <span aria-hidden="true">▲</span>
                      <span>{cutError}</span>
                    </p>
                  )}
                  <p className="gl-note">
                    The stub is torn — confirm below and this ticket is
                    submitted for review.
                  </p>
                  <form
                    action={async () => {
                      const result = await cutAndSubmit();
                      if (result?.error) setCutError(result.error);
                      else setDialog(null);
                    }}
                    className="gl-footer"
                  >
                    <button
                      type="submit"
                      className="gl-btn-primary"
                      disabled={cutPending}
                    >
                      {cutPending ? "Submitting…" : "Confirm submission"}
                    </button>
                  </form>
                </div>
              ) : journalView === "list" && project.journalEntries.length > 0 ? (
                <div className={modern ? "mt-5" : ""}>
                  <section className="jrnl-sheet" aria-label="Previous journals">
                    <div className="jrnl-meta">
                      <span className="jrnl-meta-label">
                        {project.journalEntries.length}{" "}
                        {project.journalEntries.length === 1 ? "entry" : "entries"}
                      </span>
                      <button
                        type="button"
                        onClick={() => setDialog(null)}
                        className="jrnl-tab"
                        aria-label="Close"
                      >
                        close ×
                      </button>
                    </div>
                    <ul role="list">
                      {project.journalEntries.map((entry) => {
                        const { title } = displayLogTitle(entry.title);
                        const iso = entry.entryDate.length <= 10 ? `${entry.entryDate}T12:00:00Z` : entry.entryDate;
                        const { text, truncated } = previewLog(entry.content, 24);
                        const attached = [
                          ...entry.lapseEvidence.map((l) => ({
                            id: l.id,
                            title: l.title,
                            href: l.playbackUrl ?? `https://lapse.hackclub.com/timelapse/${l.id}`,
                          })),
                          ...entry.lapseIds
                            .filter((id) => !entry.lapseEvidence.some((l) => l.id === id))
                            .map((id) => ({
                              id,
                              title: `Lapse ${id.slice(0, 6)}`,
                              href: `https://lapse.hackclub.com/timelapse/${id}`,
                            })),
                        ];
                        return (
                          <li
                            key={entry.id}
                            className="border-b-2 border-dashed border-[#241a0e]/25 px-4 py-3 last:border-0"
                          >
                            <p className="jrnl-meta-label">{logDateLabel(iso)}</p>
                            <p className="mt-1 font-inconsolata text-base font-bold text-[#241a0e]">
                              {title}
                            </p>
                            <p className="mt-1 font-inconsolata text-[0.9375rem] leading-[1.75] text-[#2b2114]">
                              {text}
                              {truncated && "…"}
                            </p>
                            {attached.length > 0 && (
                              <ul className="mt-2 flex flex-wrap gap-2" role="list" aria-label="Attached lapses">
                                {attached.map((lapse) => (
                                  <li key={lapse.id}>
                                    <a
                                      href={lapse.href}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-block border border-[#241a0e]/30 bg-[#241a0e]/5 px-2 py-1 font-inconsolata text-[0.65rem] font-bold uppercase tracking-[0.08em] text-[#241a0e] underline-offset-4 hover:underline"
                                    >
                                      ⏳ {lapse.title}
                                    </a>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                    <div className="jrnl-foot">
                      <span className="me-primary-actions inline-flex">
                        <PixelButton type="button" onClick={() => setJournalView("write")}>
                          Write new journal
                        </PixelButton>
                      </span>
                    </div>
                  </section>
                </div>
              ) : (
                <div className={modern ? "mt-5" : ""}>
                  {project.journalEntries.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setJournalView("list")}
                      className={modern ? "gl-btn-ghost mb-4" : "mb-4 font-inconsolata text-sm font-bold uppercase underline underline-offset-4"}
                    >
                      ← back to entries
                    </button>
                  )}
                  <LogComposer
                    projectId={project.id}
                    tall
                    takenLapseIds={project.journalEntries.flatMap((e) => e.lapseIds)}
                    onSuccess={() => setDialog(null)}
                  />
                </div>
              )}

              {dialog === "edit" && (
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
                      onClick={openJournal}
                      className={
                        modern
                          ? "gl-btn-ghost"
                          : "font-inconsolata text-sm font-bold uppercase text-pix-lilac underline underline-offset-4 hover:text-pix-ink"
                      }
                    >
                      back to the log
                    </button>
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

