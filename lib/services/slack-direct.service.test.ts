import { afterAll, afterEach, beforeEach, describe, expect, it, mock } from "bun:test";

type DirectDm = {
  id: string;
  userId: string | null;
  slackId: string;
  message: string;
  status: string;
  attempts: number;
  errorCode: string | null;
  skipReason: string | null;
  sentAt: Date | null;
};

let rows: DirectDm[];
let claimedRows: Array<{ id: string; userId: string | null; slackId: string; message: string; attempts: number }>;
let usersBySlackId: Record<
  string,
  {
    id: string;
    slackDmConsent: "ALLOWED" | "DENIED" | null;
    slackUnreachableAt: Date | null;
  } | undefined
>;
let nextSendError: Error | null;
let recentRows: Array<Record<string, unknown>>;

const findUniqueUser = mock(async (args: { where: { slackId: string }; select?: unknown }) =>
  usersBySlackId[args.where.slackId] ?? null,
);
const findFirstUser = mock(async (args: { where: { slackId: string }; select?: unknown }) =>
  usersBySlackId[args.where.slackId] ?? null,
);
const updateUser = mock(async () => ({}));
const createDm = mock(async (args: { data: Record<string, unknown> }) => {
  const row: DirectDm = {
    id: `dm${rows.length + 1}`,
    userId: (args.data.userId as string) ?? null,
    slackId: args.data.slackId as string,
    message: args.data.message as string,
    status: "QUEUED",
    attempts: 0,
    errorCode: null,
    skipReason: null,
    sentAt: null,
  };
  rows.push(row);
  return { id: row.id };
});
const updateDm = mock(async (args: { where: { id: string }; data: Partial<DirectDm> }) => {
  const row = rows.find((r) => r.id === args.where.id);
  if (row) Object.assign(row, args.data);
  return row;
});
const findManyDm = mock(async () => recentRows);

const queryRawUnsafe = mock(async (sql: string) => {
  if (sql.includes('UPDATE "SlackDirectDm"')) return claimedRows;
  return [];
});
const executeRawUnsafe = mock(async () => 1);
const transaction = mock(async (fn: unknown) => fn as never);

mock.module("@/lib/prisma", () => ({
  prisma: {
    user: { findUnique: findUniqueUser, findFirst: findFirstUser, update: updateUser },
    slackDirectDm: {
      create: createDm,
      update: updateDm,
      findMany: findManyDm,
    },
    $queryRawUnsafe: queryRawUnsafe,
    $executeRawUnsafe: executeRawUnsafe,
    $transaction: transaction,
  },
}));

const realSlackApi = await import("@/lib/slack-api");
// bun keeps a mocked module registered after mock.restore(); ?real loads a clean copy
const slackApiWithQuery: string = "@/lib/slack-api?real";
const cleanSlackApi = (await import(slackApiWithQuery)) as typeof import("@/lib/slack-api");
const { SlackApiError } = realSlackApi;
const openDm = mock(async (_token: string, slackId: string) => {
  if (nextSendError) throw nextSendError;
  return `D-${slackId}`;
});
const postDm = mock(async () => {
  if (nextSendError) throw nextSendError;
  return "1.000";
});
mock.module("@/lib/slack-api", () => ({
  ...realSlackApi,
  openDm,
  postDm,
}));

const { sendDirectDm, drainDirectDmsBatch, recentDirectDms } = await import(
  "@/lib/services/slack-direct.service"
);

beforeEach(() => {
  process.env.SLACK_BOT_TOKEN = "token";
  mock.clearAllMocks();
  rows = [];
  claimedRows = [];
  recentRows = [];
  nextSendError = null;
  usersBySlackId = {
    U1: { id: "u1", slackDmConsent: "ALLOWED", slackUnreachableAt: null },
    U2: { id: "u2", slackDmConsent: "ALLOWED", slackUnreachableAt: new Date() },
    U3: { id: "u3", slackDmConsent: "DENIED", slackUnreachableAt: null },
  };
});

afterEach(() => {
  delete process.env.SLACK_BOT_TOKEN;
});

afterAll(() => {
  mock.restore();
  mock.module("@/lib/slack-api", () => ({ ...cleanSlackApi }));
});

describe("drainDirectDmsBatch", () => {
  function claimed(row: Partial<(typeof claimedRows)[number]>): (typeof claimedRows)[number] {
    return { id: row.id ?? "dm1", userId: row.userId ?? "u1", slackId: row.slackId ?? "U1", message: row.message ?? "hello", attempts: row.attempts ?? 1 };
  }

  it("skips a member who opted out after the DM was queued", async () => {
    claimedRows = [claimed({ userId: "u3", slackId: "U3" })];
    const result = await drainDirectDmsBatch();
    expect(openDm).not.toHaveBeenCalled();
    expect(updateDm).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "dm1" },
        data: expect.objectContaining({
          status: "SKIPPED",
          skipReason: "consent_withdrawn",
        }),
      }),
    );
    expect(result.skipped).toBe(1);
  });

  it("still sends when no user is linked to the Slack id", async () => {
    claimedRows = [claimed({ slackId: "U9" })];
    const result = await drainDirectDmsBatch();
    expect(openDm).toHaveBeenCalledWith("token", "U9");
    expect(result.sent).toBe(1);
  });

  it("skips a member known to be unreachable", async () => {
    claimedRows = [claimed({ userId: "u2", slackId: "U2" })];
    const result = await drainDirectDmsBatch();
    expect(openDm).not.toHaveBeenCalled();
    expect(updateDm).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "dm1" },
        data: expect.objectContaining({ status: "SKIPPED", skipReason: "unreachable" }),
      }),
    );
    expect(result.skipped).toBe(1);
  });

  it("marks a permanent failure unreachable on the linked user", async () => {
    claimedRows = [claimed({})];
    nextSendError = new SlackApiError("chat.postMessage", "user_not_found", 200, null);
    const result = await drainDirectDmsBatch();
    expect(result.unreachable).toBe(1);
    expect(updateUser).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "u1" },
        data: expect.objectContaining({ slackUnreachableReason: "user_not_found" }),
      }),
    );
  });

  it("fails a delivery after the third transient failure", async () => {
    claimedRows = [claimed({ attempts: 3 })];
    nextSendError = new SlackApiError("chat.postMessage", "ratelimited", 429, 5);
    const result = await drainDirectDmsBatch();
    expect(result.failed).toBe(1);
    expect(updateDm).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "dm1" },
        data: expect.objectContaining({ status: "FAILED", errorCode: "ratelimited" }),
      }),
    );
  });

  it("requeues an unknown code and keeps draining", async () => {
    claimedRows = [claimed({ id: "dm1" }), claimed({ id: "dm2" })];
    nextSendError = new SlackApiError("chat.postMessage", "something_new", 200, null);
    const result = await drainDirectDmsBatch();
    expect(result.error).toBeUndefined();
    expect(updateUser).not.toHaveBeenCalled();
    expect(openDm).toHaveBeenCalledTimes(2);
    expect(updateDm).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "dm2" },
        data: { status: "QUEUED", errorCode: "something_new" },
      }),
    );
  });

  it("fails an unknown code once attempts run out", async () => {
    claimedRows = [claimed({ attempts: 3 })];
    nextSendError = new SlackApiError("chat.postMessage", "something_new", 200, null);
    const result = await drainDirectDmsBatch();
    expect(result.failed).toBe(1);
    expect(updateDm).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "FAILED", errorCode: "something_new" }),
      }),
    );
  });

  it("aborts on a config failure and leaves the row queued", async () => {
    claimedRows = [claimed({})];
    nextSendError = new SlackApiError("chat.postMessage", "invalid_auth", 200, null);
    const result = await drainDirectDmsBatch();
    expect(result.error).toContain("invalid_auth");
    expect(updateDm).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "dm1" },
        data: expect.objectContaining({ status: "QUEUED", attempts: { decrement: 1 } }),
      }),
    );
  });
});

describe("sendDirectDm", () => {
  it("records the row against the matching user and kicks the drain", async () => {
    const result = await sendDirectDm({
      slackId: "U1",
      message: "heads-up",
      createdById: "admin1",
    });
    expect(result.ok).toBe(true);
    expect(createDm).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          slackId: "U1",
          userId: "u1",
          createdById: "admin1",
        }),
      }),
    );
    expect(queryRawUnsafe).toHaveBeenCalled();
  });

  it("refuses to queue a DM for someone who opted out", async () => {
    const result = await sendDirectDm({
      slackId: "U3",
      message: "heads-up",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("opted out");
    expect(createDm).not.toHaveBeenCalled();
  });
});

describe("recentDirectDms", () => {
  it("lists the latest rows newest first", async () => {
    const full = {
      id: "dm3",
      slackId: "U1",
      message: "hello",
      status: "SENT",
      attempts: 1,
      errorCode: null,
      createdAt: new Date(),
    };
    recentRows = [full];
    const result = await recentDirectDms(8);
    expect(result).toEqual([full]);
  });
});