"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import ProjectForm from "./ProjectForm";
import LogComposer from "./LogComposer";
import TicketStub from "./TicketStub";
import TicketDialog from "./TicketDialog";
import AutoGrowTextarea from "./AutoGrowTextarea";
import PixelButton from "./skin/PixelButton";
import { useBodyScrollLock } from "./useBodyScrollLock";
import { fmtCount, displayLogTitle, logDateLabel, previewLog } from "./logFormat";
import { deleteProjectAction } from "@/app/actions/me";
import { submitProjectAction, retryAriSendAction, type SubmitFormState } from "@/app/actions/submissions";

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
  ariSendError: string | null;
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
  const [cutOk, setCutOk] = useState<string | null>(null);
  const [note, setNote] = useState("");
  // Bumped when the confirmation is dismissed so the perforation comes back.
  const [tearReset, setTearReset] = useState(0);
  const [retryPending, setRetryPending] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);
  const [journalView, setJournalView] = useState<"list" | "write">("list");


  async function retryAri(): Promise<void> {
    setRetryPending(true);
    setRetryError(null);
    try {
      const formData = new FormData();
      formData.set("projectId", project.id);
      const result = await retryAriSendAction(undefined, formData);
      if (result?.error) setRetryError(result.error);
    } catch {
      setRetryError("Couldn't reach the server. Try again in a moment.");
    } finally {
      setRetryPending(false);
    }
  }

  function closeDialog() {
    // Dismissing the confirmation must put the stub back, or the maker has cut
    // the perforation for a submission that never happened.
    if (dialog === "submit") setTearReset((n) => n + 1);
    setDialog(null);
  }

  function openJournal() {
    setJournalView(project.journalEntries.length > 0 ? "list" : "write");
    setDialog("journal");
  }

  async function cutAndSubmit(): Promise<SubmitFormState> {
    setCutPending(true);
    setCutError(null);
    setCutOk(null);
    try {
      const formData = new FormData();
      formData.set("projectId", project.id);
      const trimmed = note.trim();
      if (trimmed) formData.set("noteForReviewer", trimmed);
      const result = await submitProjectAction(undefined, formData);
      if (result?.error) setCutError(result.error);
      else if (result?.ok) setCutOk(result.ok);
      return result;
    } catch {
      // An unexpected throw (Hackatime, network, ...) must not leave the torn
      // stub looking like a live button.
      setCutError("Couldn't submit. Check your connection and try again.");
      return { error: "Couldn't submit. Try again." };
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
          {project.reviewReason && project.submissionStatus !== "DRAFT" && (
            <p className="boarding-review">
              <strong>Reviewer:</strong> {project.reviewReason}
            </p>
          )}
          {project.ariSendError && (
            <div role="alert" className="boarding-review">
              <p>
                <strong>Not sent for review:</strong> {project.ariSendError}
                {retryError && <> {retryError}</>}
              </p>
              <p>
                <button type="button" onClick={() => void retryAri()} disabled={retryPending}>
                  {retryPending ? "Sending…" : "Retry sending to Ari"}
                </button>
              </p>
            </div>
          )}
          {cutError && (
            <p role="alert" className="boarding-review">
              <strong>Not submitted:</strong> {cutError}
            </p>
          )}
          {cutOk && (
            <p role="status" className="boarding-review">
              {cutOk}
            </p>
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
      {/* The tearable stub *is* the submit control, so it only appears while
          the project can actually be submitted. A ticket already in review
          gets no right-hand column at all rather than a stub that looks
          tearable but isn't — its review state reads in the body instead. */}
      {!submitted && (
        <TicketStub
          // Re-keying restores the perforation after a cancelled
          // confirmation: a cut that only opens the dialog never returns an
          // error, so the stub can't restore itself.
          key={tearReset}
          title={project.title}
          status={status}
          pending={cutPending}
          onCut={() => {
            // The tear is the gesture; the receipt is the confirmation.
            setCutError(null);
            setDialog("submit");
          }}
        />
      )}

      {dialog &&
        createPortal(
          <div
            className="game-popup-backdrop"
            onClick={closeDialog}
            role="presentation"
          >
            <TicketDialog
              // Edit is the same receipt as New project and Submit; it was on
              // the narrower legacy variant, which read as a different dialog.
              variant={dialog === "journal" ? "paper" : "project"}
              title={
                dialog === "journal"
                  ? undefined
                  : dialog === "edit"
                    ? "Edit project"
                    : (
                      <>
                        Submit{" "}
                        <span className="gl-title-subject">{project.title}</span>
                      </>
                    )
              }
              reference={
                dialog === "journal"
                  ? undefined
                  : `Project no. ${project.id.slice(-6).toUpperCase()}`
              }
              label={
                dialog === "edit"
                  ? "Edit project"
                  : dialog === "submit"
                    ? `Submit ${project.title}`
                    : `${project.title} build log`
              }
              onClose={closeDialog}
            >
              {dialog === "submit" ? (
                <div className="gl-form">
                  {cutError && (
                    <p role="alert" className="gl-error">
                      <span aria-hidden="true">▲</span>
                      <span>{cutError}</span>
                    </p>
                  )}
                  <div className="gl-field">
                    <label htmlFor={`submit-note-${project.id}`} className="gl-label">
                      Note to reviewer <span className="font-normal opacity-60">(optional)</span>
                    </label>
                    <AutoGrowTextarea
                      id={`submit-note-${project.id}`}
                      rows={3}
                      value={note}
                      maxLength={2000}
                      onChange={(e) => setNote(e.target.value)}
                      placeholder="Anything your reviewer should know — where to look, what's demoable."
                    />
                  </div>
                  <form
                    action={async () => {
                      const result = await cutAndSubmit();
                      if (result?.error) setCutError(result.error);
                      else {
                        closeDialog();
                        setNote("");
                      }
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
              ) : dialog === "edit" ? (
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
            </TicketDialog>
          </div>,
          document.body,
        )}
    </div>
  );
}

