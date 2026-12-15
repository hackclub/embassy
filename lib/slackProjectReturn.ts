import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { fetchSlackDisplayName } from "@/lib/slack-avatar";
import { escapeMrkdwn, type SlackBlock } from "@/lib/slack";
import {
  createReturnRequest,
  returnBlocker,
  type ReturnableSubmission,
} from "@/lib/services/project-return.service";

export const projectReturnConfirmAction = "projectReturnConfirm";
export const projectReturnCancelAction = "projectReturnCancel";

export interface ProjectReturnRequest {
  projectName: string;
  target:
    | { kind: "self" }
    | { kind: "slack"; slackId: string }
    | { kind: "email"; email: string }
    | { kind: "unclear" };
}

export interface ReturnCandidate {
  title: string;
  makerSlackId: string | null;
  submission: ReturnableSubmission | null;
}

export interface ProjectReturnDeps {
  findBySlackId: (
    slackId: string,
  ) => Promise<{ id: string; role: string } | null>;
  findByEmail: (email: string) => Promise<{ id: string } | null>;
  listCandidates: (userId: string) => Promise<ReturnCandidate[]>;
  searchProjects: (name: string) => Promise<ReturnCandidate[]>;
  displayName: (slackId: string | null) => Promise<string | null>;
  createRequest: typeof createReturnRequest;
}

function candidateSelect(userId: string | null) {
  return {
    title: true,
    submissions: {
      where: userId ? { userId } : {},
      orderBy: { createdAt: "desc" },
      take: 1,
      select: {
        id: true,
        userId: true,
        status: true,
        creditsAwarded: true,
        teamLeadSubmissionId: true,
        ariSubmissionId: true,
        reviewPlatform: true,
        ariPhase: true,
        ariDecision: true,
        user: { select: { slackId: true } },
        _count: { select: { teammates: true } },
      },
    },
  } satisfies Prisma.ProjectSelect;
}

function toCandidate(
  project: Prisma.ProjectGetPayload<{
    select: ReturnType<typeof candidateSelect>;
  }>,
): ReturnCandidate {
  const row = project.submissions[0];
  return {
    title: project.title,
    makerSlackId: row?.user.slackId ?? null,
    submission: row
      ? {
          id: row.id,
          userId: row.userId,
          status: row.status,
          creditsAwarded: row.creditsAwarded,
          teamLeadSubmissionId: row.teamLeadSubmissionId,
          teammateCount: row._count.teammates,
          holdsReview: Boolean(row.ariSubmissionId || row.reviewPlatform),
          ariPhase: row.ariPhase,
          ariDecision: row.ariDecision,
        }
      : null,
  };
}

export const projectReturnDeps: ProjectReturnDeps = {
  findBySlackId: (slackId) =>
    prisma.user.findUnique({
      where: { slackId },
      select: { id: true, role: true },
    }),
  findByEmail: (email) =>
    prisma.user.findFirst({
      where: { email: { equals: email, mode: "insensitive" } },
      select: { id: true },
    }),
  // the owner and any teammate on the project count as its maker
  listCandidates: async (userId) => {
    const projects = await prisma.project.findMany({
      where: {
        deletedAt: null,
        OR: [{ userId }, { members: { some: { userId } } }],
      },
      orderBy: { updatedAt: "desc" },
      take: 100,
      select: candidateSelect(userId),
    });
    return projects.map(toCandidate);
  },
  searchProjects: async (name) => {
    const projects = await prisma.project.findMany({
      where: {
        deletedAt: null,
        title: { contains: name, mode: "insensitive" },
      },
      orderBy: { updatedAt: "desc" },
      take: 50,
      select: candidateSelect(null),
    });
    return projects.map(toCandidate);
  },
  displayName: fetchSlackDisplayName,
  createRequest: createReturnRequest,
};

const triggerPattern =
  /\b(?:return|unsubmit|un-submit|give\s+back|send\s+back)\b\s+(?:(?:my|the|his|her|their)\s+)?(?:(?:project|ship|submission)\s+)?(.*)$/i;
const emailPattern = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;

export function parseProjectReturn(event: {
  text: string;
  mentions?: string[];
}): ProjectReturnRequest | null {
  const plain = event.text
    .replace(/<mailto:([^|>]+)(?:\|[^>]*)?>/gi, " $1 ")
    .replace(/<@[A-Z0-9]+(?:\|[^>]*)?>/g, " ");
  const emails = [
    ...new Set(
      (plain.match(emailPattern) ?? []).map((email) => email.toLowerCase()),
    ),
  ];
  const rest = plain.replace(emailPattern, " ").replace(/\s+/g, " ").trim();
  const matched = triggerPattern.exec(rest);
  if (!matched) return null;
  // "return" alone is too common; the sentence has to mention a project
  if (
    !/\b(?:project|ship|submission)\b/i.test(rest) &&
    !/\b(?:my|the)\b/i.test(rest)
  )
    return null;

  const projectName = (matched[1] ?? "")
    .replace(/\b(?:for|of)\s*$/i, "")
    .replace(/\bplease\b[.!?]*$/i, "")
    .replace(/^(?:for|of)\s+/i, "")
    .replace(/^["'“‘`]+|["'”’`.!?]+$/g, "")
    .trim();

  const mentions = [...new Set(event.mentions ?? [])];
  const targetCount = mentions.length + emails.length;
  let target: ProjectReturnRequest["target"] = { kind: "self" };
  if (targetCount > 1) target = { kind: "unclear" };
  else if (mentions[0]) target = { kind: "slack", slackId: mentions[0] };
  else if (emails[0]) target = { kind: "email", email: emails[0] };
  return { projectName, target };
}

export type ProjectReturnReply =
  | { kind: "text"; text: string }
  | { kind: "confirm"; text: string; blocks: SlackBlock[]; requestId: string };

export const neutralMakerName = "a maker";

export function confirmBlocks(
  title: string,
  makerName: string,
  requestId: string,
): SlackBlock[] {
  return [
    {
      type: "section",
      text: {
        type: "mrkdwn",
        text: `Return *${escapeMrkdwn(title)}* by ${escapeMrkdwn(makerName)} for changes? It leaves the review queue, the maker gets a DM, and they can edit it and submit again.`,
      },
    },
    {
      type: "actions",
      elements: [
        {
          type: "button",
          action_id: projectReturnConfirmAction,
          style: "primary",
          text: { type: "plain_text", text: "Confirm" },
          value: requestId,
        },
        {
          type: "button",
          action_id: projectReturnCancelAction,
          text: { type: "plain_text", text: "Cancel" },
          value: requestId,
        },
      ],
    },
  ];
}

function titleList(titles: string[]): string {
  return titles
    .slice(0, 10)
    .map((title) => `• ${escapeMrkdwn(title)}`)
    .join("\n");
}

function pickMatches(
  candidates: ReturnCandidate[],
  projectName: string,
): ReturnCandidate[] {
  const wanted = projectName.toLowerCase();
  const exact = candidates.filter(
    (candidate) => candidate.title.toLowerCase() === wanted,
  );
  if (exact.length > 0) return exact;
  return candidates.filter((candidate) =>
    candidate.title.toLowerCase().includes(wanted),
  );
}

export async function projectReturnReply(
  input: ProjectReturnRequest & { senderSlackId: string; channel: string },
  deps: ProjectReturnDeps,
): Promise<ProjectReturnReply> {
  const text = (message: string): ProjectReturnReply => ({
    kind: "text",
    text: message,
  });
  const sender = await deps.findBySlackId(input.senderSlackId);
  if (!sender)
    return text(
      "I couldn't find your Embassy account. Sign in to Embassy with Slack first.",
    );
  if (sender.role !== "SUPERADMIN")
    return text(
      "Only Embassy superadmins can return a project. Ask staff if yours needs to go back.",
    );

  if (input.target.kind === "unclear") {
    return text(
      "Tell me exactly one person, or just name the project: return <project name>.",
    );
  }
  if (!input.projectName)
    return text(
      "Tell me which project to return, like: return <project name>.",
    );

  let subject: { id: string } | null = null;
  if (input.target.kind === "slack")
    subject = await deps.findBySlackId(input.target.slackId);
  else if (input.target.kind === "email")
    subject = await deps.findByEmail(input.target.email);
  if (input.target.kind !== "self" && !subject)
    return text("I couldn't find an Embassy account for that person.");

  const candidates = subject
    ? await deps.listCandidates(subject.id)
    : await deps.searchProjects(input.projectName);
  const matches = pickMatches(candidates, input.projectName);
  if (matches.length === 0) {
    if (!subject)
      return text(
        `I couldn't find a project called "${escapeMrkdwn(input.projectName)}".`,
      );
    const titles = candidates.map((candidate) => candidate.title);
    return text(
      titles.length > 0
        ? `I couldn't find their project "${escapeMrkdwn(input.projectName)}". These are their projects:\n${titleList(titles)}`
        : "I couldn't find any projects for them.",
    );
  }
  if (matches.length > 1) {
    const lines = await Promise.all(
      matches.slice(0, 10).map(async (match) => {
        const name =
          (await deps.displayName(match.makerSlackId)) ?? neutralMakerName;
        return `• ${escapeMrkdwn(match.title)}, by ${escapeMrkdwn(name)}`;
      }),
    );
    return text(
      `More than one project matches. Say which one by mentioning the maker, like: return ${escapeMrkdwn(input.projectName)} for @maker.\n${lines.join("\n")}`,
    );
  }

  const match = matches[0]!;
  if (!match.submission)
    return text(
      `*${escapeMrkdwn(match.title)}* hasn't been submitted, so there is nothing to return.`,
    );
  const blocker = returnBlocker(match.submission);
  if (blocker) return text(`*${escapeMrkdwn(match.title)}*: ${blocker}`);

  const makerName =
    (await deps.displayName(match.makerSlackId)) ?? neutralMakerName;
  const requestId = await deps.createRequest({
    requesterSlackId: input.senderSlackId,
    requesterUserId: sender.id,
    submissionId: match.submission.id,
    channelId: input.channel,
  });
  return {
    kind: "confirm",
    text: `Return ${match.title} by ${makerName} for changes?`,
    blocks: confirmBlocks(match.title, makerName, requestId),
    requestId,
  };
}

export function outcomeMessage(
  title: string | null,
  kind: string,
  reason?: string,
): string {
  const name = title ? `*${escapeMrkdwn(title)}*` : "The project";
  switch (kind) {
    case "returned":
      return `${name} was returned with changes requested. The maker can edit it and submit it again.`;
    case "cancelled":
      return `Cancelled. ${name} stays where it is.`;
    case "expired":
      return "That confirmation expired. Ask me again if you still want to return it.";
    case "blocked":
      return `${reason ?? "I can't return that."} Nothing was changed.`;
    default:
      return "I couldn't pull it back from review, so nothing was changed. Try again in a moment.";
  }
}
