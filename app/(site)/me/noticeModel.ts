import type { ProjectCardData, SubmissionStatus } from "./ProjectCard";

export type Notice =
  | {
      key: "ari-send";
      tone: "alert";
      label: string;
      summary: string;
      detail: string;
      action: NoticeAction;
      nextStep: string;
      retry: true;
    }
  | {
      key: "unified";
      tone: "alert";
      label: string;
      summary: string;
      detail: string;
      action: NoticeAction;
      creditsSettled: boolean;
      nextStep: string;
      retry: false;
    }
  | {
      key: "review";
      tone: "attention";
      label: string;
      summary: string;
      detail: string | null;
      action: NoticeAction;
      nextStep: string;
      retry: false;
    }
  | {
      key: "retry-ok";
      tone: "info";
      label: string;
      summary: string;
    };

export type NoticeProject = Pick<
  ProjectCardData,
  | "id"
  | "title"
  | "submissionStatus"
  | "reviewReason"
  | "ariSendError"
  | "ariDecision"
  | "unifiedError"
  | "creditsAwarded"
>;

export type ProjectNotices = {
  id: string;
  title: string;
  notices: Notice[];
};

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

export function outcomeClassFor(
  project: Pick<ProjectCardData, "submissionStatus" | "ariDecision">,
): string {
  if (project.submissionStatus === "ACCEPTED") {
    return "border-govuk-green bg-govuk-green text-govuk-white hover:bg-govuk-green-dark";
  }
  if (project.submissionStatus === "REJECTED") {
    return project.ariDecision === "changes"
      ? "border-govuk-blue bg-govuk-blue text-govuk-white"
      : "border-govuk-red bg-govuk-red text-govuk-white hover:bg-govuk-red-dark";
  }
  return "border-govuk-black bg-govuk-white text-govuk-black";
}

export type NoticeAction = "edit" | "none" | "retry";

// What the participant has to do, in one word the row can act on. "none" is a real
// answer and gets said out loud, because silence reads as "something is wrong".
export function actionFor(submissionStatus: SubmissionStatus | null): NoticeAction {
  if (submissionStatus === "REJECTED") return "edit";
  if (submissionStatus === "ACCEPTED") return "none";
  return "none";
}

export function nextStepFor(submissionStatus: SubmissionStatus | null): string {
  if (submissionStatus === "ACCEPTED") {
    return "Your hours are credited, so you can spend them in the shop. You do not need to do anything.";
  }
  if (submissionStatus === "REJECTED") {
    return "Edit the project, then send it again. If you think this is wrong, reply to us.";
  }
  return "You do not need to do anything while this is with the reviewers.";
}

export function collectNotices(project: NoticeProject): Notice[] {
  const notices: Notice[] = [];
  const outcome = outcomeFor(project);
  const action = actionFor(project.submissionStatus);

  if (project.ariSendError) {
    notices.push({
      key: "ari-send",
      tone: "alert",
      // The decision first, in plain words, then what happened. The label is the
      // thing a maker scans for.
      label: outcome ?? "Not sent",
      summary: "We could not send this to the reviewers, so nobody has seen it yet.",
      detail: project.ariSendError,
      action,
      nextStep:
        "We will try again on our side. You do not need to do anything and nothing is lost.",
      retry: true,
    });
  }

  // A failed Unified push is only worth raising when the maker was actually approved.
  // For a rejected project the error just says it is not an accepted final, which is
  // the rejection restated. It was also headed "Approved" unconditionally.
  if (project.unifiedError && project.submissionStatus === "ACCEPTED") {
    notices.push({
      key: "unified",
      tone: "alert",
      label: "Approved",
      summary: "Approved, but not yet in the programme database.",
      detail: project.unifiedError,
      action: "none",
      // Only say the credits are safe when credits were actually awarded. This
      // printed unconditionally, so a maker whose award never settled was told
      // their money was fine.
      creditsSettled: project.creditsAwarded !== null,
      nextStep: project.creditsAwarded
        ? "Your credits are yours. This does not affect what you were paid. If it has not cleared in a few days, ask us."
        : "We have not paid this out yet. If it has not cleared in a few days, ask us.",
      retry: false,
    });
  }

  const note = project.reviewReason?.trim() || null;
  if (note || project.submissionStatus === "REJECTED") {
    notices.push({
      key: "review",
      tone: "attention",
      label: outcome ?? "The reviewers replied",
      summary: note
        ? "The reviewers left a note on this project."
        : "The reviewers replied to this project.",
      detail: note,
      action,
      nextStep: nextStepFor(project.submissionStatus),
      retry: false,
    });
  }

  return notices;
}

export function collectProjectNotices(project: NoticeProject): ProjectNotices | null {
  const notices = collectNotices(project);
  return notices.length === 0 ? null : { id: project.id, title: project.title, notices };
}

export function collectAllNotices(projects: NoticeProject[]): ProjectNotices[] {
  const out: ProjectNotices[] = [];
  for (const project of projects) {
    const group = collectProjectNotices(project);
    if (group) out.push(group);
  }
  return out;
}

export function noticeTotal(groups: ProjectNotices[]): number {
  return groups.reduce((sum, g) => sum + g.notices.length, 0);
}

export function noticeSummary(groups: ProjectNotices[]): string {
  const total = noticeTotal(groups);
  const counted = `${total} ${total === 1 ? "message" : "messages"}`;
  const listed = groups
    .map((g) => `${g.title}: ${g.notices.map((n) => n.label).join(", ")}`)
    .join("; ");
  return `${counted}: ${listed}`;
}
