import { fraudReviewMessage } from "@/lib/fraud-review";

const SLACK_API_BASE = "https://slack.com/api";

// Slack section text tops out at 3000 characters; leave room for the header.
const SECTION_TEXT_LIMIT = 3000;
const NOTE_RESERVED = 64;
const API_TIMEOUT_MS = 5000;

function flagOn(value: string | undefined): boolean {
  return (value ?? "").trim().toLowerCase() === "true";
}

export function isSlackEnabled(): boolean {
  return flagOn(process.env.FEATURE_SLACK) && Boolean(process.env.SLACK_BOT_TOKEN?.trim());
}

export type ReviewableStatus = "ACCEPTED" | "REJECTED";

export function reviewStatusLabel(
  status: ReviewableStatus,
  ariDecision?: string | null,
): string {
  if (status === "ACCEPTED") return "Approved";
  if (ariDecision === "changes") return "Changes requested";
  return "Rejected";
}

// reviewer prose is arbitrary; escape mrkdwn so it cannot smuggle links or mentions.
export function escapeMrkdwn(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

export type SlackBlock = { type: string } & Record<string, unknown>;

const broadcastMentionRe = /(?<![\w<])@(here|channel|everyone)\b/g;
const labelledBroadcastMentionRe = /<!(here|channel|everyone)\|[^>]*>/g;

// slack only notifies for the bare special mention, not @here or a labelled form
export function parseBroadcastMentions(value: string): string {
  return value
    .replace(labelledBroadcastMentionRe, "<!$1>")
    .replace(broadcastMentionRe, "<!$1>");
}

export function parseBroadcastMentionsDeep<T>(value: T): T {
  if (typeof value === "string") {
    return parseBroadcastMentions(value) as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => parseBroadcastMentionsDeep(item)) as T;
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        key === "url" || key.endsWith("_url")
          ? item
          : parseBroadcastMentionsDeep(item),
      ]),
    ) as T;
  }
  return value;
}

export interface SlackMessage {
  text: string;
  blocks: SlackBlock[];
}

export interface ReviewDmContent {
  title: string;
  status: ReviewableStatus;
  ariDecision?: string | null;
  note?: string | null;
  dashboardUrl?: string | null;
  approvedHours?: number | null;
  recordedHours?: number | null;
  permanentlyRejected?: boolean;
  returnedByStaff?: boolean;
}

export interface RevertDmContent {
  title: string;
  reason: string | null;
  dashboardUrl?: string | null;
}

export function buildReviewDm(input: ReviewDmContent): SlackMessage {
  const title = input.title.trim() || "Your project";
  const label = reviewStatusLabel(input.status, input.ariDecision);
  const note = (input.note ?? "").trim();
  const hours = input.approvedHours ?? input.recordedHours;
  const hoursLine = hours != null ? `, ${Math.round(hours * 10) / 10}h` : "";

  const blocks: SlackBlock[] = [
    {
      type: "section",
      text: {
        type: "mrkdwn",
        text:
          (input.returnedByStaff
            ? "*Your project was returned by staff*\n"
            : "*Your project has been reviewed*\n") +
          `*${escapeMrkdwn(title)}*, *${label}*${hoursLine}`,
      },
    },
    {
      type: "section",
      text: {
        type: "mrkdwn",
        text: input.returnedByStaff
          ? "*What happens next*\nStaff returned this project so you can edit it and send it again. Open it in Embassy, make your changes and resubmit."
          : note
          ? `*Reviewer note*\n> ${escapeMrkdwn(note).slice(0, SECTION_TEXT_LIMIT - NOTE_RESERVED)}`
          : "*Reviewer note*\nThe reviewer didn't leave one. Ask us if you want the detail.",
      },
    },
  ];

  if (input.permanentlyRejected) {
    blocks.push({
      type: "section",
      text: {
        type: "mrkdwn",
        text: "*This project can't be shipped again.* The rejection is permanent, so it can't be reshipped.",
      },
    });
  }

  if (input.dashboardUrl) {
    blocks.push({
      type: "section",
      text: { type: "mrkdwn", text: `<${input.dashboardUrl}|Open your Embassy dashboard>` },
    });
  }

  return { text: `Your project "${title}" has been reviewed: ${label}.`, blocks };
}

async function slackApi(
  token: string,
  method: string,
  body: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const res = await fetch(`${SLACK_API_BASE}/${method}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json; charset=utf-8",
    },
    body: JSON.stringify(body),
    cache: "no-store",
    signal: AbortSignal.timeout(API_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`Slack ${method} responded HTTP ${res.status}`);
  }
  return (await res.json()) as Record<string, unknown>;
}

export interface SendReviewDmInput extends ReviewDmContent {
  slackId: string;
}

export type SlackSendResult = { ok: true } | { ok: false; error: string };

async function postDm(
  token: string,
  slackId: string,
  message: SlackMessage | { text: string },
): Promise<SlackSendResult> {
  try {
    const opened = await slackApi(token, "conversations.open", { users: slackId });
    if (opened.ok !== true) {
      return { ok: false, error: `slack_open_failed:${String(opened.error ?? "unknown")}` };
    }
    const channel = (opened.channel as { id?: unknown } | undefined)?.id;
    if (typeof channel !== "string" || !channel) {
      return { ok: false, error: "slack_open_failed:no_channel" };
    }

    const posted = await slackApi(token, "chat.postMessage", {
      channel,
      text: message.text,
      ...("blocks" in message ? { blocks: message.blocks } : {}),
      unfurl_links: false,
      unfurl_media: false,
    });
    if (posted.ok !== true) {
      return { ok: false, error: `slack_post_failed:${String(posted.error ?? "unknown")}` };
    }
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Slack send failed.",
    };
  }
}

function slackToken(): string | null {
  const token = process.env.SLACK_BOT_TOKEN?.trim();
  if (!isSlackEnabled() || !token) return null;
  return token;
}

export async function sendReviewDm(input: SendReviewDmInput): Promise<SlackSendResult> {
  const token = slackToken();
  if (!token) return { ok: false, error: "Slack is not configured." };
  return postDm(token, input.slackId, buildReviewDm(input));
}

export async function sendFraudReviewDm(input: {
  slackId: string;
  title: string;
  shopUrl: string;
}): Promise<SlackSendResult> {
  const token = slackToken();
  if (!token) return { ok: false, error: "Slack is not configured." };
  return postDm(token, input.slackId, {
    text: escapeMrkdwn(fraudReviewMessage(input.title, input.shopUrl)),
  });
}

export function buildRevertDm(input: RevertDmContent): SlackMessage {
  const title = input.title.trim() || "Your project";
  const reason = (input.reason ?? "").trim();
  const blocks: SlackBlock[] = [
    {
      type: "section",
      text: {
        type: "mrkdwn",
        text:
          `*${escapeMrkdwn(title)} sent back for review*\n` +
          "Your project was approved before it reached the full review, so we've sent it back " +
          "for another pass. Any credits it earned were held until the new decision — no " +
          "action needed from you.",
      },
    },
  ];
  if (reason) {
    blocks.push({
      type: "section",
      text: {
        type: "mrkdwn",
        text: `*Why*\n> ${escapeMrkdwn(reason).slice(0, SECTION_TEXT_LIMIT - NOTE_RESERVED)}`,
      },
    });
  }
  if (input.dashboardUrl) {
    blocks.push({
      type: "section",
      text: {
        type: "mrkdwn",
        text: `<${input.dashboardUrl}|Open your Embassy dashboard>`,
      },
    });
  }
  return {
    text: `Your project "${title}" was sent back for another review.`,
    blocks,
  };
}

export async function sendRevertDm(input: {
  slackId: string;
} & RevertDmContent): Promise<SlackSendResult> {
  const token = slackToken();
  if (!token) return { ok: false, error: "Slack is not configured." };
  return postDm(token, input.slackId, buildRevertDm(input));
}
