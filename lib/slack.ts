/**
 * Slack Web API client for the review bot.
 *
 * This module is deliberately free of any database import: it only builds and
 * sends messages, so it can be unit-tested with a stubbed `fetch` and imported
 * from anywhere without pulling in Prisma. The DB-facing orchestration lives in
 * `lib/services/review-notify.service.ts`.
 *
 * The bot posts a DM to the maker when their submission is reviewed. Slack
 * delivery is best-effort by design: it must never be able to fail a review,
 * reverse credits, or ask Ari to retry a delivery that already settled.
 */

const SLACK_API_BASE = "https://slack.com/api";

// Slack section text tops out at 3000 characters. The header and the label
// line are small, so leave room for them when truncating the reviewer note.
const SECTION_TEXT_LIMIT = 3000;
const NOTE_RESERVED = 64;
const API_TIMEOUT_MS = 5000;

function flagOn(value: string | undefined): boolean {
  return (value ?? "").trim().toLowerCase() === "true";
}

/**
 * Slack DMs are opt-in: both the flag and a bot token have to be present, so a
 * deployment that never configured Slack simply never sends anything.
 */
export function isSlackEnabled(): boolean {
  return flagOn(process.env.FEATURE_SLACK) && Boolean(process.env.SLACK_BOT_TOKEN?.trim());
}

export type ReviewableStatus = "ACCEPTED" | "REJECTED";

/** The same words the maker sees on their project card (`noticeModel.ts`). */
export function reviewStatusLabel(
  status: ReviewableStatus,
  ariDecision?: string | null,
): string {
  if (status === "ACCEPTED") return "Approved";
  if (ariDecision === "changes") return "Changes requested";
  return "Rejected";
}

/**
 * Escape Slack's mrkdwn control characters. Reviewer prose is arbitrary text,
 * and an unescaped `<` would let it smuggle in a link or an `@`/`!channel`
 * mention, so `&`, `<` and `>` are all escaped here.
 */
export function escapeMrkdwn(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

export type SlackBlock = { type: string } & Record<string, unknown>;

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
}

/** Pure message builder, so the wording is unit-testable without any network. */
export function buildReviewDm(input: ReviewDmContent): SlackMessage {
  const title = input.title.trim() || "Your project";
  const label = reviewStatusLabel(input.status, input.ariDecision);
  const note = (input.note ?? "").trim();

  const blocks: SlackBlock[] = [
    {
      type: "section",
      text: {
        type: "mrkdwn",
        text:
          "*Your project has been reviewed*\n" +
          `*${escapeMrkdwn(title)}* — *${label}*`,
      },
    },
    {
      type: "section",
      text: {
        type: "mrkdwn",
        text: note
          ? `*Reviewer note*\n${escapeMrkdwn(note).slice(0, SECTION_TEXT_LIMIT - NOTE_RESERVED)}`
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

  // Plain-text fallback, shown in the notification preview and screen readers.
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

/**
 * Open (or reuse) the DM with the maker and post the review message. Returns a
 * result rather than throwing so the caller can log and continue.
 */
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
