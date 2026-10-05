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
import { submitProjectAction, type SubmitFormState } from "@/app/actions/submissions";
import { outcomeClassFor, outcomeFor, outcomeVariantFor } from "./noticeModel";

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

type Dialog = "journal" | "edit" | "submit" | null;

/**
 * The submission receipt, printed where the submit happened.
 *
 * Exported so the test can render it: it only exists behind a click, and the
 * judgement call it embodies is not visible in a screenshot.
 *
 * This is the half of the notification set that does **not** go in the page's
 * envelope, and the reason is worth stating plainly because the envelope is
 * otherwise the obvious home for it:
 *
 * `cutOk` is the answer to a click the maker made *on this card, seconds ago*,
 * and it is a success. Filing a success receipt in a mailbox the maker has to go
 * and find means the maker who just submitted sees their card unchanged — no
 * receipt on it, nothing new in the corner, because the corner they would have
 * looked at is on a different card, or on the page, which they are not looking
 * at because they are looking at the dialog they just confirmed in. That is a
 * maker being told, by the absence of any change, that their submission may as
 * well not have happened. A submit is the single most consequential action in
 * the product and its receipt belongs in the place the action was taken, at the
 * size it was taken at.
 *
 * The same reasoning covers `cutError`, the refusal half of the same action.
 *
 * The page-level envelope holds only what came out of the database — see
 * ./noticeModel. That split is not a convenience: the two halves have genuinely
 * different lifetimes. A server-derived notice is true whether or not anybody is
 * looking, so it can be collected for every project at once and would be
 * identical on the next page load. A receipt is true only for the few seconds
 * after one person's click, it belongs to one card, and putting it in a shared
 * list would also be actively misleading to anyone else reading the same list.
 *
 * The `role="status"` region below is how the receipt is announced, and it is
 * empty on first paint — which is the case that actually announces, unlike a
 * live region that already has content when the server renders it.
 */
export function SubmitReceipt({ ok }: { ok: string }) {
  return (
    <div className="boarding-submitted" data-tone="good">
      <p className="boarding-notif-head">Submitted</p>
      <p className="boarding-submitted-body">{ok}</p>
    </div>
  );
}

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

  // The status badge's wording, weight and colour all come from ./noticeModel,
  // because the page envelope headlines its entries with the same string. If
  // these were derived twice they would drift, and a maker would read "Rejected"
  // on the card and "Changes requested" in the mail for the same submission.
  const outcome = outcomeFor(project);
  const outcomeVariant = outcomeVariantFor(project);
  const outcomeClass = outcomeClassFor(project);
  // A decision the maker may not have come back to look at. Clears itself: once
  // they fix the project and resubmit, the latest submission is SUBMITTED again
  // and this goes away — so it is a marker, not a nag. No counter, no streak.
  const awaitingMaker = project.submissionStatus === "REJECTED";

  const gh = project.github;
  const blurb = project.description ?? gh?.description ?? null;
  const modern = dialog !== null;

  const [cutPending, setCutPending] = useState(false);
  const [cutError, setCutError] = useState<string | null>(null);
  const [cutOk, setCutOk] = useState<string | null>(null);
  const [note, setNote] = useState("");
  // Bumped when the confirmation is dismissed so the perforation comes back.
  const [tearReset, setTearReset] = useState(0);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [journalView, setJournalView] = useState<"list" | "write">("list");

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

  // The one live region on the card, and the only thing on it that speaks.
  //
  // The server-derived notices used to be `role="alert"` blocks in this very
  // flow. They are collected on the server now and listed in the page envelope,
  // so they are not in the DOM when the page paints and cannot announce
  // themselves on arrival — and on server-rendered HTML a live region that
  // already has content is silent anyway, which is why that was never reliable
  // to begin with. What replaces it is split by what each is actually for:
  //
  //   · the static ones (ariSendError, unifiedError, the reviewer's note) are
  //     carried by the page envelope's accessible name, which a screen-reader
  //     user reaches by tab or rotor without anything interrupting them;
  //   · the ones that arrive because the maker did something — a refused submit,
  //     a receipt — are spoken here, because a live region that is empty on
  //     mount and filled afterwards is exactly the case that does announce, and
  //     it does so at the same moment the old role="alert" did.
  //
  // Both are already component state, so this needs no extra state and no
  // effect: the paragraph is empty on first paint and gets its text when the
  // action it is reporting on resolves. The retry result is announced by the
  // envelope's own region, because that is where the retry button now lives.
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
          {/* The card's single live region. See `spoken` above for why this is
              the whole of the announcement story and not a second copy of the
              envelope's name. */}
          <p className="sr-only" role="status">{spoken}</p>
          {/* The corner row. Back to holding only the status badge: the per-card
              envelope is gone, replaced by one button at the top-right of the
              page (see ./MessageEnvelope), so a card with three messages waiting
              is now markup-identical to one with none. */}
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
            // The persistent, quiet marker, and the one thing deliberately left
            // out of the envelope. It is a fixed sentence — its height cannot
            // vary with a reason string, so it is not the height problem the
            // error blocks were — and it is the strongest signal on the card:
            // words in the ticket's own ink that a decision landed, readable
            // without a single tap. The envelope now lives a page away rather
            // than in this corner, which makes that more true, not less: filing
            // it behind a stamp would hand CONTEXT.md R11's failure — a maker who
            // cannot tell a decision landed ends up DMing the orgs — a fresh
            // cause. The note itself is one tap away, in the page's messages.
            <p className="boarding-awaiting">
              the reviewer came back on this — their note is in the messages
            </p>
          )}
        </div>
        <div className="boarding-links">
          <span className="boarding-label">Open build log ↗</span>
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
              {/* The paper sheet draws no head of its own, so the build log's heading lives
                  here. Outside the list/write ternary so it doesn't jump on view
                  switch. */}
              {dialog === "journal" && (
                <h2 className="gl-title gl-title--sheet">Build logs</h2>
              )}

              {dialog === "submit" ? (
                cutOk ? (
                  // The receipt replaces the form in the dialog the submit was
                  // made from, and the dialog's own close button is the way out.
                  // Deliberately *not* handed over to the page envelope: see the
                  // argument on `SubmitReceipt`. R10 applies to this too — a
                  // message the maker cannot reach is half a message, and this
                  // one is read the instant it lands because it lands here.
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
                      // No role here. The card's own live region announces this the
                      // instant it is set, and this inline copy is the same text
                      // sitting in front of the maker's eyes — two announcements of
                      // one failure is worse than one.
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
                        placeholder="Anything your reviewer should know — where to look, what's demoable."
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

