import { prisma } from "@/lib/prisma";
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
  submission: ReturnableSubmission | null;
}

export interface ProjectReturnDeps {
  findBySlackId: (
    slackId: string,
  ) => Promise<{ id: string; role: string } | null>;
  findByEmail: (email: string) => Promise<{ id: string } | null>;
  listCandidates: (userId: string) => Promise<ReturnCandidate[]>;
  createRequest: typeof createReturnRequest;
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
      select: {
        title: true,
        submissions: {
          where: { userId },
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
            _count: { select: { teammates: true } },
          },
        },
      },
    });
    return projects.map((project) => {
      const row = project.submissions[0];
      return {
        title: project.title,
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
    });
  },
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

export function confirmBlocks(title: string, requestId: string): SlackBlock[] {
  return [
    {
      type: "section",
      text: {
        type: "mrkdwn",
        text: `Return *${escapeMrkdwn(title)}* to draft? It leaves the review queue and you can edit it and submit again.`,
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

  const isSuperadmin = sender.role === "SUPERADMIN";
  if (input.target.kind === "unclear") {
    return text(
      'Tell me exactly one person, or just say "return my project <name>".',
    );
  }
  if (input.target.kind !== "self" && !isSuperadmin) {
    return text("You can only return your own projects.");
  }

  let subject: { id: string } | null = sender;
  if (input.target.kind === "slack")
    subject = await deps.findBySlackId(input.target.slackId);
  else if (input.target.kind === "email")
    subject = await deps.findByEmail(input.target.email);
  if (!subject)
    return text("I couldn't find an Embassy account for that person.");
  const owner = subject.id === sender.id ? "your" : "their";

  if (!input.projectName)
    return text(
      'Tell me which project to return, like "return my project <name>".',
    );

  const candidates = await deps.listCandidates(subject.id);
  const wanted = input.projectName.toLowerCase();
  let matches = candidates.filter(
    (candidate) => candidate.title.toLowerCase() === wanted,
  );
  if (matches.length === 0) {
    matches = candidates.filter((candidate) =>
      candidate.title.toLowerCase().includes(wanted),
    );
  }
  if (matches.length === 0) {
    const titles = candidates.map((candidate) => candidate.title);
    return text(
      titles.length > 0
        ? `I couldn't find ${owner} project "${escapeMrkdwn(input.projectName)}". These are ${owner} projects:\n${titleList(titles)}`
        : `I couldn't find any projects for ${owner === "your" ? "you" : "them"}.`,
    );
  }
  if (matches.length > 1) {
    return text(
      `More than one of ${owner} projects matches. Which one?\n${titleList(matches.map((match) => match.title))}`,
    );
  }

  const match = matches[0]!;
  if (!match.submission)
    return text(
      `*${escapeMrkdwn(match.title)}* hasn't been submitted, so there is nothing to return.`,
    );
  const blocker = returnBlocker(match.submission);
  if (blocker) return text(`*${escapeMrkdwn(match.title)}*: ${blocker}`);

  const requestId = await deps.createRequest({
    requesterSlackId: input.senderSlackId,
    requesterUserId: sender.id,
    submissionId: match.submission.id,
    channelId: input.channel,
  });
  const summary = `Return ${match.title} to draft?`;
  return {
    kind: "confirm",
    text: summary,
    blocks: confirmBlocks(match.title, requestId),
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
      return `${name} is back in draft. You can edit it and submit it again.`;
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
