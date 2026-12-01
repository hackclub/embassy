import { describe, expect, it } from "bun:test";
import { SlackApiError } from "@/lib/slack-api";
import {
  createSlackTools,
  slackTools,
  type SlackApiCall,
} from "@/lib/slack-ai-tools";

interface RecordedCall {
  method: string;
  body: Record<string, unknown>;
}

function fakeSlack(
  overrides: Partial<
    Record<string, (body: Record<string, unknown>) => unknown>
  > = {},
) {
  const calls: RecordedCall[] = [];
  const call: SlackApiCall = async (method, body) => {
    calls.push({ method, body });
    const override = overrides[method];
    if (override) return override(body) as Record<string, unknown>;

    if (method === "conversations.list") {
      return {
        channels: [
          { id: "C1", name: "general", is_member: true },
          { id: "C2", name: "random", is_member: false },
        ],
      };
    }
    if (method === "conversations.history") {
      return {
        messages: [
          { user: "U1", text: "first", ts: "1700000000.000100" },
          { user: "U2", text: "second", ts: "1700000100.000100" },
          { user: "U1", text: "third", ts: "1700000200.000100" },
          { bot_id: "B1", text: "bot note", ts: "1700000300.000100" },
          {
            user: "U3",
            subtype: "message_changed",
            text: "edited",
            ts: "1700000400.000100",
          },
        ],
      };
    }
    if (method === "users.info") {
      const user = String(body.user);
      return {
        user: {
          id: user,
          name: `handle-${user}`,
          real_name: `legal-${user}`,
          profile: user === "U3" ? {} : { display_name: `name-${user}` },
        },
      };
    }
    throw new SlackApiError(method, "unexpected_method", 200, null);
  };
  return { call, calls };
}

describe("createSlackTools", () => {
  it("lists channels the bot can see", async () => {
    const { call } = fakeSlack();
    const tools = createSlackTools({ token: "x", call });
    const result = (await tools.run("slack_list_channels", {})) as {
      channels: Array<{
        id: string;
        name: string;
        private: boolean;
        member: boolean;
      }>;
    };
    expect(result.channels).toEqual([
      { id: "C1", name: "general", private: false, member: true },
      { id: "C2", name: "random", private: false, member: false },
    ]);
  });

  it("falls back to public channels when the token lacks groups:read", async () => {
    let attempts = 0;
    const { call } = fakeSlack({
      "conversations.list": () => {
        attempts += 1;
        if (attempts === 1)
          throw new SlackApiError(
            "conversations.list",
            "missing_scope",
            200,
            null,
          );
        return { channels: [{ id: "C1", name: "general", is_member: true }] };
      },
    });
    const tools = createSlackTools({ token: "x", call });
    const result = (await tools.run("slack_list_channels", {})) as {
      channels: unknown[];
    };
    expect(result.channels).toHaveLength(1);
    expect(attempts).toBe(2);
  });

  it("summarises a channel by counting human messages only", async () => {
    const { call } = fakeSlack();
    const tools = createSlackTools({ token: "x", call });
    const result = (await tools.run("slack_channel_stats", {
      channel: "#general",
      days: "7",
    })) as {
      channel: string;
      messages: number;
      activeUsers: number;
      topPosters: Array<{ user: string; name: string; messages: number }>;
      firstMessageAt: string;
      lastMessageAt: string;
    };

    expect(result.channel).toBe("#general");
    expect(result.messages).toBe(3);
    expect(result.activeUsers).toBe(2);
    expect(result.topPosters).toEqual([
      { user: "U1", name: "name-U1", messages: 2 },
      { user: "U2", name: "name-U2", messages: 1 },
    ]);
    expect(result.firstMessageAt).toBe("2023-11-14T22:13:20.000Z");
    expect(result.lastMessageAt).toBe("2023-11-14T22:16:40.000Z");
  });

  it("returns recent messages with a text cap", async () => {
    const long = "x".repeat(900);
    const { call } = fakeSlack({
      "conversations.history": () => ({
        messages: [{ user: "U1", text: long, ts: "1700000000.000100" }],
      }),
    });
    const tools = createSlackTools({ token: "x", call });
    const result = (await tools.run("slack_channel_history", {
      channel: "C1",
      limit: 10,
    })) as { messages: Array<{ text: string }> };
    expect(result.messages[0]?.text).toHaveLength(500);
  });

  it("resolves members through the injected loader", async () => {
    const { call } = fakeSlack();
    const tools = createSlackTools({
      token: "x",
      call,
      members: async () => new Set(["U1", "U2"]),
    });
    const result = (await tools.run("slack_channel_members", {
      channel: "general",
    })) as {
      count: number;
      members: Array<{ id: string; name: string }>;
    };
    expect(result.count).toBe(2);
    expect(result.members).toEqual([
      { id: "U1", name: "name-U1" },
      { id: "U2", name: "name-U2" },
    ]);
  });

  it("returns a hint when the bot is not in the channel", async () => {
    const { call } = fakeSlack({
      "conversations.history": () => {
        throw new SlackApiError(
          "conversations.history",
          "not_in_channel",
          200,
          null,
        );
      },
    });
    const tools = createSlackTools({ token: "x", call });
    const result = await tools.run("slack_channel_stats", {
      channel: "#general",
    });
    expect(result).toEqual({
      error: "not_in_channel",
      hint: "the bot must be invited to this channel",
    });
  });

  it("reports an unknown channel instead of calling Slack", async () => {
    const { call, calls } = fakeSlack();
    const tools = createSlackTools({ token: "x", call });
    const result = await tools.run("slack_channel_stats", {
      channel: "#missing",
    });
    expect(result).toEqual({ error: "channel_not_found" });
    expect(
      calls.some((entry) => entry.method === "conversations.history"),
    ).toBe(false);
  });

  it("reads one user profile", async () => {
    const { call } = fakeSlack();
    const tools = createSlackTools({ token: "x", call });
    const result = await tools.run("slack_user_info", { user: "U9" });
    expect(result).toEqual({
      id: "U9",
      displayName: "name-U9",
      title: null,
      deleted: false,
    });
  });

  it("never exposes real names, falling back to the user id", async () => {
    const { call } = fakeSlack();
    const tools = createSlackTools({ token: "x", call });
    const result = await tools.run("slack_user_info", { user: "U3" });
    expect(result).toEqual({
      id: "U3",
      displayName: null,
      title: null,
      deleted: false,
    });
    expect(JSON.stringify(result)).not.toContain("legal-");
  });

  it("rejects unknown tools and invalid arguments", async () => {
    const tools = createSlackTools({ token: "x", call: fakeSlack().call });
    expect(await tools.run("slack_nope", {})).toEqual({
      error: "unknown_tool",
      tool: "slack_nope",
    });
    expect(await tools.run("slack_channel_stats", { days: 0 })).toEqual({
      error: "invalid_args",
      issues: expect.any(Array),
    });
  });

  it("exposes five mcp-shaped tools", () => {
    expect(slackTools.map((tool) => tool.name)).toEqual([
      "slack_list_channels",
      "slack_channel_stats",
      "slack_channel_history",
      "slack_channel_members",
      "slack_user_info",
    ]);
  });
});
