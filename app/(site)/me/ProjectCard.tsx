"use client";

import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import ProjectForm from "./ProjectForm";
import LogComposer from "./LogComposer";
import TicketStub from "./TicketStub";
import TicketDialog from "./TicketDialog";
import AutoGrowTextarea from "./AutoGrowTextarea";
import PixelButton from "./skin/PixelButton";
import { useBodyScrollLock } from "./useBodyScrollLock";
import { displayLogTitle, logDateLabel, previewLog } from "./logFormat";
import { deleteProjectAction } from "@/app/actions/me";
import { submitProjectAction, retryAriSendAction, type SubmitFormState } from "@/app/actions/submissions";

import type { RepoMeta } from "@/lib/github";
import { Badge } from "@/components/ui/badge";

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
  ariDecision: string | null;
  /**
   * Why the Unified push refused, if it did.
   *
   * Only ever set on an APPROVED submission, so unlike ariSendError there is
   * nothing for the maker to retry — an admin has to fix a data problem and
   * re-push. Which is exactly why it has to be visible: the project otherwise
   * reads as approved, paid and finished, while the programme has no record of
   * it in Unified at all.
   */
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

type Dialog = "journal" | "edit" | "submit" | "review" | null;

/**
 * The printed barcode at the foot of a boarding pass. Decorative only: it
 * carries no data a scanner could read. Seeded from the project id so a project
 * always draws the same bars.
 */
function BoardingBarcode({ seed }: { seed: string }) {
  const bars = useMemo(() => {
    // FNV-1a to spread the seed, then a small LCG for the widths. Deterministic;
    // Math.random() would reshuffle on every render.
    let h = 0x811c9dc5;
    for (let i = 0; i < seed.length; i++) {
      h ^= seed.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    const next = () => (h = (Math.imul(h, 1664525) + 1013904223) >>> 0);

    // Modelled on Code 128: bars run 1–4 modules wide against a single-module gap,
    // which is what gives a barcode its irregular rhythm. The first and last
    // bars stand in for the start and stop guards.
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
  useBodyScrollLock(dialog !== null);

  const submitted =
    project.submissionStatus === "SUBMITTED" ||
    project.submissionStatus === "ACCEPTED";

  const outcome =
    project.submissionStatus === "ACCEPTED"
      ? "Approved"
      : project.submissionStatus === "REJECTED"
        ? project.ariDecision === "changes"
          ? "Changes requested"
          : "Rejected"
        : project.submissionStatus === "SUBMITTED"
          ? "In review"
          : null;
  const outcomeVariant =
    project.submissionStatus === "ACCEPTED"
      ? "default"
      : project.submissionStatus === "REJECTED"
        ? project.ariDecision === "changes"
          ? "outline"
          : "destructive"
        : "outline";
  const outcomeClass =
    project.submissionStatus === "REJECTED" && project.ariDecision === "changes"
      ? "border-amber-200 bg-amber-100 text-amber-900"
      : "";
  // A decision the maker may not have come back to look at. Clears itself: once
  // they fix the project and resubmit, the latest submission is SUBMITTED again
  // and this goes away — so it is a marker, not a nag. No counter, no streak.
  const awaitingMaker = project.submissionStatus === "REJECTED";
  // The reviewer's own words, for any decision that carries them. An approval can
  // carry a note too, and it is still the reviewer's note, so nothing here is
  // gated on the decision being negative.
  const feedback = project.reviewReason?.trim() ? project.reviewReason.trim() : null;
  // What the maker can do next, printed under the note. CONTEXT.md R10: never
  // emit a rejection a maker cannot act on, so a note without a next step is
  // only half a message. Both negative decisions are stored as status REJECTED,
  // and for the maker the next move is identical either way.
  const nextStep =
    project.submissionStatus === "ACCEPTED"
      ? "Your hours for it are credited — you can spend them in the shop."
      : "Change whatever you want and send the project again, or ask us about it.";

  const gh = project.github;
  const blurb = project.description ?? gh?.description ?? null;
  const modern = dialog !== null;

  const [cutPending, setCutPending] = useState(false);
  const [cutError, setCutError] = useState<string | null>(null);
  const [cutOk, setCutOk] = useState<string | null>(null);
  const [note, setNote] = useState("");
  // Bumped when the confirmation is dismissed so the perforation comes back.
  const [tearReset, setTearReset] = useState(0);
  const [retryPending, setRetryPending] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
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
    // Dismissing must put the stub back, or the maker has cut the perforation for
    // a submission that never happened.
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
          {outcome && (
            <div className="boarding-badge-row">
              <Badge variant={outcomeVariant} className={`boarding-badge ${outcomeClass}`}>
                {outcome}
              </Badge>
            </div>
          )}
          <h3 className="boarding-title">{project.title}</h3>
          <p className="boarding-description">{blurb || "No description yet."}</p>
          {gh && (
            <p className="boarding-repo">
              {gh.owner}/{gh.repo}
            </p>
          )}
          {awaitingMaker && (
            // The persistent, quiet marker on the affected card. Sits with the
            // decision badge rather than in a modal: a maker who closed the tab
            // should learn a decision landed from the card itself, without
            // tapping anything. Not a badge with a count and not a streak — it
            // disappears on its own once they resubmit.
            <p className="boarding-awaiting">
              the reviewer came back on this — their note is on the ticket
            </p>
          )}
          {project.ariSendError && (
            <div role="alert" className="boarding-error">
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
          {/* An approved project that never reached Unified. No retry button on
              purpose: every one of these refusals is a data or Airtable-side
              problem, so re-sending would fail identically. Saying so is more
              honest than a button that appears to work. The reason text is
              already written for the operator and names the exact remedy, so it
              is safe to show verbatim — nothing here leaks internals. */}
          {project.unifiedError && (
            <div role="alert" className="boarding-error">
              <p>
                <strong>Approved, but not in the programme database:</strong>{" "}
                {project.unifiedError}
              </p>
              <p>
                Your credits are yours either way — this doesn&apos;t affect what
                you were paid. We&apos;ve got it flagged to sort out. If it
                doesn&apos;t clear in a few days, ask us.
              </p>
            </div>
          )}
          {cutError && (
            <p role="alert" className="boarding-error">
              <strong>Not submitted:</strong> {cutError}
            </p>
          )}
          {cutOk && (
            <p role="status" className="boarding-note">
              {cutOk}
            </p>
          )}
        </div>
        <div className="boarding-links">
          <span className="boarding-label">Open build log ↗</span>
          {/* The one path to the reviewer's words. This used to be a CSS tooltip
              on the badge (`content: attr(data-tip)` behind :hover), which never
              appeared on a phone, was clipped at 260px against a 2000-character
              field, and was unreachable for screen readers. */}
          {feedback && (
            <button
              type="button"
              className="boarding-note-link"
              onClick={() => setDialog("review")}
              aria-haspopup="dialog"
            >
              read the reviewer&apos;s note
            </button>
          )}
          {!submitted && <button type="button" onClick={() => setDialog("edit")}>Edit</button>}
          {project.githubUrl && <a href={project.githubUrl} target="_blank" rel="noopener noreferrer">Code</a>}
          {project.demoUrl && <a href={project.demoUrl} target="_blank" rel="noopener noreferrer">Demo</a>}
        </div>
        {/* Printed along the bottom edge so it reads as part of the ticket. */}
        <BoardingBarcode seed={project.id} />
      </div>
      {/* The tearable stub *is* the submit control, so a ticket already in review
          gets no right-hand column rather than a stub that looks tearable but
          isn't. */}
      {!submitted && (
        <TicketStub
          // Re-keying restores the perforation after a cancelled
          // confirmation: a cut that only opens the dialog can't restore itself.
          key={tearReset}
          title={project.title}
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
              // Edit uses the same receipt as New project and Submit.
              variant={dialog === "journal" ? "paper" : "project"}
              title={
                dialog === "journal"
                  ? undefined
                  : dialog === "review"
                    ? (
                      <>
                        {outcome ?? "The reviewer’s note"}{" "}
                        <span className="gl-title-subject">{project.title}</span>
                      </>
                    )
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
                  : dialog === "review"
                    ? `Reviewer's note for ${project.title}`
                    : dialog === "submit"
                      ? `Submit ${project.title}`
                      : `${project.title} build log`
              }
              onClose={closeDialog}
            >
              {/* The paper sheet draws no head of its own, so the build log's heading lives
                  here. Outside the list/write ternary so it doesn't jump on view
                  switch. */}
              {dialog === "journal" && (
                <h2 className="gl-title gl-title--sheet">Build logs</h2>
              )}

              {dialog === "review" ? (
                // The reviewer's note, at full length. Real text in the DOM: no
                // tooltip, no title attribute, no CSS-generated content, and
                // nothing here clips the note. The sheet itself scrolls
                // (.gl-modal is max-height 90vh with overflow-y auto), so a
                // 2000-character note is read by scrolling, never truncated.
                <div className="boarding-review">
                  <p className="boarding-review-label">What the reviewer wrote</p>
                  <div className="boarding-review-note">{feedback}</div>
                  {/* R10: a reason with no next step is half a message. */}
                  <p className="boarding-review-next">{nextStep}</p>
                </div>
              ) : dialog === "submit" ? (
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
                        : "mt-4 border-t-2 border-dashed border-pix-ink/15 pt-3"
                    }
                  >
                    <input type="hidden" name="projectId" value={project.id} />
                    {deleteError ? (
                      <p role="alert" className="mb-2 text-sm font-bold text-pix-magenta">
                        {deleteError}
                      </p>
                    ) : null}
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

