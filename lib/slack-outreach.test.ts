import { afterAll, beforeEach, describe, expect, it, mock } from "bun:test";

const realSlackApi = await import("@/lib/slack-api");
// bun keeps a mocked module registered after mock.restore(); ?real loads a clean copy
const slackApiWithQuery: string = "@/lib/slack-api?real";
const cleanSlackApi = (await import(slackApiWithQuery)) as typeof import("@/lib/slack-api");

type PostedMessage = {
  token: string;
  channelId: string;
  message: { text: string; blocks: Array<Record<string, unknown>> };
  clientMsgId: string;
};

let opened: Array<{ token: string; slackId: string }>;
let posted: PostedMessage[];
let openError: Error | null;
let postError: Error | null;
let listMembersError: Error | null;

mock.module("@/lib/slack-api", () => ({
  ...realSlackApi,
  listChannelMembers: async () => {
    if (listMembersError) throw listMembersError;
    return new Set<string>();
  },
  openDm: async (token: string, slackId: string) => {
    opened.push({ token, slackId });
    if (openError) throw openError;
    return "D123";
  },
  postDm: async (
    token: string,
    channelId: string,
    message: PostedMessage["message"],
    clientMsgId: string,
  ) => {
    posted.push({ token, channelId, message, clientMsgId });
    if (postError) throw postError;
    return "1700000000.000100";
  },
}));

const {
  buildAllowedDm,
  buildConsentDm,
  buildDeniedDm,
  buildJoinedDm,
  buildJoinFailedDm,
  isSlackOutreachEnabled,
  loadChannelMemberIds,
  nextSpacingMs,
  outreachAllowlist,
  outreachAllowed,
  outreachDenyAction,
  outreachJoinAction,
  sendOutreachDm,
} = await import("@/lib/slack-outreach");

const originalFeature = process.env.FEATURE_SLACK_OUTREACH;
const originalToken = process.env.SLACK_BOT_TOKEN;

function restoreEnv(name: string, value: string | undefined) {
  if (value === undefined) {
    delete process.env[name];
  } else {
    process.env[name] = value;
  }
}

function firstPost(): PostedMessage {
  const call = posted[0];
  if (!call) throw new Error("expected a posted message");
  return call;
}

function slackError(
  method: string,
  code: string,
  retryAfterSeconds: number | null = null,
): Error {
  return new realSlackApi.SlackApiError(method, code, 200, retryAfterSeconds);
}

beforeEach(() => {
  opened = [];
  posted = [];
  openError = null;
  postError = null;
  listMembersError = null;
  process.env.FEATURE_SLACK_OUTREACH = "true";
  process.env.SLACK_BOT_TOKEN = "test-token";
});

afterAll(() => {
  mock.restore();
  mock.module("@/lib/slack-api", () => ({ ...cleanSlackApi }));
  restoreEnv("FEATURE_SLACK_OUTREACH", originalFeature);
  restoreEnv("SLACK_BOT_TOKEN", originalToken);
});

describe("consent DM", () => {
  it("has exactly the two buttons in the agreed order", () => {
    const message = buildConsentDm("outreach_1");
    const actions = message.blocks.find((block) => block.type === "actions");
    const elements = actions?.elements as Array<Record<string, unknown>>;
    expect(elements.map((element) => element.action_id)).toEqual([
      outreachJoinAction,
      outreachDenyAction,
    ]);
    expect(
      elements.map((element) => (element.text as { text: string }).text),
    ).toEqual(["Join the channel", "Stop update DMs"]);
    expect(elements.every((element) => element.value === "outreach_1")).toBe(
      true,
    );
  });

  it("drops the join button for people already in the channel", () => {
    const message = buildConsentDm("outreach_1", { alreadyInChannel: true });
    const actions = message.blocks.find((block) => block.type === "actions");
    const elements = actions?.elements as Array<{
      action_id: string;
      value: string;
    }>;
    expect(elements.map((element) => element.action_id)).toEqual([
      outreachDenyAction,
    ]);
    expect(elements[0]?.value).toBe("outreach_1");
  });

  it("keeps both buttons when the person is not in the channel", () => {
    expect(buildConsentDm("outreach_1", { alreadyInChannel: false })).toEqual(
      buildConsentDm("outreach_1"),
    );
  });

  it("includes no user data and no names", () => {
    expect(buildConsentDm("x").text).not.toMatch(/@|<|>/);
  });

  it("keeps an opt-out button with the outreach id after joining", () => {
    const actions = buildJoinedDm("or_1").blocks.find(
      (block) => block.type === "actions",
    );
    const element = (
      actions?.elements as
        Array<{ action_id: string; value: string }> | undefined
    )?.[0];
    expect(element?.action_id).toBe(outreachDenyAction);
    expect(element?.value).toBe("or_1");
  });

  it("offers the channel link when an invite fails", () => {
    const message = buildJoinFailedDm(
      "https://slack.com/app_redirect?channel=C123",
      "or_1",
    );
    expect(message.blocks[0]?.text).toMatchObject({
      text: expect.stringContaining(
        "https://slack.com/app_redirect?channel=C123",
      ),
    });
  });

  it("explains a missing channel without rendering a link", () => {
    const message = buildJoinFailedDm("", "or_1");
    expect(message.text).toContain("isn't set up yet");
    expect(message.text).not.toContain("<");
    expect(message.text).not.toContain("|");
  });

  it("explains that opting out leaves review DMs alone", () => {
    expect(buildDeniedDm("or_1").text).toContain("review results");
    expect(buildAllowedDm("or_1").text).toContain("back on");
  });
});

describe("loadChannelMemberIds", () => {
  it("returns an empty set without a token or channel", async () => {
    expect((await loadChannelMemberIds("", "C1")).size).toBe(0);
    expect((await loadChannelMemberIds("token", undefined)).size).toBe(0);
    expect((await loadChannelMemberIds("   ", "C1")).size).toBe(0);
  });

  it("fails open when the member lookup errors", async () => {
    listMembersError = slackError("conversations.members", "missing_scope");
    expect((await loadChannelMemberIds("token", "C1")).size).toBe(0);
  });
});

describe("allowlist", () => {
  it("parses and trims a comma separated list", () => {
    expect(outreachAllowlist(" U1, ,U2 ")).toEqual(["U1", "U2"]);
  });

  it("blocks everyone in development when the list is empty", () => {
    expect(outreachAllowed("U1", "development", [])).toBe(false);
  });

  it("allows only listed people in development", () => {
    expect(outreachAllowed("U1", "development", ["U1"])).toBe(true);
    expect(outreachAllowed("U2", "development", ["U1"])).toBe(false);
  });

  it("allows everyone in production when the list is empty", () => {
    expect(outreachAllowed("U1", "production", [])).toBe(true);
    expect(outreachAllowed("U2", "production", ["U1"])).toBe(false);
  });
});

describe("feature gate", () => {
  it("needs both the flag and a bot token", () => {
    expect(isSlackOutreachEnabled()).toBe(true);
    process.env.FEATURE_SLACK_OUTREACH = "false";
    expect(isSlackOutreachEnabled()).toBe(false);
    process.env.FEATURE_SLACK_OUTREACH = "true";
    process.env.SLACK_BOT_TOKEN = "   ";
    expect(isSlackOutreachEnabled()).toBe(false);
  });
});

describe("sendOutreachDm", () => {
  it("forwards alreadyInChannel to the consent message", async () => {
    await sendOutreachDm({
      slackId: "U1",
      outreachId: "or_1",
      clientMsgId: "cmid_1",
      alreadyInChannel: true,
    });

    const actions = firstPost().message.blocks.find(
      (block) => block.type === "actions",
    );
    const elements = actions?.elements as Array<{ action_id: string }>;
    expect(elements.map((element) => element.action_id)).toEqual([
      outreachDenyAction,
    ]);
  });

  it("opens the DM then posts the consent message", async () => {
    const outcome = await sendOutreachDm({
      slackId: "U1",
      outreachId: "or_1",
      clientMsgId: "cmid_1",
    });

    expect(outcome).toEqual({
      ok: true,
      channelId: "D123",
      messageTs: "1700000000.000100",
    });
    expect(opened).toEqual([{ token: "test-token", slackId: "U1" }]);
    expect(posted).toHaveLength(1);

    const call = firstPost();
    expect(call.token).toBe("test-token");
    expect(call.channelId).toBe("D123");
    expect(call.clientMsgId).toBe("cmid_1");
    const actions = call.message.blocks.find(
      (block) => block.type === "actions",
    );
    const elements = actions?.elements as Array<{ value: string }>;
    expect(elements.map((element) => element.value)).toEqual(["or_1", "or_1"]);
  });

  it("does nothing when the feature is off", async () => {
    process.env.FEATURE_SLACK_OUTREACH = "false";

    const outcome = await sendOutreachDm({
      slackId: "U1",
      outreachId: "or_1",
      clientMsgId: "cmid_1",
    });

    expect(outcome).toEqual({
      ok: false,
      failureClass: "config",
      code: "slack_disabled",
    });
    expect(opened).toEqual([]);
    expect(posted).toEqual([]);
  });

  it("does nothing when the token is missing", async () => {
    delete process.env.SLACK_BOT_TOKEN;

    const outcome = await sendOutreachDm({
      slackId: "U1",
      outreachId: "or_1",
      clientMsgId: "cmid_1",
    });

    expect(outcome).toEqual({
      ok: false,
      failureClass: "config",
      code: "slack_disabled",
    });
    expect(opened).toEqual([]);
    expect(posted).toEqual([]);
  });

  it("returns unknown when Slack omits the DM channel", async () => {
    openError = slackError("conversations.open", "no_channel");

    const outcome = await sendOutreachDm({
      slackId: "U1",
      outreachId: "or_1",
      clientMsgId: "cmid_1",
    });

    expect(outcome).toEqual({
      ok: false,
      failureClass: "unknown",
      code: "no_channel",
    });
    expect(posted).toEqual([]);
  });

  it("returns permanent when the DM message is gone", async () => {
    postError = slackError("chat.postMessage", "message_not_found");

    const outcome = await sendOutreachDm({
      slackId: "U1",
      outreachId: "or_1",
      clientMsgId: "cmid_1",
    });

    expect(outcome).toEqual({
      ok: false,
      failureClass: "permanent",
      code: "message_not_found",
    });
  });

  it("keeps Slack's code for repeat joins and missing timestamps", async () => {
    const cases = [
      {
        error: slackError("chat.postMessage", "already_in_channel"),
        failureClass: "permanent",
        code: "already_in_channel",
      },
      {
        error: slackError("chat.postMessage", "no_ts"),
        failureClass: "unknown",
        code: "no_ts",
      },
    ] as const;

    for (const testCase of cases) {
      postError = testCase.error;
      expect(
        await sendOutreachDm({
          slackId: "U1",
          outreachId: "or_1",
          clientMsgId: "cmid_1",
        }),
      ).toEqual({
        ok: false,
        failureClass: testCase.failureClass,
        code: testCase.code,
      });
    }
  });

  it("keeps Retry-After on a transient failure", async () => {
    postError = slackError("chat.postMessage", "ratelimited", 7);

    expect(
      await sendOutreachDm({
        slackId: "U1",
        outreachId: "or_1",
        clientMsgId: "cmid_1",
      }),
    ).toEqual({
      ok: false,
      failureClass: "transient",
      code: "ratelimited",
      retryAfterSeconds: 7,
    });
  });

  it("returns transient when Slack times out or the network fails", async () => {
    openError = slackError("conversations.open", "request_timeout");

    expect(
      await sendOutreachDm({
        slackId: "U1",
        outreachId: "or_1",
        clientMsgId: "cmid_1",
      }),
    ).toEqual({
      ok: false,
      failureClass: "transient",
      code: "request_timeout",
    });

    openError = null;
    postError = new Error("socket hang up");

    expect(
      await sendOutreachDm({
        slackId: "U1",
        outreachId: "or_1",
        clientMsgId: "cmid_2",
      }),
    ).toEqual({ ok: false, failureClass: "transient", code: "network_error" });
  });
});

describe("nextSpacingMs", () => {
  it("keeps the normal spacing for success and permanent failures", () => {
    expect(
      nextSpacingMs({ ok: true, channelId: "D1", messageTs: "1.0" }, 1100),
    ).toBe(1100);
    expect(
      nextSpacingMs(
        { ok: false, failureClass: "permanent", code: "user_not_found" },
        1100,
      ),
    ).toBe(1100);
  });

  it("waits for Retry-After when it is longer than the normal spacing", () => {
    expect(
      nextSpacingMs(
        {
          ok: false,
          failureClass: "transient",
          code: "ratelimited",
          retryAfterSeconds: 5,
        },
        1100,
      ),
    ).toBe(5000);
  });

  it("never waits less than the normal spacing", () => {
    expect(
      nextSpacingMs(
        {
          ok: false,
          failureClass: "transient",
          code: "ratelimited",
          retryAfterSeconds: 1,
        },
        1100,
      ),
    ).toBe(1100);
  });

  it("caps the wait at thirty seconds", () => {
    expect(
      nextSpacingMs(
        {
          ok: false,
          failureClass: "transient",
          code: "ratelimited",
          retryAfterSeconds: 120,
        },
        1100,
      ),
    ).toBe(30000);
  });
});
