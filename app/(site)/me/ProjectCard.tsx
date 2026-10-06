"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import ProjectForm from "./ProjectForm";
import LogComposer from "./LogComposer";
import TicketStub from "./TicketStub";
import TicketDialog from "./TicketDialog";
import AutoGrowTextarea from "./AutoGrowTextarea";
import { useBodyScrollLock } from "./useBodyScrollLock";
import { displayLogTitle, logDateLabel, previewLog } from "./logFormat";
import { deleteProjectAction } from "@/app/actions/me";
import { submitProjectAction, type SubmitFormState } from "@/app/actions/submissions";
import { outcomeClassFor, outcomeFor, outcomeVariantFor } from "./noticeModel";
import { onProjectEditRequest } from "./editIntent";

import type { RepoMeta } from "@/lib/github";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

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
  hackatimeProjects: string[];
  aiDeclaration: string | null;
  thumbnailUrl: string | null;
  submissionStatus: SubmissionStatus | null;
  reviewReason: string | null;
  hackatimeHours: number | null;
  ariSendError: string | null;
  creditsAwarded: number | null;
  ariDecision: string | null;
  unifiedError: string | null;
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

export function formatTrackedHours(hours: number | null): string | null {
  if (hours === null || !Number.isFinite(hours) || hours <= 0) return null;
  const whole = Math.floor(hours);
  const minutes = Math.round((hours - whole) * 60);
  if (minutes === 60) return `${whole + 1}h`;
  if (whole === 0) return minutes < 1 ? null : `${minutes}m`;
  return minutes === 0 ? `${whole}h` : `${whole}h ${minutes}m`;
}

export function SubmitReceipt({ ok }: { ok: string }) {
  return (
    <div className="boarding-submitted" data-tone="good">
      <p className="boarding-notif-head">Submitted</p>
      <p className="boarding-submitted-body">{ok}</p>
    </div>
  );
}

function BoardingBarcode({ seed }: { seed: string }) {
  const bars = useMemo(() => {
    let h = 0x811c9dc5;
    for (let i = 0; i < seed.length; i++) {
      h ^= seed.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    const next = () => (h = (Math.imul(h, 1664525) + 1013904223) >>> 0);

    const out: Array<{ bar: boolean; modules: number }> = [];
    const RUNS = 21;
    for (let i = 0; i < RUNS; i++) {
      const guard = i === 0 || i === RUNS - 1;
      out.push({ bar: true, modules: guard ? 3 : 1 + (next() % 4) });
      out.push({ bar: false, modules: 1 });
    }
    return out;
  }, [seed]);

  return (
    <div className="boarding-barcode" aria-hidden="true">
      {bars.map((b, i) => (
        <span
          key={i}
          className={b.bar ? "boarding-bar" : "boarding-gap"}
          style={{ width: `${b.modules * 2}px` }}
        />
      ))}
    </div>
  );
}

export default function ProjectCard({ project }: { project: ProjectCardData }) {
  const [dialog, setDialog] = useState<Dialog>(null);

  useEffect(
    () => onProjectEditRequest((intent) => {
      if (intent.projectId === project.id) setDialog("edit");
    }),
    [project.id],
  );
  useBodyScrollLock(dialog !== null);

  const submitted =
    project.submissionStatus === "SUBMITTED" ||
    project.submissionStatus === "ACCEPTED";

  const outcome = outcomeFor(project);
  const outcomeVariant = outcomeVariantFor(project);
  const outcomeClass = outcomeClassFor(project);
  const gh = project.github;
  const blurb = project.description ?? gh?.description ?? null;
  const modern = dialog !== null;
  const tracked = formatTrackedHours(project.hackatimeHours);

  const [cutPending, setCutPending] = useState(false);
  const [cutError, setCutError] = useState<string | null>(null);
  const [cutOk, setCutOk] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [tearReset, setTearReset] = useState(0);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [journalView, setJournalView] = useState<"list" | "write">("list");

  function closeDialog() {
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
      setCutError("Couldn't submit. Check your connection and try again.");
      return { error: "Couldn't submit. Try again." };
    } finally {
      setCutPending(false);
    }
  }

  const spoken = [cutError, cutOk].filter(Boolean).join(" ");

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
          <p className="sr-only" role="status">{spoken}</p>
          {outcome && (
            <div className="boarding-badge-row">
              <Badge variant={outcomeVariant} className={`boarding-badge ${outcomeClass}`}>
                {outcome}
              </Badge>
            </div>
          )}
          <h3 className="boarding-title">{project.title}</h3>
          <p className="boarding-description">{blurb || "No description yet."}</p>
          {tracked && (
            <p className="boarding-tracked">
              <span className="boarding-tracked-time">{tracked}</span>{" "}
              <span className="boarding-tracked-label">tracked on Hackatime</span>
            </p>
          )}
          {gh && (
            <p className="boarding-repo">
              {gh.owner}/{gh.repo}
            </p>
          )}
          </div>
        <div className="boarding-links">
          <span className="boarding-label">Open build log ↗</span>
          {!submitted && <button type="button" onClick={() => setDialog("edit")}>Edit</button>}
          {project.githubUrl && <a href={project.githubUrl} target="_blank" rel="noopener noreferrer">Code</a>}
          {project.demoUrl && <a href={project.demoUrl} target="_blank" rel="noopener noreferrer">Demo</a>}
        </div>
        <BoardingBarcode seed={project.id} />
      </div>
      {!submitted && (
        <TicketStub
          key={tearReset}
          title={project.title}
          pending={cutPending}
          onCut={() => {
            setCutError(null);
            setDialog("submit");
          }}
        />
      )}
      {submitted && project.ariSendError && (
        <TicketStub
          key={tearReset}
          title={project.title}
          pending={cutPending}
          settled={{ tone: "unsent", label: "Not sent" }}
          onCut={() => {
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
              label={
                dialog === "edit"
                  ? "Edit project"
                  : dialog === "submit"
                    ? `Submit ${project.title}`
                    : `${project.title} build log`
              }
              onClose={closeDialog}
            >
              {dialog === "journal" && (
                <h2 className="gl-title gl-title--sheet">Build logs</h2>
              )}

              {dialog === "submit" ? (
                cutOk ? (
                  <div className="gl-form">
                    <SubmitReceipt ok={cutOk} />
                    <div className="gl-footer">
                      <button
                        type="button"
                        className="gl-btn-primary"
                        onClick={closeDialog}
                      >
                        Done
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="gl-form">
                    {cutError && (
                      <p className="gl-error">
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
                        placeholder="Anything your reviewer should know. Where to look, what's demoable."
                      />
                    </div>
                    <form
                      action={async () => {
                        const result = await cutAndSubmit();
                        if (result?.error) setCutError(result.error);
                        else setNote("");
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
                )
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
                      hackatimeProjects: project.hackatimeProjects,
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
                      setDeleteError(null);
                      const result = await deleteProjectAction(formData);
                      if (result?.error) {
                        setDeleteError(result.error);
                        return;
                      }
                      setDialog(null);
                    }}
                    className={
                      modern
                        ? "gl-footer mt-5"
                        : "mt-4 border-t border-govuk-grey-2 pt-3"
                    }
                  >
                    <input type="hidden" name="projectId" value={project.id} />
                    {deleteError ? (
                      <p role="alert" className="mb-2 text-sm font-bold text-govuk-red">
                        {deleteError}
                      </p>
                    ) : null}
                    <button
                      type="submit"
                      className={
                        modern
                          ? "gl-btn-danger"
                          : "font-inconsolata text-sm font-bold uppercase text-govuk-red underline underline-offset-4 hover:opacity-80"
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
                            className="border-b border-govuk-grey-4 px-4 py-3 last:border-0"
                          >
                            <p className="jrnl-meta-label">{logDateLabel(iso)}</p>
                            <p className="mt-1 font-inconsolata text-base font-bold text-govuk-black">
                              {title}
                            </p>
                            <p className="mt-1 font-inconsolata text-[0.9375rem] leading-[1.75] text-govuk-black">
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
                                      className="inline-block border border-govuk-grey-2 bg-govuk-grey-1 px-2 py-1 font-inconsolata text-[0.65rem] font-bold uppercase tracking-[0.08em] text-govuk-black underline-offset-4 hover:underline"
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
                      <Button
                        type="button"
                        onClick={() => setJournalView("write")}
                        className="bg-govuk-green text-govuk-white hover:bg-govuk-green-dark"
                      >
                        Write new journal
                      </Button>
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
                      : "mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-govuk-grey-2 pt-3"
                  }
                >
                  {!submitted && (
                    <button
                      type="button"
                      onClick={openJournal}
                      className={
                        modern
                          ? "gl-btn-ghost"
                          : "font-inconsolata text-sm font-bold uppercase text-govuk-blue underline underline-offset-4 hover:text-govuk-blue-hover"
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
                          : "pointer-events-auto font-inconsolata text-sm font-bold uppercase text-govuk-text-muted underline underline-offset-4 hover:text-govuk-black ml-auto"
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
                          : "pointer-events-auto font-inconsolata text-sm font-bold uppercase text-govuk-text-muted underline underline-offset-4 hover:text-govuk-black"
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

