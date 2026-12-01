import { afterAll, afterEach, beforeEach, describe, expect, it, mock } from "bun:test";

type ClaimedRow = { id: string; userId: string; clientMsgId: string; attempts: number };
type RunRow = { id: string; status: string; cancelRequestedAt: Date | null; createdAt: number };
type OutreachRow = {
  id: string;
  status: string;
  attempts?: number;
  user: { slackId: string | null; slackDmConsent: string };
};

let runs: RunRow[];
let claimedRows: ClaimedRow[];
let outreachRows: OutreachRow[];
let usersById: Record<string, { slackId: string | null; slackDmConsent: string }>;
let allowlistedIds: Set<string>;
let remaining: number;

function newestRun(): RunRow | null {
  return [...runs].sort((a, b) => b.createdAt - a.createdAt)[0] ?? null;
}

const findFirstRun = mock(async (args?: { where?: { status?: string } }) => {
  if (args?.where?.status === "RUNNING") {
    return (
      runs
        .filter((run) => run.status === "RUNNING")
        .sort((a, b) => b.createdAt - a.createdAt)[0] ?? null
    );
  }
  return newestRun();
});
const findUniqueRun = mock(async () => ({ cancelRequestedAt: null }));
const createRun = mock(async () => ({ id: "run_new", cancelRequestedAt: null }));
const updateManyRun = mock(async () => ({ count: 0 }));
const countOutreach = mock(async () => remaining);
const findManyOutreach = mock(
  async (args: { where?: { OR?: unknown[] } }) => {
    if (!Array.isArray(args?.where?.OR)) return outreachRows;
    return outreachRows.filter(
      (row) =>
        row.status === "FAILED" ||
        row.status === "SKIPPED" ||
        (row.status === "QUEUED" && (row.attempts ?? 0) >= 3),
    );
  },
);
const updateManyOutreach = mock(async () => ({ count: 0 }));
const findUniqueUser = mock(
  async (args: { where: { id: string } }) => usersById[args.where.id] ?? null,
);
const updateUser = mock(async () => ({}));
const updateOutreach = mock(async () => ({}));
const auditLog = mock(async () => undefined);
const loadChannelMemberIds = mock(async () => new Set<string>());
const outreachAllowed = mock((slackId: string) => allowlistedIds.has(slackId));
const sendOutreachDm = mock(async () => ({
  ok: true as const,
  channelId: "D1",
  messageTs: "1.000",
}));
const executeRaw = mock(async () => 1);
const queryRaw = mock(async () => claimedRows);

mock.module("@/lib/prisma", () => ({
  prisma: {
    user: { findUnique: findUniqueUser, update: updateUser },
    slackOutreachRun: {
      findFirst: findFirstRun,
      findUnique: findUniqueRun,
      create: createRun,
      updateMany: updateManyRun,
    },
    slackOutreach: {
      findMany: findManyOutreach,
      count: countOutreach,
      update: updateOutreach,
      updateMany: updateManyOutreach,
    },
    $executeRaw: executeRaw,
    $queryRaw: queryRaw,
  },
}));
mock.module("@/lib/guards", () => ({
  requireRole: async () => ({ id: "admin_1", role: "ADMIN" }),
}));
mock.module("@/lib/audit", () => ({ auditLog, auditLogSafe: auditLog }));

const realSlackOutreach = await import("@/lib/slack-outreach");
mock.module("@/lib/slack-outreach", () => ({
  ...realSlackOutreach,
  loadChannelMemberIds,
  outreachAllowed,
  sendOutreachDm,
}));

const { requeueSlackOutreachAction, runSlackOutreachBatchAction } = await import(
  "@/app/actions/slack-outreach"
);

beforeEach(() => {
  process.env.FEATURE_SLACK_OUTREACH = "true";
  process.env.SLACK_BOT_TOKEN = "token";
  process.env.SLACK_UPDATES_CHANNEL_ID = "C1";
  mock.clearAllMocks();
  runs = [{ id: "run_1", status: "CANCELLED", cancelRequestedAt: new Date(), createdAt: 1 }];
  claimedRows = [];
  outreachRows = [];
  usersById = {
    u1: { slackId: "U1", slackDmConsent: "ALLOWED" },
    u2: { slackId: "U2", slackDmConsent: "ALLOWED" },
  };
  allowlistedIds = new Set(["U1", "U2", "U3", "U4"]);
  remaining = 0;
});

afterEach(() => {
  delete process.env.FEATURE_SLACK_OUTREACH;
  delete process.env.SLACK_BOT_TOKEN;
  delete process.env.SLACK_UPDATES_CHANNEL_ID;
});

afterAll(() => mock.restore());

describe("runSlackOutreachBatchAction resume gate", () => {
  it("sends nothing after a cancelled run without an explicit resume", async () => {
    remaining = 4;
    const result = await runSlackOutreachBatchAction();
    expect(result).toEqual({ sent: 0, remaining: 4, stopped: true });
    expect(createRun).not.toHaveBeenCalled();
    expect(queryRaw).not.toHaveBeenCalled();
    expect(sendOutreachDm).not.toHaveBeenCalled();
  });

  it("starts a new run and sends when resume is explicit", async () => {
    claimedRows = [{ id: "o1", userId: "u1", clientMsgId: "cm1", attempts: 1 }];
    const result = await runSlackOutreachBatchAction({ resume: true });
    expect(createRun).toHaveBeenCalledWith({ data: { startedByUserId: "admin_1" } });
    expect(sendOutreachDm).toHaveBeenCalledTimes(1);
    expect(result.sent).toBe(1);
    expect(result.stopped).toBeUndefined();
  });
});

describe("requeueSlackOutreachAction", () => {
  it("requeues failed and skipped rows for consenting, allowlisted users", async () => {
    outreachRows = [
      { id: "o_failed", status: "FAILED", user: { slackId: "U1", slackDmConsent: "ALLOWED" } },
      { id: "o_skipped", status: "SKIPPED", user: { slackId: "U2", slackDmConsent: "ALLOWED" } },
      {
        id: "o_unreachable",
        status: "UNREACHABLE",
        user: { slackId: "U3", slackDmConsent: "ALLOWED" },
      },
      { id: "o_sent", status: "SENT", user: { slackId: "U1", slackDmConsent: "ALLOWED" } },
      { id: "o_denied", status: "FAILED", user: { slackId: "U4", slackDmConsent: "DENIED" } },
      { id: "o_not_listed", status: "SKIPPED", user: { slackId: "U5", slackDmConsent: "ALLOWED" } },
      { id: "o_stalled", status: "QUEUED", attempts: 3, user: { slackId: "U1", slackDmConsent: "ALLOWED" } },
    ];

    const result = await requeueSlackOutreachAction();

    expect(findManyOutreach).toHaveBeenCalledWith({
      where: {
        OR: [
          { status: { in: ["FAILED", "SKIPPED"] } },
          { status: "QUEUED", attempts: { gte: 3 } },
        ],
      },
      select: {
        id: true,
        user: { select: { slackId: true, slackDmConsent: true } },
      },
    });
    expect(updateManyOutreach).toHaveBeenCalledWith({
      where: { id: { in: ["o_failed", "o_skipped", "o_stalled"] } },
      data: {
        status: "QUEUED",
        attempts: 0,
        errorCode: null,
        lastAttemptAt: null,
        sentAt: null,
      },
    });
    expect(result).toEqual({ requeued: 3 });
    expect(auditLog).toHaveBeenCalledTimes(1);
    expect(auditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "SLACK_OUTREACH_REQUEUED",
        actor: "admin_1",
        afterValue: { requeued: 3 },
      }),
    );
  });

  it("writes nothing and audits nothing when no row qualifies", async () => {
    outreachRows = [
      {
        id: "o_unreachable",
        status: "UNREACHABLE",
        user: { slackId: "U3", slackDmConsent: "ALLOWED" },
      },
      { id: "o_sent", status: "SENT", user: { slackId: "U1", slackDmConsent: "ALLOWED" } },
    ];

    const result = await requeueSlackOutreachAction();

    expect(updateManyOutreach).not.toHaveBeenCalled();
    expect(auditLog).not.toHaveBeenCalled();
    expect(result).toEqual({ requeued: 0 });
  });
});
