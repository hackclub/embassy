import type { SlackMessage } from "@/lib/slack";
import { openDm, postDm, SlackApiError, type SlackFailureClass } from "@/lib/slack-api";

export const outreachJoinAction = "outreach_join_channel";
export const outreachDenyAction = "outreach_deny";
export const outreachAllowAction = "outreach_allow";

function flagOn(value: string | undefined): boolean {
  return (value ?? "").trim().toLowerCase() === "true";
}

export function isSlackOutreachEnabled(): boolean {
  return (
    flagOn(process.env.FEATURE_SLACK_OUTREACH) &&
    Boolean(process.env.SLACK_BOT_TOKEN?.trim())
  );
}

export function outreachAllowlist(
  raw: string = process.env.SLACK_OUTREACH_ALLOWED_SLACK_IDS ?? "",
): string[] {
  return raw
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
}

export function outreachAllowed(
  slackId: string,
  nodeEnv: string = process.env.NODE_ENV ?? "development",
  allowlist: string[] = outreachAllowlist(),
): boolean {
  if (nodeEnv === "production") {
    return allowlist.length === 0 || allowlist.includes(slackId);
  }
  return allowlist.includes(slackId);
}

function section(text: string) {
  return { type: "section", text: { type: "mrkdwn", text } };
}

function button(
  actionId: string,
  label: string,
  value: string,
  style: "primary" | "danger",
) {
  return {
    type: "button",
    action_id: actionId,
    style,
    text: { type: "plain_text", text: label },
    value,
  };
}

export function buildConsentDm(outreachId: string): SlackMessage {
  const text =
    "Hey — it's the Embassy team. We've started a channel for updates, and we'll sometimes DM you things worth a look: deadlines, new features, that kind of thing. You can stop DMs any time.";
  return {
    text,
    blocks: [
      section(text),
      {
        type: "actions",
        elements: [
          button(outreachJoinAction, "Join the channel", outreachId, "primary"),
          button(outreachDenyAction, "Stop DMs from Embassy", outreachId, "danger"),
        ],
      },
    ],
  };
}

export function buildJoinedDm(outreachId: string): SlackMessage {
  const text =
    "You're in the channel. Updates land there first. DMs stay on unless you stop them.";
  return {
    text,
    blocks: [
      section(text),
      {
        type: "actions",
        elements: [button(outreachDenyAction, "Stop DMs from Embassy", outreachId, "danger")],
      },
    ],
  };
}

export function buildJoinFailedDm(joinUrl: string, outreachId: string): SlackMessage {
  const text = joinUrl
    ? `I couldn't add you to the channel automatically. <${joinUrl}|Join it here> instead.`
    : "I couldn't add you to the channel automatically — the channel isn't set up yet. Your DM setting is unchanged.";
  return {
    text,
    blocks: [
      section(text),
      {
        type: "actions",
        elements: [button(outreachDenyAction, "Stop DMs from Embassy", outreachId, "danger")],
      },
    ],
  };
}

export function buildDeniedDm(outreachId: string): SlackMessage {
  const text =
    "Done — no more DMs from Embassy, including project review results. Those will show on your dashboard instead.";
  return {
    text,
    blocks: [
      section(text),
      {
        type: "actions",
        elements: [button(outreachAllowAction, "Turn DMs back on", outreachId, "primary")],
      },
    ],
  };
}

export function buildAllowedDm(outreachId: string): SlackMessage {
  const text = "Okay — DMs are back on. You can stop them again any time.";
  return {
    text,
    blocks: [
      section(text),
      {
        type: "actions",
        elements: [button(outreachDenyAction, "Stop DMs from Embassy", outreachId, "danger")],
      },
    ],
  };
}

export type SlackSendOutcome =
  | { ok: true; channelId: string; messageTs: string }
  | { ok: false; failureClass: SlackFailureClass; code: string };

export async function sendOutreachDm(input: {
  slackId: string;
  outreachId: string;
  clientMsgId: string;
}): Promise<SlackSendOutcome> {
  const token = process.env.SLACK_BOT_TOKEN?.trim();
  if (!isSlackOutreachEnabled() || !token) {
    return { ok: false, failureClass: "config", code: "slack_disabled" };
  }
  try {
    const channelId = await openDm(token, input.slackId);
    const messageTs = await postDm(
      token,
      channelId,
      buildConsentDm(input.outreachId),
      input.clientMsgId,
    );
    return { ok: true, channelId, messageTs };
  } catch (error) {
    if (error instanceof SlackApiError) {
      return { ok: false, failureClass: error.failureClass, code: error.code };
    }
    return { ok: false, failureClass: "transient", code: "network_error" };
  }
}
