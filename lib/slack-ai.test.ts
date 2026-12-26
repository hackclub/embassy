import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import {
  answerSlackQuestion,
  isSlackAiEnabled,
  parseSlackAiEvent,
  parseSlackChallenge,
  slackAiSystemPrompt,
  type ChatTurn,
} from "@/lib/slack-ai";
import type { Completion } from "@/lib/slackBot/types";

const say = (content: string): Completion => ({ content, toolCalls: [] });
const call = (
  name: string,
  args: Record<string, unknown> = {},
): Completion => ({
  content: "",
  toolCalls: [
    {
      id: `call_${name}`,
      type: "function",
      function: { name, arguments: JSON.stringify(args) },
    },
  ],
});

const envKeys = [
  "FEATURE_SLACK_AI",
  "HACKCLUB_AI_API_KEY",
  "SLACK_BOT_TOKEN",
  "SLACK_SIGNING_SECRET",
  "SLACK_AI_ALLOWED_SLACK_IDS",
] as const;
const savedEnv = new Map<string, string | undefined>();

function envelope(event: Record<string, unknown>, eventId = "Ev1") {
  return { type: "event_callback", event_id: eventId, event };
}

function dm(overrides: Record<string, unknown> = {}) {
  return envelope({
    type: "message",
    channel_type: "im",
    user: "U1",
    text: "how many messages in #general this week?",
    ts: "1700000000.000100",
    channel: "D1",
    ...overrides,
  });
}

describe("parseSlackAiEvent", () => {
  it("reads a direct message", () => {
    expect(parseSlackAiEvent(dm())).toEqual({
      eventId: "Ev1",
      userId: "U1",
      channel: "D1",
      text: "how many messages in #general this week?",
      ts: "1700000000.000100",
      isDm: true,
    });
  });

  it("keeps line breaks and collapses other whitespace", () => {
    const event = parseSlackAiEvent(dm({ text: "a   b\n\n\n\nc \n d" }));
    expect(event?.text).toBe("a b\n\nc\nd");
  });

  it("does not treat a mention in a channel as a direct message", () => {
    const event = parseSlackAiEvent(
      envelope({
        type: "app_mention",
        channel_type: "im",
        user: "U1",
        text: "<@U0BOT> my stamps",
        ts: "1",
        channel: "C1",
      }),
    );
    expect(event?.isDm).toBeUndefined();
  });

  it("keeps the thread root for replies", () => {
    const event = parseSlackAiEvent(dm({ thread_ts: "1699999999.000001" }));
    expect(event?.threadTs).toBe("1699999999.000001");
  });

  it("drops a thread_ts equal to the message ts", () => {
    const event = parseSlackAiEvent(dm({ thread_ts: "1700000000.000100" }));
    expect(event?.threadTs).toBeUndefined();
  });

  it("accepts an app mention and strips the mention", () => {
    const event = parseSlackAiEvent(
      envelope({
        type: "app_mention",
        user: "U1",
        text: "<@U0BOT> stats for #general",
        ts: "1700000000.000200",
        channel: "C1",
      }),
    );
    expect(event?.text).toBe("stats for #general");
    expect(event?.channel).toBe("C1");
  });

  it("rejects bot messages, edits and other channel types", () => {
    expect(parseSlackAiEvent(dm({ bot_id: "B1" }))).toBeNull();
    expect(parseSlackAiEvent(dm({ subtype: "message_changed" }))).toBeNull();
    expect(parseSlackAiEvent(dm({ channel_type: "channel" }))).toBeNull();
  });

  it("rejects a mention with no question", () => {
    expect(
      parseSlackAiEvent(
        envelope({
          type: "app_mention",
          user: "U1",
          text: "<@U0BOT>",
          ts: "1",
          channel: "C1",
        }),
      ),
    ).toBeNull();
  });

  it("keeps a mention of another user and leaves out the bot", () => {
    const event = parseSlackAiEvent({
      ...envelope({
        type: "app_mention",
        user: "U1",
        text: "<@U0BOT> <@U2>",
        ts: "1",
        channel: "C1",
      }),
      authorizations: [{ user_id: "U0BOT" }],
    });
    expect(event?.text).toBe("");
    expect(event?.mentions).toEqual(["U2"]);
  });

  it("drops the leading bot tag when authorizations are missing", () => {
    const event = parseSlackAiEvent(
      envelope({
        type: "app_mention",
        user: "U1",
        text: "<@U0BOT> freezes for <@U2|mufeed>?",
        ts: "1",
        channel: "C1",
      }),
    );
    expect(event?.mentions).toEqual(["U2"]);
  });

  it("rejects anything that is not an event callback", () => {
    expect(
      parseSlackAiEvent({ type: "url_verification", challenge: "x" }),
    ).toBeNull();
    expect(parseSlackAiEvent(null)).toBeNull();
  });
});

describe("parseSlackChallenge", () => {
  it("returns the url verification challenge", () => {
    expect(
      parseSlackChallenge(
        JSON.stringify({ type: "url_verification", challenge: "abc" }),
      ),
    ).toBe("abc");
  });

  it("returns null for other bodies and bad json", () => {
    expect(
      parseSlackChallenge(JSON.stringify({ type: "event_callback" })),
    ).toBeNull();
    expect(parseSlackChallenge("{")).toBeNull();
  });
});

describe("answerSlackQuestion", () => {
  it("runs a tool and answers with the result", async () => {
    const replies = [
      call("slack_channel_stats", { channel: "#general", days: 7 }),
      say("42 messages from 6 people"),
    ];
    const seen: ChatTurn[][] = [];
    const toolCalls: Array<{ tool: string; args: Record<string, unknown> }> =
      [];

    const answer = await answerSlackQuestion({
      question: "how busy is #general?",
      history: [{ role: "user", content: "earlier question" }],
      deps: {
        complete: async (messages) => {
          seen.push([...messages]);
          return replies.shift()!;
        },
        runTool: async (tool, args) => {
          toolCalls.push({ tool, args });
          return { messages: 42, activeUsers: 6 };
        },
      },
    });

    expect(answer).toBe("42 messages from 6 people");
    expect(toolCalls).toEqual([
      { tool: "slack_channel_stats", args: { channel: "#general", days: 7 } },
    ]);
    expect(seen[1]?.at(-1)).toEqual({
      role: "tool",
      tool_call_id: "call_slack_channel_stats",
      content: '{"messages":42,"activeUsers":6}',
    });
  });

  it("tells the model about a tool failure and lets it recover", async () => {
    const replies = [
      call("slack_channel_stats", { channel: "#secret" }),
      say("I cannot read #secret."),
    ];
    const seen: ChatTurn[][] = [];

    const answer = await answerSlackQuestion({
      question: "stats for #secret",
      history: [],
      deps: {
        complete: async (messages) => {
          seen.push([...messages]);
          return replies.shift()!;
        },
        runTool: async () => {
          throw new Error("not_in_channel");
        },
      },
    });

    expect(answer).toBe("I cannot read #secret.");
    expect(seen[1]?.at(-1)?.content).toContain("not_in_channel");
  });

  it("stops running tools after four and tells the model to answer", async () => {
    let toolCalls = 0;
    const choices: string[] = [];
    const answer = await answerSlackQuestion({
      question: "loop forever",
      history: [],
      deps: {
        complete: async (_messages, options) => {
          choices.push(options.toolChoice);
          return call("slack_list_channels");
        },
        runTool: async () => {
          toolCalls += 1;
          return { channels: [] };
        },
      },
    });

    expect(toolCalls).toBe(4);
    expect(choices.at(-1)).toBe("none");
    expect(answer).toContain("couldn't finish");
  });

  it("keeps the last twenty turns of history", async () => {
    let seen: ChatTurn[] = [];
    await answerSlackQuestion({
      question: "and now?",
      history: Array.from({ length: 30 }, (_, index) => ({
        role: "user" as const,
        content: `turn ${index}`,
      })),
      deps: {
        complete: async (messages) => {
          seen = messages;
          return say("ok");
        },
        runTool: async () => ({}),
      },
    });
    const turns = seen.filter((turn) => turn.content.startsWith("turn "));
    expect(turns).toHaveLength(20);
    expect(turns[0]?.content).toBe("turn 10");
  });
});

describe("slack AI configuration", () => {
  beforeEach(() => {
    for (const key of envKeys) savedEnv.set(key, process.env[key]);
    process.env.FEATURE_SLACK_AI = "true";
    process.env.HACKCLUB_AI_API_KEY = "key";
    process.env.SLACK_BOT_TOKEN = "token";
    process.env.SLACK_SIGNING_SECRET = "secret";
    process.env.SLACK_AI_ALLOWED_SLACK_IDS = "U1, u2";
  });

  afterEach(() => {
    for (const key of envKeys) {
      const value = savedEnv.get(key);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    savedEnv.clear();
  });

  it("does not require a chat allowlist", () => {
    expect(isSlackAiEnabled()).toBe(true);

    process.env.SLACK_AI_ALLOWED_SLACK_IDS = "";
    expect(isSlackAiEnabled()).toBe(true);

    delete process.env.SLACK_AI_ALLOWED_SLACK_IDS;
    expect(isSlackAiEnabled()).toBe(true);
  });

  it("still requires the feature flag and integration credentials", () => {
    process.env.FEATURE_SLACK_AI = "false";
    expect(isSlackAiEnabled()).toBe(false);
    process.env.FEATURE_SLACK_AI = "true";

    for (const key of ["HACKCLUB_AI_API_KEY", "SLACK_BOT_TOKEN", "SLACK_SIGNING_SECRET"]) {
      const value = process.env[key];
      process.env[key] = "";
      expect(isSlackAiEnabled()).toBe(false);
      process.env[key] = value;
    }
  });

  it("names the public assistant role and today's date in the prompt", () => {
    const prompt = slackAiSystemPrompt();
    expect(prompt).toContain("available to everyone in the workspace");
    expect(prompt).toContain(new Date().toISOString().slice(0, 10));
    expect(prompt).toContain("Never guess");
  });
});

describe("requester identity", () => {
  it("tells the model who is asking by slack name and id only", async () => {
    const seen: ChatTurn[][] = [];
    await answerSlackQuestion({
      question: "hi",
      history: [],
      requester: { slackId: "U42", displayName: "Pixel" },
      deps: {
        complete: async (messages) => {
          seen.push(messages);
          return say("hello");
        },
        runTool: async () => ({}),
      },
    });

    const requester = seen[0]?.find((turn) => turn.content.startsWith("Requester:"));
    expect(requester?.content).toContain("Pixel");
    expect(requester?.content).toContain("<@U42>");
    expect(requester?.content).not.toContain("@example");
  });

  it("falls back to the mention when there is no display name", async () => {
    const seen: ChatTurn[][] = [];
    await answerSlackQuestion({
      question: "hi",
      history: [],
      requester: { slackId: "U42", displayName: null },
      deps: {
        complete: async (messages) => {
          seen.push(messages);
          return say("hello");
        },
        runTool: async () => ({}),
      },
    });
    expect(seen[0]?.some((turn) => turn.content === "Requester: (<@U42>). This is who sent the current message.")).toBe(true);
  });

  it("prompt points grants at the phrasing and never claims read-only", () => {
    const prompt = slackAiSystemPrompt();
    expect(prompt).toContain("give @user 3 stamps");
    expect(prompt).not.toMatch(/read-only/i);
  });
});
