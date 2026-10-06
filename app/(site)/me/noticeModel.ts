import type { ProjectCardData, SubmissionStatus } from "./ProjectCard";

export type Notice =
  | {
      key: "ari-send";
      tone: "alert";
      head: string;
      error: string;
      retry: true;
    }
  | {
      key: "unified";
      tone: "alert";
      head: string;
      error: string;
      creditsSettled: boolean;
      retry: false;
    }
  | {
      key: "review";
      tone: "attention";
      head: string;
      note: string | null;
      nextStep: string;
    }
  | {
      key: "retry-ok";
      tone: "info";
      head: string;
      body: string;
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

export function nextStepFor(submissionStatus: SubmissionStatus | null): string {
  return submissionStatus === "ACCEPTED"
    ? "Your hours for it are credited, so you can spend them in the shop."
    : "Change whatever you want and send the project again, or ask us about it.";
}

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

  // A failed Unified push is only worth telling a maker about when they were actually
// approved. For a rejected project it just says the submission is not an accepted
// final, which is the rejection restated and tells them nothing new. It was also
// headed "Approved" unconditionally, on a project that had been rejected.
if (project.unifiedError && project.submissionStatus === "ACCEPTED") {
    notices.push({
      key: "unified",
      tone: "alert",
      head: "Approved, but not in the programme database",
      error: project.unifiedError,
      // Only say the credits are safe when credits were actually awarded. This line
      // used to print unconditionally, so a maker whose award never settled was told
      // their money was fine.
      creditsSettled: project.creditsAwarded !== null,
      retry: false,
    });
  }

  const note = project.reviewReason?.trim() || null;
  if (note || project.submissionStatus === "REJECTED") {
    notices.push({
      key: "review",
      tone: "attention",
      head: note
        ? outcome
          ? `${outcome}: what the reviewer wrote`
          : "What the reviewer wrote"
        : outcome
          ? `${outcome}: no note left`
          : "The reviewer came back",
      note,
      nextStep: nextStepFor(project.submissionStatus),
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
    .map((g) => `${g.title}: ${g.notices.map((n) => n.head).join(", ")}`)
    .join("; ");
  return `${counted}: ${listed}`;
}