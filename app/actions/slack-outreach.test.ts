import { afterAll, afterEach, beforeEach, describe, expect, it, mock } from "bun:test";

type ClaimedRow = { id: string; userId: string; clientMsgId: string; attempts: number };
type RunRow = { id: string; status: string; cancelRequestedAt: Date | null; createdAt: number };
type RunUpdate = { status?: string; cancelRequestedAt?: Date | null };

type SendOutcome =
  | { ok: true; channelId: string; messageTs: string }
  | { ok: false; failureClass: "transient" | "permanent" | "config" | "unknown"; code: string };

let usersById: Record<
  string,
  { slackId: string | null; slackDmConsent: string; slackUnreachableAt: Date | null }
>;
let claimedRows: ClaimedRow[];
let sendOutcomes: SendOutcome[];
let allowlisted: boolean;
let runs: RunRow[];
let cancelAfterSend: boolean;
let claimSql: string;
let recoverySql: string;

const requeueData = {
  status: "QUEUED",
  attempts: { decrement: 1 },
  lastAttemptAt: null,
  errorCode: null,
};

function makeRun(id: string, createdAt: number, status = "RUNNING"): RunRow {
  return { id, status, cancelRequestedAt: null, createdAt };
}

function runningRun(): RunRow | null {
  const running = runs.filter((run) => run.status === "RUNNING");
  return running.sort((a, b) => b.createdAt - a.createdAt)[0] ?? null;
}

const findMany = mock(async () => [{ id: "u1" }, { id: "u2" }]);
const findFirstRun = mock(async () => runningRun());
const findUniqueRun = mock(async () => ({
  cancelRequestedAt: runningRun()?.cancelRequestedAt ?? null,
}));
const createRun = mock(async () => ({ id: "run_1", cancelRequestedAt: null }));
const updateRun = mock(async () => ({}));
const updateManyRun = mock(
  async (args: { where: { id?: string; status?: string }; data: RunUpdate }) => {
    const matched = runs.filter(
      (run) =>
        (args.where.id === undefined || run.id === args.where.id) &&
        (args.where.status === undefined || run.status === args.where.status),
    );
    for (const run of matched) Object.assign(run, args.data);
    return { count: matched.length };
  },
);
const createMany = mock(async () => ({ count: 2 }));
const countOutreach = mock(async () => 0);
const findUniqueUser = mock(
  async (args: { where: { id: string } }) => usersById[args.where.id] ?? null,
);
const updateUser = mock(async () => ({}));
const updateOutreach = mock(async () => ({}));
const updateManyOutreach = mock(async () => ({ count: 0 }));
const auditLog = mock(async () => undefined);
const loadChannelMemberIds = mock<typeof realSlackOutreach.loadChannelMemberIds>(async () => new Set<string>());
const outreachAllowed = mock((slackId: string) => allowlisted && Boolean(slackId));

const executeRaw = mock(async (sql: TemplateStringsArray, ...values: unknown[]) => {
  recoverySql = sql.reduce((text, part, index) => text + part + String(values[index] ?? ""), "");
  return 1;
});

const queryRaw = mock(async (sql: TemplateStringsArray, ...values: unknown[]) => {
  claimSql = sql.reduce((text, part, index) => text + part + String(values[index] ?? ""), "");
  return claimedRows;
});

const sendOutreachDm = mock(
  async (input: { slackId: string; outreachId: string; clientMsgId: string; alreadyInChannel?: boolean }) => {
    const run = cancelAfterSend ? runningRun() : null;
    if (run) run.cancelRequestedAt = new Date();
    const next = sendOutcomes.shift();
    return next ?? { ok: true as const, channelId: `D-${input.outreachId}`, messageTs: "1.000" };
  },
);

mock.module("@/lib/prisma", () => ({
  prisma: {
    user: { findMany, findUnique: findUniqueUser, update: updateUser },
    slackOutreachRun: {
      findFirst: findFirstRun,
      findUnique: findUniqueRun,
      create: createRun,
      update: updateRun,
      updateMany: updateManyRun,
    },
    slackOutreach: {
      createMany,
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
const slackOutreachMock = { ...realSlackOutreach, loadChannelMemberIds, outreachAllowed, sendOutreachDm };
mock.module("@/lib/slack-outreach", () => slackOutreachMock);

const {
  cancelSlackOutreachAction,
  queueSlackOutreachAction,
  runSlackOutreachBatchAction,
} = await import("@/app/actions/slack-outreach");

function expectOutreachUpdate(id: string, data: Record<string, unknown>) {
  expect(updateOutreach).toHaveBeenCalledWith({ where: { id }, data });
}

function expectRequeue(ids: string[]) {
  expect(updateManyOutreach).toHaveBeenCalledWith({ where: { id: { in: ids } }, data: requeueData });
}

beforeEach(() => {
  process.env.FEATURE_SLACK_OUTREACH = "true";
  process.env.SLACK_BOT_TOKEN = "token";
  process.env.SLACK_UPDATES_CHANNEL_ID = "C1";
  mock.clearAllMocks();
  usersById = {
    u1: { slackId: "U1", slackDmConsent: "ALLOWED", slackUnreachableAt: null },
    u2: { slackId: "U2", slackDmConsent: "ALLOWED", slackUnreachableAt: null },
  };
  claimedRows = [];
  sendOutcomes = [];
  allowlisted = true;
  runs = [makeRun("run_1", 1)];
  cancelAfterSend = false;
  claimSql = "";
  recoverySql = "";
});

afterEach(() => {
  delete process.env.FEATURE_SLACK_OUTREACH;
  delete process.env.SLACK_BOT_TOKEN;
  delete process.env.SLACK_UPDATES_CHANNEL_ID;
});

afterAll(() => mock.restore());

describe("queueSlackOutreachAction", () => {
  it("queues only consenting, reachable, unmessaged users", async () => {
    const result = await queueSlackOutreachAction();
    expect(findMany).toHaveBeenCalledWith({
      where: {
        slackId: { notIn: [""] },
        slackDmConsent: "ALLOWED",
        slackUnreachableAt: null,
        slackOutreach: { is: null },
      },
      select: { id: true },
    });
    expect(createMany).toHaveBeenCalledWith({
      data: [
        { userId: "u1", runId: "run_1" },
        { userId: "u2", runId: "run_1" },
      ],
      skipDuplicates: true,
    });
    expect(result).toEqual({ queued: 2, skipped: 0 });
    expect(auditLog).toHaveBeenCalledTimes(1);
    expect(auditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: "SLACK_OUTREACH_QUEUED", actor: "admin_1" }),
    );
  });

  it("does nothing when the feature is off", async () => {
    process.env.FEATURE_SLACK_OUTREACH = "false";
    const result = await queueSlackOutreachAction();
    expect(result.error).toBeDefined();
    expect(createMany).not.toHaveBeenCalled();
  });

  it("is idempotent: a repeat call inserts nothing and closes the empty run", async () => {
    createMany.mockResolvedValueOnce({ count: 0 });
    const result = await queueSlackOutreachAction();
    expect(createMany).toHaveBeenCalledWith(expect.objectContaining({ skipDuplicates: true }));
    expect(updateRun).toHaveBeenCalledWith({
      where: { id: "run_1" },
      data: { status: "DONE", finishedAt: expect.any(Date) },
    });
    expect(result).toEqual({ queued: 0, skipped: 2 });
  });

  it("creates no run when there is nobody to queue", async () => {
    findMany.mockResolvedValueOnce([]);
    const result = await queueSlackOutreachAction();
    expect(createRun).not.toHaveBeenCalled();
    expect(createMany).not.toHaveBeenCalled();
    expect(result).toEqual({ queued: 0, skipped: 0 });
  });
});

describe("runSlackOutreachBatchAction", () => {
  it("recovers stale SENDING rows without burning an attempt", async () => {
    countOutreach.mockResolvedValueOnce(1);
    await runSlackOutreachBatchAction();
    expect(recoverySql).toContain("'SENDING'");
    expect(recoverySql).toContain("'QUEUED'");
    expect(recoverySql).toContain("10 minutes");
    expect(recoverySql).toContain("attempts = attempts - 1");
    expect(recoverySql).toContain('"lastAttemptAt" = NULL');
    expect(recoverySql).toContain('"errorCode" = NULL');
  });

  it("claims with a skip-locked update and sends the stored clientMsgId", async () => {
    claimedRows = [{ id: "o1", userId: "u1", clientMsgId: "cm1", attempts: 1 }];
    const result = await runSlackOutreachBatchAction();
    expect(claimSql).toContain("FOR UPDATE SKIP LOCKED");
    expect(claimSql).toContain("attempts < 3");
    expect(claimSql).toContain("'SENDING'");
    expect(claimSql).toContain("LIMIT 15");
    expect(claimSql).toContain("'QUEUED'");
    expect(claimSql).toContain("'FAILED'");
    expect(claimSql).toContain('RETURNING id, "userId", "clientMsgId", attempts');
    expect(createRun).not.toHaveBeenCalled();
    expect(sendOutreachDm).toHaveBeenCalledWith({
      slackId: "U1",
      outreachId: "o1",
      clientMsgId: "cm1",
      alreadyInChannel: false,
    });
    expectOutreachUpdate("o1", {
      status: "SENT",
      channelId: "D-o1",
      messageTs: "1.000",
      sentAt: expect.any(Date),
      errorCode: null,
    });
    expect(updateManyRun).toHaveBeenCalledWith({
      where: { id: "run_1", status: "RUNNING" },
      data: { status: "DONE", finishedAt: expect.any(Date) },
    });
    expect(result).toEqual({ sent: 1, claimed: 1, failed: 0, unreachable: 0, skipped: 0, remaining: 0 });
    expect(auditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: "SLACK_OUTREACH_BATCH", actor: "admin_1" }),
    );
  });

  it("reads channel members once and flags rows already in the channel", async () => {
    claimedRows = [
      { id: "o1", userId: "u1", clientMsgId: "cm1", attempts: 1 },
      { id: "o2", userId: "u2", clientMsgId: "cm2", attempts: 1 },
    ];
    loadChannelMemberIds.mockResolvedValueOnce(new Set(["U1"]));
    await runSlackOutreachBatchAction();
    expect(loadChannelMemberIds.mock.calls).toEqual([["token", "C1"]]);
    expect(sendOutreachDm.mock.calls.map(([input]) => input.alreadyInChannel)).toEqual([true, false]);
  });

  it("starts a run when none is running", async () => {
    runs = [];
    countOutreach.mockResolvedValueOnce(2);
    const result = await runSlackOutreachBatchAction();
    expect(createRun).toHaveBeenCalledWith({ data: { startedByUserId: "admin_1" } });
    expect(updateManyRun).not.toHaveBeenCalled();
    expect(result).toEqual({ sent: 0, claimed: 0, failed: 0, unreachable: 0, skipped: 0, remaining: 2 });
  });

  it("rechecks consent at claim time and skips without calling Slack", async () => {
    claimedRows = [{ id: "o1", userId: "u1", clientMsgId: "cm1", attempts: 1 }];
    usersById.u1 = { slackId: "U1", slackDmConsent: "DENIED", slackUnreachableAt: null };
    const result = await runSlackOutreachBatchAction();
    expect(sendOutreachDm).not.toHaveBeenCalled();
    expectOutreachUpdate("o1", { status: "SKIPPED", errorCode: "consent_withdrawn" });
    expect(result).toEqual({ sent: 0, claimed: 1, failed: 0, unreachable: 0, skipped: 1, remaining: 0 });
  });

  it("skips users who are not allowlisted or known unreachable", async () => {
    claimedRows = [
      { id: "o1", userId: "u1", clientMsgId: "cm1", attempts: 1 },
      { id: "o2", userId: "u2", clientMsgId: "cm2", attempts: 1 },
    ];
    allowlisted = false;
    usersById.u2 = { slackId: "U2", slackDmConsent: "ALLOWED", slackUnreachableAt: new Date() };
    const result = await runSlackOutreachBatchAction();
    expect(sendOutreachDm).not.toHaveBeenCalled();
    expectOutreachUpdate("o1", { status: "SKIPPED", errorCode: "not_allowlisted" });
    expectOutreachUpdate("o2", { status: "SKIPPED", errorCode: "unreachable" });
    expect(result.skipped).toBe(2);
  });

  it("requeues transient failures while attempts remain", async () => {
    claimedRows = [{ id: "o1", userId: "u1", clientMsgId: "cm1", attempts: 1 }];
    sendOutcomes = [{ ok: false, failureClass: "transient", code: "rate_limited" }];
    countOutreach.mockResolvedValueOnce(1);
    const result = await runSlackOutreachBatchAction();
    expectOutreachUpdate("o1", { status: "QUEUED", errorCode: "rate_limited" });
    expect(result).toEqual({ sent: 0, claimed: 1, failed: 0, unreachable: 0, skipped: 0, remaining: 1 });
    expect(updateManyRun).not.toHaveBeenCalled();
  });

  it("fails a row after the third transient failure", async () => {
    claimedRows = [{ id: "o1", userId: "u1", clientMsgId: "cm1", attempts: 3 }];
    sendOutcomes = [{ ok: false, failureClass: "transient", code: "rate_limited" }];
    const result = await runSlackOutreachBatchAction();
    expectOutreachUpdate("o1", { status: "FAILED", errorCode: "rate_limited" });
    expect(result.failed).toBe(1);
  });

  it("marks permanent failures unreachable and stops messaging the user", async () => {
    claimedRows = [{ id: "o1", userId: "u1", clientMsgId: "cm1", attempts: 1 }];
    sendOutcomes = [{ ok: false, failureClass: "permanent", code: "user_not_found" }];
    const result = await runSlackOutreachBatchAction();
    expectOutreachUpdate("o1", { status: "UNREACHABLE", errorCode: "user_not_found" });
    expect(updateUser).toHaveBeenCalledWith({
      where: { id: "u1" },
      data: { slackUnreachableAt: expect.any(Date), slackUnreachableReason: "user_not_found" },
    });
    expect(result.unreachable).toBe(1);
  });

  it("requeues an unknown code and keeps sending the rest", async () => {
    claimedRows = [
      { id: "o1", userId: "u1", clientMsgId: "cm1", attempts: 1 },
      { id: "o2", userId: "u2", clientMsgId: "cm2", attempts: 1 },
    ];
    sendOutcomes = [{ ok: false, failureClass: "unknown", code: "something_new" }];
    const result = await runSlackOutreachBatchAction();
    expect(sendOutreachDm).toHaveBeenCalledTimes(2);
    expectOutreachUpdate("o1", { status: "QUEUED", errorCode: "something_new" });
    expect(updateUser).not.toHaveBeenCalled();
    expect(result.error).toBeUndefined();
  });

  it("aborts on a config failure without marking the remaining rows", async () => {
    claimedRows = [
      { id: "o1", userId: "u1", clientMsgId: "cm1", attempts: 1 },
      { id: "o2", userId: "u2", clientMsgId: "cm2", attempts: 1 },
    ];
    sendOutcomes = [{ ok: false, failureClass: "config", code: "invalid_auth" }];
    countOutreach.mockResolvedValueOnce(2);
    const result = await runSlackOutreachBatchAction();
    expect(sendOutreachDm).toHaveBeenCalledTimes(1);
    expectOutreachUpdate("o1", {
      status: "QUEUED",
      errorCode: "invalid_auth",
      attempts: { decrement: 1 },
    });
    expectRequeue(["o2"]);
    expect(updateUser).not.toHaveBeenCalled();
    expect(result.error).toBeDefined();
    expect(result.remaining).toBe(2);
  });

  it("stops mid-batch when the run is cancelled and requeues the rest", async () => {
    claimedRows = [
      { id: "o1", userId: "u1", clientMsgId: "cm1", attempts: 1 },
      { id: "o2", userId: "u2", clientMsgId: "cm2", attempts: 1 },
    ];
    cancelAfterSend = true;
    countOutreach.mockResolvedValueOnce(1);
    const result = await runSlackOutreachBatchAction();
    expect(sendOutreachDm).toHaveBeenCalledTimes(1);
    expectRequeue(["o2"]);
    expect(result.sent).toBe(1);
    expect(updateManyRun).not.toHaveBeenCalled();
  });

  it("returns the claim error instead of throwing", async () => {
    queryRaw.mockRejectedValueOnce(new Error('type "SlackOutreachStatus" does not exist'));
    const result = await runSlackOutreachBatchAction();
    expect(result.error).toContain("Could not claim rows");
    expect(result.error).toContain("does not exist");
    expect(sendOutreachDm).not.toHaveBeenCalled();
  });

  it("does not claim anything when the run is already cancelled", async () => {
    runs = [{ ...makeRun("run_1", 1), cancelRequestedAt: new Date() }];
    countOutreach.mockResolvedValueOnce(3);
    const result = await runSlackOutreachBatchAction();
    expect(queryRaw).not.toHaveBeenCalled();
    expect(sendOutreachDm).not.toHaveBeenCalled();
    expect(updateManyRun).not.toHaveBeenCalled();
    expect(result).toEqual({ sent: 0, claimed: 0, failed: 0, unreachable: 0, skipped: 0, remaining: 3 });
  });
});

describe("cancelSlackOutreachAction", () => {
  it("cancels every running run, not just the newest", async () => {
    runs = [makeRun("run_1", 1), makeRun("run_2", 2)];
    const result = await cancelSlackOutreachAction();
    expect(runs.map((run) => [run.id, run.status, run.cancelRequestedAt !== null])).toEqual([
      ["run_1", "CANCELLED", true],
      ["run_2", "CANCELLED", true],
    ]);
    expect(updateManyRun).toHaveBeenCalledWith({
      where: { status: "RUNNING" },
      data: { cancelRequestedAt: expect.any(Date), status: "CANCELLED" },
    });
    expect(auditLog).toHaveBeenCalledTimes(1);
    expect(auditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: "SLACK_OUTREACH_CANCELLED", actor: "admin_1" }),
    );
    expect(result).toEqual({ ok: true });
  });

  it("returns an error when there is no running run", async () => {
    runs = [];
    const result = await cancelSlackOutreachAction();
    expect(updateManyRun).not.toHaveBeenCalled();
    expect(result).toEqual({ error: "There is no run to stop." });
  });
});
