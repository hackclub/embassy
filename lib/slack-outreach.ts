import type { SlackBlock, SlackMessage } from "@/lib/slack";
import { getBaseUrl } from "@/lib/base-url";
import { createLogger } from "@/lib/logger";
import { slackConsentToken } from "@/lib/slack-consent-token";
import {
  listChannelMembers,
  openDm,
  postDm,
  SlackApiError,
} from "@/lib/slack-api";

export const outreachJoinAction = "outreach_join_channel";
export const outreachDenyAction = "outreach_deny";
export const outreachAllowAction = "outreach_allow";

const outreachLog = createLogger({ component: "slack-outreach" });

export function slackOutreachFlagOn(
  value: string | undefined = process.env.FEATURE_SLACK_OUTREACH,
): boolean {
  return (value ?? "").trim().toLowerCase() === "true";
}

export function isSlackOutreachEnabled(): boolean {
  return (
    slackOutreachFlagOn(process.env.FEATURE_SLACK_OUTREACH) &&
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

export function buildConsentDm(
  outreachId: string,
  options?: { alreadyInChannel?: boolean; manageUrl?: string },
): SlackMessage {
  const text = [
    "hey! it's us from embassy :)",
    "we have a channel where we share updates about embassy, and thought we'd give you a heads up here too! we'll occasionally dm you things we think you'd wanna know about, like upcoming deadlines, new features, or cool stuff happening around embassy.",
    "we'll keep it to things worth sharing, promise. and if you'd rather not get dms, you can always opt out anytime!",
  ].join("\n\n");
  const elements = options?.alreadyInChannel
    ? [button(outreachDenyAction, "Stop update DMs", outreachId, "danger")]
    : [
        button(outreachJoinAction, "Join the channel", outreachId, "primary"),
        button(outreachDenyAction, "Stop update DMs", outreachId, "danger"),
      ];
  const blocks: SlackBlock[] = [section(text), { type: "actions", elements }];
  if (options?.manageUrl) {
    blocks.push({
      type: "context",
      elements: [{ type: "mrkdwn", text: `<${options.manageUrl}|Manage update DMs on the website>` }],
    });
  }
  return { text, blocks };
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
        elements: [
          button(outreachDenyAction, "Stop update DMs", outreachId, "danger"),
        ],
      },
    ],
  };
}

export function buildJoinFailedDm(
  joinUrl: string,
  outreachId: string,
): SlackMessage {
  const text = joinUrl
    ? `I couldn't add you to the channel automatically. <${joinUrl}|Join it here> instead.`
    : "I couldn't add you to the channel automatically, the channel isn't set up yet. Your DM setting is unchanged.";
  return {
    text,
    blocks: [
      section(text),
      {
        type: "actions",
        elements: [
          button(outreachDenyAction, "Stop update DMs", outreachId, "danger"),
        ],
      },
    ],
  };
}

export function buildDeniedDm(outreachId: string): SlackMessage {
  const text =
    "Done, no more update DMs from Embassy. Project review results still arrive here. You can turn updates back on any time.";
  return {
    text,
    blocks: [
      section(text),
      {
        type: "actions",
        elements: [
          button(
            outreachAllowAction,
            "Turn DMs back on",
            outreachId,
            "primary",
          ),
        ],
      },
    ],
  };
}

export function buildAllowedDm(outreachId: string): SlackMessage {
  const text = "Okay, updates are back on. You can stop them again any time.";
  return {
    text,
    blocks: [
      section(text),
      {
        type: "actions",
        elements: [
          button(outreachDenyAction, "Stop update DMs", outreachId, "danger"),
        ],
      },
    ],
  };
}

export async function loadChannelMemberIds(
  token: string,
  channelId: string | undefined,
): Promise<Set<string>> {
  if (!token.trim() || !channelId?.trim()) return new Set();
  try {
    return await listChannelMembers(token, channelId);
  } catch (error) {
    if (error instanceof SlackApiError) {
      outreachLog.warn(
        { code: error.code },
        "could not load the updates channel members; treating everyone as not joined",
      );
      return new Set();
    }
    throw error;
  }
}

export type SlackSendOutcome =
  | { ok: true; channelId: string; messageTs: string }
  | { ok: false; failureClass: "permanent" | "config"; code: string }
  | {
      ok: false;
      failureClass: "transient";
      code: string;
      retryAfterSeconds?: number;
    };

export function nextSpacingMs(
  outcome: SlackSendOutcome,
  sendSpacingMs: number,
): number {
  if (
    !outcome.ok &&
    outcome.failureClass === "transient" &&
    outcome.retryAfterSeconds
  ) {
    return Math.min(
      Math.max(outcome.retryAfterSeconds * 1000, sendSpacingMs),
      30000,
    );
  }
  return sendSpacingMs;
}

export async function sendOutreachDm(input: {
  slackId: string;
  userId: string;
  outreachId: string;
  clientMsgId: string;
  alreadyInChannel?: boolean;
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
      buildConsentDm(input.outreachId, {
        alreadyInChannel: input.alreadyInChannel,
        manageUrl: `${getBaseUrl()}/api/slack/consent?uid=${encodeURIComponent(input.userId)}&token=${encodeURIComponent(slackConsentToken(input.userId))}&action=stop`,
      }),
      input.clientMsgId,
    );
    return { ok: true, channelId, messageTs };
  } catch (error) {
    if (error instanceof SlackApiError) {
      const failureClass = error.failureClass;
      if (failureClass === "transient") {
        return error.retryAfterSeconds
          ? {
              ok: false,
              failureClass,
              code: error.code,
              retryAfterSeconds: error.retryAfterSeconds,
            }
          : { ok: false, failureClass, code: error.code };
      }
      return { ok: false, failureClass, code: error.code };
    }
    return { ok: false, failureClass: "transient", code: "network_error" };
  }
}
