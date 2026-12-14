import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  mock,
} from "bun:test";

type InviteRow = {
  id: string;
  userId: string;
  channelId?: string;
  status: string;
  attempts: number;
  errorCode: string | null;
};

let users: Record<
  string,
  { slackId: string | null; slackChannelJoinedAt?: Date | null }
>;
let allUsers: Array<{ id: string; slackId: string | null }>;
let claimedRows: InviteRow[];
let memberIds: Set<string>;
let nextCode: string | null;
let nextStatus: number;
let queuedCount: number;
let userUpdateFails: boolean;
let ignoredIds: string[];
let leaves: Array<{ slackId: string; channelId: string }>;
let sentInvites: Array<{ channelId: string; slackId: string }>;

const createMany = mock(
  async (args: { data: Array<Record<string, unknown>> }) => ({
    count: args.data.length,
  }),
);
const updateInvite = mock(
  async (args: { where: { id: string }; data: Record<string, unknown> }) =>
    args,
);
const updateManyInvite = mock(async () => ({ count: 0 }));
const countInvite = mock(async () => queuedCount);
const groupBy = mock(async () => []);
const updateUser = mock(async () => {
  if (userUpdateFails) throw new Error("db down");
  return {};
});
const findUniqueUser = mock(async (args: { where: { id: string } }) => {
  const user = users[args.where.id];
  return user
    ? {
        slackId: user.slackId,
        slackChannelJoinedAt: user.slackChannelJoinedAt ?? null,
      }
    : null;
});
const findManyUsers = mock(async () => allUsers);
const countUsers = mock(async () => allUsers.length);

const findUniqueIgnore = mock(async (args: { where: { slackId: string } }) =>
  ignoredIds.includes(args.where.slackId)
    ? { slackId: args.where.slackId, createdAt: new Date() }
    : null,
);
const findManyIgnore = mock(async () =>
  ignoredIds.map((slackId) => ({ slackId })),
);
const createManyIgnore = mock(
  async (args: { data: Array<{ slackId: string }> }) => {
    for (const row of args.data) {
      if (!ignoredIds.includes(row.slackId)) ignoredIds.push(row.slackId);
    }
    return { count: args.data.length };
  },
);
const deleteManyIgnore = mock(async (args: { where: { slackId: string } }) => {
  ignoredIds = ignoredIds.filter((slackId) => slackId !== args.where.slackId);
  return { count: 1 };
});
const countIgnore = mock(async () => ignoredIds.length);

const findManyLeave = mock(
  async (args: { where: { channelId?: string; slackId?: string } }) =>
    leaves.filter(
      (leave) =>
        (args.where.channelId === undefined ||
          leave.channelId === args.where.channelId) &&
        (args.where.slackId === undefined ||
          leave.slackId === args.where.slackId),
    ),
);
const createManyLeave = mock(
  async (args: { data: Array<{ slackId: string; channelId: string }> }) => {
    leaves.push(...args.data);
    return { count: args.data.length };
  },
);
const findManyInvite = mock(async (args: { where: { channelId: string } }) =>
  sentInvites
    .filter((invite) => invite.channelId === args.where.channelId)
    .map((invite) => ({ user: { slackId: invite.slackId } })),
);

const queryRaw = mock(async () =>
  claimedRows.map((row) => ({ channelId: "C123", ...row })),
);
const executeRaw = mock(async () => 1);

mock.module("@/lib/prisma", () => ({
  prisma: {
    user: {
      findUnique: findUniqueUser,
      findMany: findManyUsers,
      count: countUsers,
      update: updateUser,
    },
    slackChannelInvite: {
      createMany,
      update: updateInvite,
      updateMany: updateManyInvite,
      count: countInvite,
      groupBy,
      findMany: findManyInvite,
    },
    slackChannelLeave: {
      findMany: findManyLeave,
      createMany: createManyLeave,
    },
    slackChannelInviteIgnore: {
      findUnique: findUniqueIgnore,
      findMany: findManyIgnore,
      createMany: createManyIgnore,
      deleteMany: deleteManyIgnore,
      count: countIgnore,
    },
    $queryRaw: queryRaw,
    $executeRaw: executeRaw,
  },
}));

type FetchCall = { url: string; init: RequestInit };

let fetchCalls: FetchCall[];
let originalFetch: typeof fetch;

function jsonResponse(payload: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(payload), {
    ...init,
    headers: { "content-type": "application/json" },
  });
}

function inviteBodies(): Array<Record<string, unknown>> {
  return fetchCalls
    .filter((call) => call.url.endsWith("/conversations.invite"))
    .map((call) => JSON.parse(String(call.init.body)) as Record<string, unknown>);
}

function memberLookups(): FetchCall[] {
  return fetchCalls.filter((call) => call.url.includes("/conversations.members"));
}

function stubFetch() {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const call = { url: String(input), init: init ?? {} };
    fetchCalls.push(call);
    if (call.url.includes("/conversations.members")) {
      return jsonResponse({ ok: true, members: [...memberIds] });
    }
    if (nextCode) {
      return jsonResponse({ ok: false, error: nextCode }, { status: nextStatus });
    }
    return jsonResponse({ ok: true });
  }) as typeof fetch;
}

// earlier test files leave a slack-api mock registered; ?real forces a clean copy
const slackApiWithQuery: string = "@/lib/slack-api?real";
const realSlackApi = (await import(slackApiWithQuery)) as typeof import("@/lib/slack-api");
mock.module("@/lib/slack-api", () => ({ ...realSlackApi }));

const {
  drainChannelInviteBatch,
  enqueueChannelInvite,
  normalizeSlackUserId,
  queueChannelInvites,
  sendChannelInviteNow,
} = await import("@/lib/services/slack-channel-invite.service");

beforeEach(() => {
  process.env.FEATURE_SLACK_OUTREACH = "true";
  process.env.SLACK_BOT_TOKEN = "token";
  process.env.SLACK_CHANNEL_INVITE_CHANNEL_ID = "C123";
  mock.clearAllMocks();
  users = {
    u1: { slackId: "U1" },
    u2: { slackId: null },
  };
  allUsers = [
    { id: "u1", slackId: "U1" },
    { id: "u2", slackId: "U2" },
    { id: "u3", slackId: "U3" },
  ];
  claimedRows = [];
  memberIds = new Set();
  nextCode = null;
  nextStatus = 200;
  queuedCount = 0;
  userUpdateFails = false;
  ignoredIds = [];
  leaves = [];
  sentInvites = [];
  fetchCalls = [];
  originalFetch = globalThis.fetch;
  stubFetch();
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  delete process.env.FEATURE_SLACK_OUTREACH;
  delete process.env.SLACK_BOT_TOKEN;
  delete process.env.SLACK_CHANNEL_INVITE_CHANNEL_ID;
});

afterAll(() => mock.restore());

describe("enqueueChannelInvite", () => {
  it("does nothing when the feature is off", async () => {
    process.env.SLACK_CHANNEL_INVITE_CHANNEL_ID = "";
    await enqueueChannelInvite("u1");
    expect(createMany).not.toHaveBeenCalled();
  });

  it("skips a user without a Slack id", async () => {
    await enqueueChannelInvite("u2");
    expect(createMany).not.toHaveBeenCalled();
  });

  it("queues one invite for a linked user", async () => {
    await enqueueChannelInvite("u1");
    expect(createMany).toHaveBeenCalledWith({
      data: [{ userId: "u1", channelId: "C123" }],
      skipDuplicates: true,
    });
  });

  it("queues one invite per configured channel, skipping channels the user left", async () => {
    process.env.SLACK_CHANNEL_INVITE_CHANNEL_ID = "C123, C456 ,C789,C456";
    leaves = [
      { slackId: "U1", channelId: "C456" },
      { slackId: "U9", channelId: "C789" },
    ];
    await enqueueChannelInvite("u1");
    expect(createMany).toHaveBeenCalledWith({
      data: [
        { userId: "u1", channelId: "C123" },
        { userId: "u1", channelId: "C789" },
      ],
      skipDuplicates: true,
    });
  });

  it("does not queue an ignored user", async () => {
    ignoredIds = ["U1"];
    await enqueueChannelInvite("u1");
    expect(createMany).not.toHaveBeenCalled();
  });
});

describe("queueChannelInvites", () => {
  it("marks members as sent and queues everyone else", async () => {
    memberIds = new Set(["U1"]);
    const result = await queueChannelInvites();

    expect(
      memberLookups().map((call) => new URL(call.url).searchParams.get("channel")),
    ).toEqual(["C123"]);
    expect(createMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: [expect.objectContaining({ userId: "u1", status: "SENT" })],
      }),
    );
    expect(createMany).toHaveBeenCalledWith({
      data: [
        { userId: "u2", channelId: "C123" },
        { userId: "u3", channelId: "C123" },
      ],
      skipDuplicates: true,
    });
    expect(updateManyInvite).toHaveBeenCalledWith({
      where: expect.objectContaining({
        channelId: { in: ["C123"] },
        status: { in: ["FAILED", "SKIPPED"] },
      }),
      data: expect.objectContaining({ status: "QUEUED", attempts: 0 }),
    });
    expect(result).toEqual({ queued: 2, alreadyMembers: 1, considered: 3 });
  });

  it("records someone it added who is gone as left and does not queue them again", async () => {
    process.env.SLACK_CHANNEL_INVITE_CHANNEL_ID = "C123,C456";
    memberIds = new Set(["U1"]);
    sentInvites = [{ channelId: "C123", slackId: "U2" }];
    leaves = [{ slackId: "U3", channelId: "C456" }];

    await queueChannelInvites();

    expect(createManyLeave).toHaveBeenCalledWith({
      data: [{ slackId: "U2", channelId: "C123" }],
      skipDuplicates: true,
    });
    expect(createMany).toHaveBeenCalledWith({
      data: [{ userId: "u3", channelId: "C123" }],
      skipDuplicates: true,
    });
    expect(createMany).toHaveBeenCalledWith({
      data: [{ userId: "u2", channelId: "C456" }],
      skipDuplicates: true,
    });
  });

  it("does not infer leaves when the member list cannot be fetched", async () => {
    sentInvites = [{ channelId: "C123", slackId: "U2" }];
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      fetchCalls.push({ url: String(input), init: {} });
      return jsonResponse({ ok: false, error: "ratelimited" }, { status: 429 });
    }) as typeof fetch;

    await queueChannelInvites();

    expect(createManyLeave).not.toHaveBeenCalled();
  });
});

describe("normalizeSlackUserId", () => {
  it("uppercases a Slack user id", () => {
    expect(normalizeSlackUserId(" u0123abcd ")).toBe("U0123ABCD");
  });

  it("rejects values that are not user ids", () => {
    expect(normalizeSlackUserId("hello")).toBeNull();
    expect(normalizeSlackUserId("C0123ABCD")).toBeNull();
  });
});

describe("drainChannelInviteBatch", () => {
  it("invites a queued user and records the join", async () => {
    claimedRows = [
      {
        id: "i1",
        userId: "u1",
        status: "SENDING",
        attempts: 1,
        errorCode: null,
      },
    ];
    const result = await drainChannelInviteBatch();

    expect(inviteBodies()).toContainEqual({ channel: "C123", users: "U1" });
    expect(updateInvite).toHaveBeenCalledWith({
      where: { id: "i1" },
      data: expect.objectContaining({ status: "SENT" }),
    });
    expect(updateUser).toHaveBeenCalledWith({
      where: { id: "u1" },
      data: { slackChannelJoinedAt: expect.any(Date) },
    });
    expect(result.sent).toBe(1);
  });

  it("treats already_in_channel as joined", async () => {
    claimedRows = [
      {
        id: "i1",
        userId: "u1",
        status: "SENDING",
        attempts: 1,
        errorCode: null,
      },
    ];
    nextCode = "already_in_channel";

    const result = await drainChannelInviteBatch();
    expect(result.sent).toBe(1);
    expect(updateInvite).toHaveBeenCalledWith({
      where: { id: "i1" },
      data: expect.objectContaining({ status: "SENT" }),
    });
  });

  it("skips a permanent failure", async () => {
    claimedRows = [
      {
        id: "i1",
        userId: "u1",
        status: "SENDING",
        attempts: 1,
        errorCode: null,
      },
    ];
    nextCode = "user_not_found";

    const result = await drainChannelInviteBatch();
    expect(result.skipped).toBe(1);
    expect(updateInvite).toHaveBeenCalledWith({
      where: { id: "i1" },
      data: { status: "SKIPPED", errorCode: "user_not_found" },
    });
  });

  it("keeps the invite recorded when the user stamp fails", async () => {
    claimedRows = [
      {
        id: "i1",
        userId: "u1",
        status: "SENDING",
        attempts: 1,
        errorCode: null,
      },
    ];
    userUpdateFails = true;

    const result = await drainChannelInviteBatch();

    expect(result.sent).toBe(1);
    expect(updateInvite).toHaveBeenCalledTimes(1);
    expect(updateInvite).toHaveBeenCalledWith({
      where: { id: "i1" },
      data: expect.objectContaining({ status: "SENT" }),
    });
  });

  it("does not re-invite a user who joined before", async () => {
    users.u1 = {
      slackId: "U1",
      slackChannelJoinedAt: new Date("2026-10-01"),
    };
    claimedRows = [
      {
        id: "i1",
        userId: "u1",
        status: "SENDING",
        attempts: 1,
        errorCode: null,
      },
    ];

    const result = await drainChannelInviteBatch();

    expect(inviteBodies()).toHaveLength(0);
    expect(updateInvite).toHaveBeenCalledWith({
      where: { id: "i1" },
      data: expect.objectContaining({ status: "SENT", errorCode: null }),
    });
    expect(result.skipped).toBe(1);
  });

  it("skips an ignored user without calling Slack", async () => {
    ignoredIds = ["U1"];
    claimedRows = [
      {
        id: "i1",
        userId: "u1",
        status: "SENDING",
        attempts: 1,
        errorCode: null,
      },
    ];

    const result = await drainChannelInviteBatch();

    expect(inviteBodies()).toHaveLength(0);
    expect(updateInvite).toHaveBeenCalledWith({
      where: { id: "i1" },
      data: { status: "SKIPPED", errorCode: "ignored" },
    });
    expect(result.skipped).toBe(1);
  });

  it("does not re-add someone who left that channel", async () => {
    leaves = [{ slackId: "U1", channelId: "C123" }];
    claimedRows = [
      { id: "i1", userId: "u1", status: "SENDING", attempts: 1, errorCode: null },
    ];

    const result = await drainChannelInviteBatch();

    expect(inviteBodies()).toHaveLength(0);
    expect(updateInvite).toHaveBeenCalledWith({
      where: { id: "i1" },
      data: { status: "SKIPPED", errorCode: "left_channel" },
    });
    expect(result.skipped).toBe(1);
  });

  it("invites to the second channel without stamping the first channel's join", async () => {
    process.env.SLACK_CHANNEL_INVITE_CHANNEL_ID = "C123,C456";
    leaves = [{ slackId: "U1", channelId: "C123" }];
    users.u1 = { slackId: "U1", slackChannelJoinedAt: new Date("2026-10-01") };
    claimedRows = [
      {
        id: "i2",
        userId: "u1",
        channelId: "C456",
        status: "SENDING",
        attempts: 1,
        errorCode: null,
      },
    ];

    const result = await sendChannelInviteNow("u1");

    expect(inviteBodies()).toEqual([{ channel: "C456", users: "U1" }]);
    expect(updateUser).not.toHaveBeenCalled();
    expect(result.sent).toBe(1);
  });

  it("skips a user who is not in the workspace", async () => {
    claimedRows = [
      {
        id: "i1",
        userId: "u1",
        status: "SENDING",
        attempts: 1,
        errorCode: null,
      },
    ];
    nextCode = "org_user_not_in_team";

    const result = await drainChannelInviteBatch();
    expect(result.skipped).toBe(1);
    expect(updateInvite).toHaveBeenCalledWith({
      where: { id: "i1" },
      data: { status: "SKIPPED", errorCode: "org_user_not_in_team" },
    });
  });

  it("requeues the batch when the app cannot see the channel", async () => {
    claimedRows = [
      {
        id: "i1",
        userId: "u1",
        status: "SENDING",
        attempts: 1,
        errorCode: null,
      },
      {
        id: "i2",
        userId: "u3",
        status: "SENDING",
        attempts: 1,
        errorCode: null,
      },
    ];
    nextCode = "channel_not_found";

    const result = await drainChannelInviteBatch();
    expect(result.error).toContain("cannot see C123");
    expect(updateInvite).toHaveBeenCalledWith({
      where: { id: "i1" },
      data: expect.objectContaining({ status: "QUEUED" }),
    });
    expect(updateManyInvite).toHaveBeenCalledWith({
      where: { id: { in: ["i2"] }, status: "SENDING" },
      data: expect.objectContaining({ status: "QUEUED" }),
    });
    expect(result.sent).toBe(0);
  });

  it("skips a user that lost their Slack id", async () => {
    claimedRows = [
      {
        id: "i1",
        userId: "u2",
        status: "SENDING",
        attempts: 1,
        errorCode: null,
      },
    ];
    const result = await drainChannelInviteBatch();

    expect(inviteBodies()).toHaveLength(0);
    expect(updateInvite).toHaveBeenCalledWith({
      where: { id: "i1" },
      data: { status: "SKIPPED", errorCode: "missing_slack_id" },
    });
    expect(result.skipped).toBe(1);
  });

  it("requeues an unknown code and keeps draining", async () => {
    claimedRows = [
      { id: "i1", userId: "u1", status: "SENDING", attempts: 1, errorCode: null },
      { id: "i2", userId: "u1", status: "SENDING", attempts: 3, errorCode: null },
    ];
    nextCode = "something_new";

    const result = await drainChannelInviteBatch();
    expect(result.error).toBeUndefined();
    expect(result.failed).toBe(1);
    expect(updateInvite).toHaveBeenCalledWith({
      where: { id: "i1" },
      data: { status: "QUEUED", errorCode: "something_new" },
    });
    expect(updateInvite).toHaveBeenCalledWith({
      where: { id: "i2" },
      data: { status: "FAILED", errorCode: "something_new" },
    });
  });

  it("fails after the third transient error", async () => {
    claimedRows = [
      {
        id: "i1",
        userId: "u1",
        status: "SENDING",
        attempts: 3,
        errorCode: null,
      },
    ];
    nextCode = "ratelimited";

    const result = await drainChannelInviteBatch();
    expect(result.failed).toBe(1);
    expect(updateInvite).toHaveBeenCalledWith({
      where: { id: "i1" },
      data: { status: "FAILED", errorCode: "ratelimited" },
    });
  });
});

describe("sendChannelInviteNow", () => {
  it("claims only the new user's row and invites them right away", async () => {
    claimedRows = [
      { id: "i1", userId: "u1", status: "SENDING", attempts: 1, errorCode: null },
    ];
    const startedAt = Date.now();
    const result = await sendChannelInviteNow("u1");

    const claimValues = (queryRaw.mock.calls[0] as unknown[]).slice(1);
    expect(claimValues).toEqual([3, ["C123"], "u1", "u1", 1]);
    expect(memberLookups()).toHaveLength(0);
    expect(inviteBodies()).toEqual([{ channel: "C123", users: "U1" }]);
    expect(result.sent).toBe(1);
    expect(Date.now() - startedAt).toBeLessThan(1000);
  });

  it("claims a row for every configured channel", async () => {
    process.env.SLACK_CHANNEL_INVITE_CHANNEL_ID = "C123,C456";
    claimedRows = [
      { id: "i1", userId: "u1", status: "SENDING", attempts: 1, errorCode: null },
    ];
    await sendChannelInviteNow("u1");

    const claimValues = (queryRaw.mock.calls[0] as unknown[]).slice(1);
    expect(claimValues).toEqual([3, ["C123", "C456"], "u1", "u1", 2]);
  });

  it("leaves a failed invite queued for the manual drain", async () => {
    claimedRows = [
      { id: "i1", userId: "u1", status: "SENDING", attempts: 1, errorCode: null },
    ];
    nextCode = "ratelimited";
    nextStatus = 429;

    await sendChannelInviteNow("u1");
    expect(updateInvite).toHaveBeenCalledWith({
      where: { id: "i1" },
      data: expect.objectContaining({ status: "QUEUED" }),
    });
  });

  it("does nothing when channel invites are off", async () => {
    delete process.env.FEATURE_SLACK_OUTREACH;
    const result = await sendChannelInviteNow("u1");
    expect(result.error).toBeDefined();
    expect(inviteBodies()).toHaveLength(0);
  });
});
