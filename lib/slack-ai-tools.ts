import { z } from "zod";
import { SlackApiError, callSlack, listChannelMembers } from "@/lib/slack-api";

export type SlackApiCall = (
  method: string,
  body: Record<string, unknown>,
) => Promise<Record<string, unknown>>;

export interface SlackTool {
  name: string;
  description: string;
  schema: z.ZodTypeAny;
}

const dayMs = 24 * 60 * 60 * 1000;
const maxHistoryMessages = 200;

const channelArg = z.string().min(1).max(80);
const daysArg = z.coerce.number().int().min(1).max(30).default(7);
const limitArg = z.coerce.number().int().min(1).max(100).default(30);

export const slackTools: SlackTool[] = [
  {
    name: "slack_list_channels",
    description:
      "List channels the bot can see, with whether the bot is a member.",
    schema: z.object({}),
  },
  {
    name: "slack_channel_stats",
    description:
      "Message count, active users and top posters for one channel over the last N days.",
    schema: z.object({ channel: channelArg, days: daysArg }),
  },
  {
    name: "slack_channel_history",
    description: "Recent messages from one channel over the last N days.",
    schema: z.object({ channel: channelArg, days: daysArg, limit: limitArg }),
  },
  {
    name: "slack_channel_members",
    description:
      "Members of one channel, with display names when users:read is granted.",
    schema: z.object({ channel: channelArg }),
  },
  {
    name: "slack_user_info",
    description: "Profile for one Slack user id.",
    schema: z.object({ user: z.string().min(1).max(80) }),
  },
];

interface ChannelRecord {
  id: string;
  name: string;
  isPrivate: boolean;
  isMember: boolean;
}

interface SlackMessageRecord {
  user?: unknown;
  text?: unknown;
  ts?: unknown;
  bot_id?: unknown;
  subtype?: unknown;
}

interface HistorySummary {
  messages: number;
  activeUsers: number;
  topPosters: Array<{ id: string; count: number }>;
  firstMessageAt: string | null;
  lastMessageAt: string | null;
}

function recordOf(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function textOf(value: unknown, max: number): string {
  return typeof value === "string" ? value.slice(0, max) : "";
}

function isoOf(seconds: number): string {
  return new Date(seconds * 1000).toISOString();
}

function isHumanMessage(message: SlackMessageRecord): boolean {
  return (
    typeof message.user === "string" &&
    !message.bot_id &&
    !message.subtype &&
    typeof message.ts === "string"
  );
}

function summarize(messages: SlackMessageRecord[]): HistorySummary {
  const counts = new Map<string, number>();
  let first: number | null = null;
  let last: number | null = null;
  let total = 0;

  for (const message of messages) {
    if (!isHumanMessage(message)) continue;
    const userId = message.user as string;
    const seconds = Number(message.ts);
    if (!Number.isFinite(seconds)) continue;
    total += 1;
    counts.set(userId, (counts.get(userId) ?? 0) + 1);
    if (first === null || seconds < first) first = seconds;
    if (last === null || seconds > last) last = seconds;
  }

  const topPosters = [...counts.entries()]
    .sort((left, right) => right[1] - left[1])
    .slice(0, 5)
    .map(([id, count]) => ({ id, count }));

  return {
    messages: total,
    activeUsers: counts.size,
    topPosters,
    firstMessageAt: first === null ? null : isoOf(first),
    lastMessageAt: last === null ? null : isoOf(last),
  };
}

// only the slack display name: real_name comes from the Hack Club auth sync
export function slackDisplayName(
  user: Record<string, unknown> | null | undefined,
): string {
  const profile = recordOf(user?.profile);
  const displayName = profile?.display_name;
  return typeof displayName === "string" ? displayName.trim() : "";
}

export function createSlackTools(options: {
  token: string;
  publicOnly?: boolean;
  call?: SlackApiCall;
  members?: (channelId: string) => Promise<Set<string>>;
}) {
  const call: SlackApiCall =
    options.call ?? ((method, body) => callSlack(options.token, method, body));
  const loadMembers =
    options.members ??
    ((channelId: string) => listChannelMembers(options.token, channelId));
  let channelCache: ChannelRecord[] | null = null;
  const userNames = new Map<string, string>();

  async function listChannels(): Promise<ChannelRecord[]> {
    if (channelCache) return channelCache;

    let payload: Record<string, unknown>;
    try {
      payload = await call("conversations.list", {
        types: "public_channel,private_channel",
        exclude_archived: true,
        limit: 200,
      });
    } catch (error) {
      if (!(error instanceof SlackApiError) || error.code !== "missing_scope")
        throw error;
      payload = await call("conversations.list", {
        types: "public_channel",
        exclude_archived: true,
        limit: 200,
      });
    }

    const channels: ChannelRecord[] = [];
    const rows = Array.isArray(payload.channels) ? payload.channels : [];
    for (const row of rows) {
      const record = recordOf(row);
      if (!record) continue;
      if (typeof record.id !== "string" || typeof record.name !== "string")
        continue;
      channels.push({
        id: record.id,
        name: record.name,
        isPrivate: record.is_private === true,
        isMember: record.is_member === true,
      });
    }

    channelCache = channels;
    return channels;
  }

  async function resolveChannel(raw: string): Promise<ChannelRecord> {
    const wanted = raw.trim().replace(/^#/, "").toLowerCase();
    const channels = await listChannels();
    const match =
      channels.find((channel) => channel.id === raw.trim()) ??
      channels.find((channel) => channel.name.toLowerCase() === wanted);
    if (!match) throw new Error("channel_not_found");
    if (options.publicOnly && match.isPrivate)
      throw new Error("private channels are only shown in a direct message");
    return match;
  }

  async function userName(userId: string): Promise<string> {
    const cached = userNames.get(userId);
    if (cached) return cached;

    let name = userId;
    try {
      const payload = await call("users.info", { user: userId });
      const user = recordOf(payload.user);
      name = slackDisplayName(user) || userId;
    } catch {
      name = userId;
    }
    userNames.set(userId, name);
    return name;
  }

  async function history(channelId: string, days: number, limit: number) {
    const oldest = String(Math.floor((Date.now() - days * dayMs) / 1000));
    const payload = await call("conversations.history", {
      channel: channelId,
      oldest,
      limit: Math.min(limit, maxHistoryMessages),
      inclusive: true,
    });
    const rows = Array.isArray(payload.messages) ? payload.messages : [];
    return rows
      .map((row) => recordOf(row))
      .filter(
        (row): row is Record<string, unknown> => row !== null,
      ) as SlackMessageRecord[];
  }

  async function run(
    name: string,
    rawArgs: Record<string, unknown>,
  ): Promise<unknown> {
    const tool = slackTools.find((candidate) => candidate.name === name);
    if (!tool) return { error: "unknown_tool", tool: name };

    const parsed = tool.schema.safeParse(rawArgs ?? {});
    if (!parsed.success) {
      return {
        error: "invalid_args",
        issues: parsed.error.issues.map((issue) => issue.message),
      };
    }

    const args = parsed.data as Record<string, unknown>;

    try {
      if (name === "slack_list_channels") {
        const channels = await listChannels();
        return {
          channels: channels
            .filter((channel) => !options.publicOnly || !channel.isPrivate)
            .slice(0, 100)
            .map((channel) => ({
            id: channel.id,
            name: channel.name,
            private: channel.isPrivate,
            member: channel.isMember,
          })),
        };
      }

      if (name === "slack_channel_stats") {
        const channel = await resolveChannel(String(args.channel));
        const days = Number(args.days);
        const messages = await history(channel.id, days, maxHistoryMessages);
        const summary = summarize(messages);
        const topPosters = await Promise.all(
          summary.topPosters.map(async (poster) => ({
            user: poster.id,
            name: await userName(poster.id),
            messages: poster.count,
          })),
        );
        return {
          channel: `#${channel.name}`,
          days,
          messages: summary.messages,
          activeUsers: summary.activeUsers,
          topPosters,
          firstMessageAt: summary.firstMessageAt,
          lastMessageAt: summary.lastMessageAt,
        };
      }

      if (name === "slack_channel_history") {
        const channel = await resolveChannel(String(args.channel));
        const days = Number(args.days);
        const limit = Number(args.limit);
        const messages = await history(channel.id, days, limit);
        const rows = messages
          .filter((message) => isHumanMessage(message))
          .slice(0, limit)
          .map((message) => ({
            user: message.user as string,
            text: textOf(message.text, 500),
            ts: message.ts as string,
          }));
        return { channel: `#${channel.name}`, days, messages: rows };
      }

      if (name === "slack_channel_members") {
        const channel = await resolveChannel(String(args.channel));
        const members = await loadMembers(channel.id);
        const ids = [...members].slice(0, 50);
        const named = await Promise.all(
          ids.map(async (id) => ({ id, name: await userName(id) })),
        );
        return {
          channel: `#${channel.name}`,
          count: members.size,
          members: named,
        };
      }

      if (name === "slack_user_info") {
        const userId = String(args.user).trim();
        const payload = await call("users.info", { user: userId });
        const user = recordOf(payload.user) ?? {};
        return {
          id: userId,
          displayName: slackDisplayName(user) || null,
          title: typeof user.title === "string" ? user.title : null,
          deleted: user.deleted === true,
        };
      }
    } catch (error) {
      if (error instanceof SlackApiError) {
        const hint =
          error.code === "not_in_channel"
            ? "the bot must be invited to this channel"
            : undefined;
        return { error: error.code, hint };
      }
      return { error: error instanceof Error ? error.message : "tool_failed" };
    }

    return { error: "unknown_tool", tool: name };
  }

  return { tools: slackTools, run };
}
