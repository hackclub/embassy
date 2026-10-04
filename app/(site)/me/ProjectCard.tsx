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

type Dialog = "journal" | "edit" | "submit" | "notify" | null;

/**
 * One thing waiting on this ticket.
 *
 * Every notification lives in the message sheet behind the envelope in the
 * card's top corner, never in the card's own flow. That is the whole point: a
 * card in a list must not grow taller because an error string ran to four
 * lines, so two cards for the same project differ only in content and never in
 * height.
 *
 * `tone` picks the rule the sheet draws the entry's spine in:
 *   alert     — something failed and is either retryable or escalated
 *   attention — a decision landed; the maker owes it a response
 *   info      — a receipt for something they just did
 */
type Notice = {
  key: string;
  tone: "alert" | "attention" | "info";
  /** Short headline. Uppercased by the sheet, and read by a screen reader. */
  head: string;
  body: React.ReactNode;
  action?: React.ReactNode;
};

/**
 * The message sheet: everything waiting on this ticket, one entry each, on the
 * same receipt the rest of the dialogs use.
 *
 * Nothing here is clipped, clamped or ellipsed. `.gl-modal` is max-height 90vh
 * with `overflow-y: auto`, so a 2000-character rejection or a four-line Airtable
 * refusal is read by scrolling — which is the whole of CONTEXT.md R10's original
 * fix for the reviewer's note, and it must not come back as a truncation when
 * the note moved in here.
 *
 * The empty state is reachable after all: an action taken inside the sheet can
 * clear the very thing that opened it (retrying a send that then succeeds), so
 * it says so plainly rather than rendering an empty box or yanking the sheet out
 * from under a maker who is still reading it.
 *
 * Exported with `collectNotices` so the test can render the sheet's contents
 * without a DOM: the sheet only exists behind a click, and these two invariants —
 * that the note is real text in ordinary flow, and that none of this text is in
 * the card — are exactly what a screenshot or a happy-path test cannot see.
 */
export function NoticeList({ notices }: { notices: Notice[] }) {
  if (notices.length === 0) {
    return (
      <p className="boarding-notif-clear">
        Nothing waiting on this ticket any more.
      </p>
    );
  }
  return (
    <ul className="boarding-notifs" role="list">
      {notices.map((notice) => (
        <li key={notice.key} className="boarding-notif" data-tone={notice.tone}>
          <p className="boarding-notif-head">{notice.head}</p>
          <div className="boarding-notif-body">{notice.body}</div>
          {notice.action}
        </li>
      ))}
    </ul>
  );
}

/** The live state the notices read, kept out of `collectNotices`'s signature as
 *  one object so the function stays a pure derivation of it. */
export type NoticeState = {
  /** "Approved" / "Changes requested" / … — headlines the reviewer's note. */
  outcome: string | null;
  nextStep: string;
  cutError: string | null;
  cutOk: string | null;
  retryError: string | null;
  retryPending: boolean;
  onRetry: () => void;
};

/**
 * Everything waiting on a ticket, in the order a maker would act on it: faults
 * first, then the decision, then receipts.
 *
 * Length is unbounded and deliberately so — nothing in this list is ever
 * rendered into the card, so however many lines a refusal runs to, the card
 * below is the same height. That is the whole reason this function exists in
 * place of six inline blocks.
 */
export function collectNotices(project: ProjectCardData, state: NoticeState): Notice[] {
  const { outcome, nextStep, cutError, cutOk, retryError, retryPending, onRetry } = state;
  const notices: Notice[] = [];

  if (project.ariSendError) {
    notices.push({
      key: "ari-send",
      tone: "alert",
      head: "Not sent for review",
      body: (
        <>
          {project.ariSendError}
          {retryError && <span className="boarding-notif-fresh">{retryError}</span>}
        </>
      ),
      // The retry travels with the fault it retries. It used to sit in a red
      // box on the card at 0.8125rem with no padding at all, which made it the
      // smallest target on the ticket and the only way out of a failure.
      action: (
        <button
          type="button"
          className="boarding-notif-action"
          onClick={onRetry}
          disabled={retryPending}
        >
          {retryPending ? "Sending…" : "Retry sending to Ari"}
        </button>
      ),
    });
  }

  // An approved project that never reached Unified. No retry button on purpose:
  // every one of these refusals is a data or Airtable-side problem, so re-sending
  // would fail identically. Saying so is more honest than a button that appears
  // to work. The reason text is already written for the operator and names the
  // exact remedy, so it is safe to show verbatim — nothing here leaks internals.
  if (project.unifiedError) {
    notices.push({
      key: "unified",
      tone: "alert",
      head: "Approved, but not in the programme database",
      body: (
        <>
          <p>{project.unifiedError}</p>
          <p>
            Your credits are yours either way — this doesn&apos;t affect what you
            were paid. We&apos;ve got it flagged to sort out. If it doesn&apos;t
            clear in a few days, ask us.
          </p>
        </>
      ),
    });
  }

  if (cutError) {
    notices.push({
      key: "cut-error",
      tone: "alert",
      head: "Not submitted",
      body: <p>{cutError}</p>,
    });
  }

  // The reviewer's own words, as one entry among the rest of the mail, in place
  // of the old "read the reviewer's note" link. Nothing here is gated on the
  // decision being negative: an approval can carry a note too, and it is still
  // the reviewer's note. It keeps the `.boarding-review*` treatment rather than
  // being restyled, because that is already the thing a 2000-character note is
  // read in — real text, its own line breaks kept, nothing clipped, the sheet
  // scrolls (CONTEXT.md R10).
  if (project.reviewReason?.trim()) {
    notices.push({
      key: "review",
      tone: "attention",
      head: outcome ? `${outcome} — what the reviewer wrote` : "What the reviewer wrote",
      body: (
        <div className="boarding-review">
          <div className="boarding-review-note">{project.reviewReason.trim()}</div>
          {/* R10: a reason with no next step is half a message. */}
          <p className="boarding-review-next">{nextStep}</p>
        </div>
      ),
    });
  }

  if (cutOk) {
    notices.push({
      key: "cut-ok",
      tone: "info",
      head: "Submitted",
      body: <p>{cutOk}</p>,
    });
  }

  return notices;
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
  // What the maker can do next, printed under the note inside the message sheet.
  // CONTEXT.md R10: never emit a rejection a maker cannot act on, so a note
  // without a next step is only half a message. Both negative decisions are
  // stored as status REJECTED, and for the maker the next move is identical
  // either way.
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

  function openNotifications() {
    // Reached two ways — the envelope in the corner, and the submit receipt
    // handing over to the sheet so its own message is read rather than filed
    // somewhere on the card. Both go through here so the tear bookkeeping above
    // still applies if we ever come from the stub.
    if (dialog === "submit") setTearReset((n) => n + 1);
    setDialog("notify");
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

  const notices = collectNotices(project, {
    outcome,
    nextStep,
    cutError,
    cutOk,
    retryError,
    retryPending,
    onRetry: () => void retryAri(),
  });

  // The envelope's accessible name. It enumerates what is waiting rather than
  // only counting it: "2 messages" tells a screen-reader user that a control
  // exists and nothing about what is behind it, and this card's whole failure
  // mode is a maker not learning that a decision landed (CONTEXT.md R11).
  const noticeSummary =
    notices.length === 0
      ? ""
      : `${notices.length} ${notices.length === 1 ? "message" : "messages"} for ${project.title}: ${notices
          .map((n) => n.head)
          .join("; ")}`;

  const hasFault = notices.some((n) => n.tone === "alert");

  // The one live region on the card, and the only message that announces.
  //
  // The faults and the decision used to be `role="alert"` blocks in this very
  // flow. Moving them behind the envelope means they are no longer in the DOM
  // when the page paints, so they cannot announce themselves on arrival — and on
  // server-rendered HTML a live region that already has content is silent
  // anyway, which is why that was never reliable to begin with. What replaces it
  // is split by what each is actually for:
  //
  //   · the static ones (ariSendError, unifiedError, the reviewer's note) are
  //     carried by the envelope's accessible name, which a screen-reader user
  //     reaches by tab or rotor without anything interrupting them;
  //   · the ones that arrive because the maker did something — a refused submit,
  //     a failed retry, a receipt — are spoken here, because a live region that
  //     is empty on mount and filled afterwards is exactly the case that does
  //     announce, and it does so at the same moment the old role="alert" did.
  //
  // All three are already component state, so this needs no extra state and no
  // effect: the paragraph is empty on first paint and gets its text when the
  // action it is reporting on resolves.
  const spoken = [retryError, cutError, cutOk].filter(Boolean).join(" ");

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
          {/* The corner row. It exists for the status badge and the envelope
              together, so an unflagged card looks exactly as it did and a
              flagged one gains no height either — the envelope's 44px target is
              bled into this row's own padding and bottom margin in CSS. */}
          {(outcome || notices.length > 0) && (
            <div className="boarding-badge-row">
              {outcome && (
                <Badge variant={outcomeVariant} className={`boarding-badge ${outcomeClass}`}>
                  {outcome}
                </Badge>
              )}
              {notices.length > 0 && (
                <button
                  type="button"
                  className="boarding-notif-btn"
                  onClick={openNotifications}
                  aria-haspopup="dialog"
                  aria-label={noticeSummary}
                  data-tone={hasFault ? "alert" : "attention"}
                >
                  <span className="boarding-notif-stamp" aria-hidden="true">
                    {/* Drawn rather than typed: an envelope glyph is not in the
                        mono face this ticket is set in, and a text character
                        renders as emoji on half the phones that would see it. */}
                    <svg viewBox="0 0 24 24" width="15" height="15" focusable="false">
                      <rect
                        x="2.75"
                        y="5.25"
                        width="18.5"
                        height="13.5"
                        rx="1.5"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.9"
                      />
                      <path
                        d="M3.6 6.6 12 13.2 20.4 6.6"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.9"
                        strokeLinecap="square"
                      />
                    </svg>
                  </span>
                  {/* The count, not just a dot: it is the only thing on the card
                      that distinguishes one thing waiting from three, and it is
                      what tells a maker the corner is worth opening at all. */}
                  <span className="boarding-notif-count" aria-hidden="true">
                    {notices.length}
                  </span>
                </button>
              )}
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
            // without a single tap. Filing that behind a 30px stamp reverses the
            // decision on purpose (see the comment in boarding-pass.css) and
            // hands CONTEXT.md R11's failure — a maker who cannot tell a
            // decision landed ends up DMing the orgs — a fresh cause. The note
            // itself is one tap away, in the sheet.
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
                  : dialog === "notify"
                    ? (
                      <>
                        Messages{" "}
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
                  : dialog === "notify"
                    ? `Messages for ${project.title}`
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

              {dialog === "notify" ? (
                <NoticeList notices={notices} />
              ) : dialog === "submit" ? (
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
                      else {
                        // Hand over to the sheet rather than closing on it. The
                        // receipt is now filed in the corner instead of printed on
                        // the card, so closing here would file a message the maker
                        // never sees. R10: a message with no route to read it is
                        // half a message.
                        openNotifications();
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

