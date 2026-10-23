import type { SlackMessage } from "@/lib/slack";

const slackApiBase = "https://slack.com/api";
const requestTimeoutMs = 5000;
const maxRetryAfterSeconds = 30;
const noResponseStatus = 0;

export type SlackFailureClass = "permanent" | "transient" | "config";

const permanentCodes = new Set([
  "user_not_found",
  "users_not_found",
  "user_disabled",
  "user_not_visible",
  "cannot_dm_bot",
  "invalid_users",
  "cannot_dm_self",
  "already_in_channel",
  "message_not_found",
]);

const transientCodes = new Set([
  "ratelimited",
  "rate_limited",
  "internal_error",
  "fatal_error",
  "service_unavailable",
  "request_timeout",
  "network_error",
]);

export function classifySlackError(code: string, status = 200): SlackFailureClass {
  if (status === 429 || status >= 500 || transientCodes.has(code)) return "transient";
  if (permanentCodes.has(code)) return "permanent";
  return "config";
}

export class SlackApiError extends Error {
  readonly method: string;
  readonly code: string;
  readonly status: number;
  readonly retryAfterSeconds: number | null;

  constructor(
    method: string,
    code: string,
    status: number,
    retryAfterSeconds: number | null,
  ) {
    super(`slack_${method}_${code}`);
    this.name = "SlackApiError";
    this.method = method;
    this.code = code;
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }

  get failureClass(): SlackFailureClass {
    return classifySlackError(this.code, this.status);
  }
}

function retryAfterOf(response: Response): number | null {
  const header = response.headers.get("retry-after");
  if (!header) return null;
  const seconds = Number(header);
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  return Math.min(seconds, maxRetryAfterSeconds);
}

export async function callSlack(
  token: string,
  method: string,
  body: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  let response: Response;
  try {
    response = await fetch(`${slackApiBase}/${method}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json; charset=utf-8",
      },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(requestTimeoutMs),
    });
  } catch {
    throw new SlackApiError(method, "network_error", noResponseStatus, null);
  }

  const retryAfter = retryAfterOf(response);
  if (!response.ok) {
    throw new SlackApiError(method, `http_${response.status}`, response.status, retryAfter);
  }

  let parsed: unknown;
  try {
    parsed = await response.json();
  } catch {
    throw new SlackApiError(method, "network_error", response.status, retryAfter);
  }

  if (!parsed || typeof parsed !== "object") {
    throw new SlackApiError(method, "network_error", response.status, retryAfter);
  }

  const payload = parsed as Record<string, unknown>;
  if (payload.ok !== true) {
    throw new SlackApiError(
      method,
      String(payload.error ?? "unknown_error"),
      response.status,
      retryAfter,
    );
  }
  return payload;
}

export async function openDm(token: string, slackId: string): Promise<string> {
  const opened = await callSlack(token, "conversations.open", { users: slackId });
  const channel = (opened.channel as { id?: unknown } | undefined)?.id;
  if (typeof channel !== "string" || !channel) {
    throw new SlackApiError("conversations.open", "no_channel", 200, null);
  }
  return channel;
}

export async function postDm(
  token: string,
  channelId: string,
  message: SlackMessage,
  clientMsgId: string,
): Promise<string> {
  const posted = await callSlack(token, "chat.postMessage", {
    channel: channelId,
    text: message.text,
    blocks: message.blocks,
    unfurl_links: false,
    unfurl_media: false,
    client_msg_id: clientMsgId,
  });
  const ts = posted.ts;
  if (typeof ts !== "string" || !ts) {
    throw new SlackApiError("chat.postMessage", "no_ts", 200, null);
  }
  return ts;
}

export async function updateDm(
  token: string,
  channelId: string,
  messageTs: string,
  message: SlackMessage,
): Promise<void> {
  await callSlack(token, "chat.update", {
    channel: channelId,
    ts: messageTs,
    text: message.text,
    blocks: message.blocks,
  });
}

export async function inviteToChannel(
  token: string,
  channelId: string,
  slackId: string,
): Promise<void> {
  await callSlack(token, "conversations.invite", { channel: channelId, users: slackId });
}

export async function listChannelMembers(
  token: string,
  channelId: string,
): Promise<Set<string>> {
  const members = new Set<string>();
  let cursor = "";

  do {
    const url = new URL("https://slack.com/api/conversations.members");
    url.searchParams.set("channel", channelId);
    url.searchParams.set("limit", "200");
    if (cursor) url.searchParams.set("cursor", cursor);

    let response: Response;
    try {
      response = await fetch(url, {
        method: "GET",
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
        signal: AbortSignal.timeout(requestTimeoutMs),
      });
    } catch {
      throw new SlackApiError("conversations.members", "network_error", noResponseStatus, null);
    }

    const retryAfter = retryAfterOf(response);
    if (!response.ok) {
      throw new SlackApiError(
        "conversations.members",
        `http_${response.status}`,
        response.status,
        retryAfter,
      );
    }

    let parsed: unknown;
    try {
      parsed = await response.json();
    } catch {
      throw new SlackApiError("conversations.members", "network_error", response.status, retryAfter);
    }

    if (!parsed || typeof parsed !== "object") {
      throw new SlackApiError("conversations.members", "network_error", response.status, retryAfter);
    }

    const payload = parsed as Record<string, unknown>;
    if (payload.ok !== true) {
      throw new SlackApiError(
        "conversations.members",
        String(payload.error ?? "unknown_error"),
        response.status,
        retryAfter,
      );
    }

    if (Array.isArray(payload.members)) {
      for (const member of payload.members) {
        if (typeof member === "string") members.add(member);
      }
    }

    const metadata = payload.response_metadata as { next_cursor?: unknown } | undefined;
    cursor = typeof metadata?.next_cursor === "string" ? metadata.next_cursor : "";
  } while (cursor);

  return members;
}
