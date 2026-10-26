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

// slack only notifies for the special <!here> form, not a literal @here
export function parseBroadcastMentions(value: string): string {
  return value.replace(broadcastMentionRe, "<!$1>");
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
          "*Your project has been reviewed*\n" +
          `*${escapeMrkdwn(title)}*, *${label}*${hoursLine}`,
      },
    },
    {
      type: "section",
      text: {
        type: "mrkdwn",
        text: note
          ? `*Reviewer note*\n> ${escapeMrkdwn(note).slice(0, SECTION_TEXT_LIMIT - NOTE_RESERVED)}`
          : "*Reviewer note*\nThe reviewer didn't leave one. Ask us if you want the detail.",
      },
    },
  ];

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

export async function sendReviewDm(input: SendReviewDmInput): Promise<SlackSendResult> {
  const token = process.env.SLACK_BOT_TOKEN?.trim();
  if (!isSlackEnabled() || !token) {
    return { ok: false, error: "Slack is not configured." };
  }

  try {
    const opened = await slackApi(token, "conversations.open", { users: input.slackId });
    if (opened.ok !== true) {
      return { ok: false, error: `slack_open_failed:${String(opened.error ?? "unknown")}` };
    }
    const channel = (opened.channel as { id?: unknown } | undefined)?.id;
    if (typeof channel !== "string" || !channel) {
      return { ok: false, error: "slack_open_failed:no_channel" };
    }

    const message = buildReviewDm(input);
    const posted = await slackApi(token, "chat.postMessage", {
      channel,
      text: message.text,
      blocks: message.blocks,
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
