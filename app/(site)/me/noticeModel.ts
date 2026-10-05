import type { ProjectCardData, SubmissionStatus } from "./ProjectCard";

/**
 * Everything waiting on a maker's tickets, as plain data.
 *
 * This is the notice model, split out of ProjectCard because it no longer
 * belongs to one card. The envelope that lists it sits at the top-right of
 * `/me` and covers every project at once, and the collection happens on the
 * server, where the whole project list already is — so a maker with four
 * projects gets one sheet rather than four stamps to check.
 *
 * Two things are deliberately *not* in here, and the split is the whole design:
 *
 *   · **Persistent, server-derived.** `ariSendError`, `unifiedError` and the
 *     reviewer's note all come out of the database, so they exist before the
 *     maker touches anything and are collectable in one pass on the server.
 *     These go in the envelope.
 *
 *   · **Transient, action-derived.** `cutError` / `cutOk` are React state
 *     produced by the maker clicking *one* card seconds ago, and `retryError` /
 *     `retryPending` are produced by pressing retry. None of them survive a
 *     reload and none of them can be collected on the server, so they live with
 *     the control that caused them — the submit dialog on the card, and the
 *     retry button in the sheet. See the argument on `cutOk` in ProjectCard.
 *
 * Nothing here is a React node. Every field is serialisable so the server can
 * build these and hand them to the client envelope without a client boundary
 * problem, and so the derivation stays a pure function a test can call without
 * a DOM.
 */

/**
 * One thing waiting on one ticket.
 *
 * `tone` picks the rule the sheet draws the entry's spine in:
 *   alert     — something failed and is either retryable or escalated
 *   attention — a decision landed; the maker owes it a response
 */
export type Notice =
  | {
      key: "ari-send";
      tone: "alert";
      head: string;
      /** The server's own refusal, verbatim and unclamped. */
      error: string;
      /** Always true: this is the one fault a maker can clear themselves. */
      retry: true;
    }
  | {
      key: "unified";
      tone: "alert";
      head: string;
      error: string;
      /**
       * No retry, deliberately. Every one of these refusals is a data or
       * Airtable-side problem, so re-sending would fail identically; saying so
       * is more honest than a button that appears to work.
       */
      retry: false;
    }
  | {
      key: "review";
      tone: "attention";
      head: string;
      /** Null when the decision landed without a note left. */
      note: string | null;
      nextStep: string;
    }
  | {
      /**
       * A retry that worked, printed in place of the fault it cleared.
       *
       * It only ever exists as client state — a successful `retryAriSendAction`
       * clears `ariSendError` on the server, so a reload would never show it.
       * It is here so the sheet does not empty itself out from under a maker
       * who just pressed a button, not because it is mail.
       */
      key: "retry-ok";
      tone: "info";
      head: string;
      body: string;
    };

/** The slice of a project a notice can be derived from. */
export type NoticeProject = Pick<
  ProjectCardData,
  | "id"
  | "title"
  | "submissionStatus"
  | "reviewReason"
  | "ariSendError"
  | "ariDecision"
  | "unifiedError"
>;

/** One project's worth of mail. Only ever built for projects that have some. */
export type ProjectNotices = {
  id: string;
  title: string;
  notices: Notice[];
};

/**
 * What the reviewer decided, in the maker's words — the same string the status
 * badge prints. Lives here rather than in the card because the sheet's headline
 * and the badge must never drift apart: they read the same decision.
 */
export function outcomeFor(
  project: Pick<ProjectCardData, "submissionStatus" | "ariDecision">,
): string | null {
  if (project.submissionStatus === "ACCEPTED") return "Approved";
  if (project.submissionStatus === "REJECTED") {
    return project.ariDecision === "changes" ? "Changes requested" : "Rejected";
  }
  if (project.submissionStatus === "SUBMITTED") return "In review";
  return null;
}

export function outcomeVariantFor(
  project: Pick<ProjectCardData, "submissionStatus" | "ariDecision">,
): "default" | "outline" | "destructive" {
  if (project.submissionStatus === "ACCEPTED") return "default";
  if (project.submissionStatus === "REJECTED") {
    return project.ariDecision === "changes" ? "outline" : "destructive";
  }
  return "outline";
}

/** The one amber treatment: changes requested reads differently to rejected. */
export function outcomeClassFor(
  project: Pick<ProjectCardData, "submissionStatus" | "ariDecision">,
): string {
  return project.submissionStatus === "REJECTED" && project.ariDecision === "changes"
    ? "border-amber-200 bg-amber-100 text-amber-900"
    : "";
}

/**
 * What the maker can do next, printed under the note in the sheet.
 *
 * CONTEXT.md R10: never emit a rejection a maker cannot act on, so a note
 * without a next step is only half a message. Both negative decisions are stored
 * as status REJECTED, and for the maker the next move is identical either way.
 */
export function nextStepFor(submissionStatus: SubmissionStatus | null): string {
  return submissionStatus === "ACCEPTED"
    ? "Your hours for it are credited — you can spend them in the shop."
    : "Change whatever you want and send the project again, or ask us about it.";
}

/**
 * Everything waiting on one ticket, in the order a maker would act on it: faults
 * first, then the decision.
 *
 * Length is unbounded and deliberately so — nothing in this list is ever
 * rendered into a card, so however many lines a refusal runs to, every card in
 * the list is the same height. That is the whole reason this function exists in
 * place of six inline blocks.
 */
export function collectNotices(project: NoticeProject): Notice[] {
  const notices: Notice[] = [];
  const outcome = outcomeFor(project);

  if (project.ariSendError) {
    notices.push({
      key: "ari-send",
      tone: "alert",
      head: "Not sent for review",
      error: project.ariSendError,
      retry: true,
    });
  }

  if (project.unifiedError) {
    notices.push({
      key: "unified",
      tone: "alert",
      head: "Approved, but not in the programme database",
      error: project.unifiedError,
      retry: false,
    });
  }

  // The reviewer's own words, as one entry among the rest of the mail.
  //
  // It fires on a decision that is waiting on the maker even when no note was
  // left, because "the reviewer came back and there is nothing to read" is
  // still a message and R10 forbids filing a maker with a decision and no words.
  // It is not gated on the decision being negative either: an approval can carry
  // a note too, and it is still the reviewer's note.
  const note = project.reviewReason?.trim() || null;
  if (note || project.submissionStatus === "REJECTED") {
    notices.push({
      key: "review",
      tone: "attention",
      head: note
        ? outcome
          ? `${outcome} — what the reviewer wrote`
          : "What the reviewer wrote"
        : outcome
          ? `${outcome} — no note left`
          : "The reviewer came back",
      note,
      nextStep: nextStepFor(project.submissionStatus),
    });
  }

  return notices;
}

/** One project's mail, or null when it has none. */
export function collectProjectNotices(project: NoticeProject): ProjectNotices | null {
  const notices = collectNotices(project);
  return notices.length === 0 ? null : { id: project.id, title: project.title, notices };
}

/**
 * Every project's mail at once, for the page-level envelope.
 *
 * Faults before decisions *within* a project; projects in the order the page
 * already lists them (most recently touched first), so the sheet reads in the
 * same order as the cards below it.
 */
export function collectAllNotices(projects: NoticeProject[]): ProjectNotices[] {
  const out: ProjectNotices[] = [];
  for (const project of projects) {
    const group = collectProjectNotices(project);
    if (group) out.push(group);
  }
  return out;
}

/** Total messages across every project. What the envelope's badge counts. */
export function noticeTotal(groups: ProjectNotices[]): number {
  return groups.reduce((sum, g) => sum + g.notices.length, 0);
}

/**
 * The envelope's accessible name, and the reason it reads the way it does.
 *
 * It enumerates rather than only counting: "3 messages" tells a screen-reader
 * user that a control exists and nothing about what is behind it, and this
 * sheet's whole failure mode is a maker not learning that a decision landed
 * (CONTEXT.md R11). Each headline is attributed to its project, because
 * "which ticket is this about" is the other half of that failure — a bare list
 * of heads would leave the maker matching messages to cards by eye.
 */
export function noticeSummary(groups: ProjectNotices[]): string {
  const total = noticeTotal(groups);
  const counted = `${total} ${total === 1 ? "message" : "messages"}`;
  const listed = groups
    .map((g) => `${g.title} — ${g.notices.map((n) => n.head).join(", ")}`)
    .join("; ");
  return `${counted}: ${listed}`;
}