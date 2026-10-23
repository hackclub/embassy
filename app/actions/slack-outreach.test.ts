import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";

type ClaimedRow = { id: string; userId: string; clientMsgId: string; attempts: number };

type SendOutcome =
  | { ok: true; channelId: string; messageTs: string }
  | { ok: false; failureClass: "transient" | "permanent" | "config"; code: string };

let usersById: Record<
  string,
  { slackId: string | null; slackDmConsent: string; slackUnreachableAt: Date | null }
>;
let claimedRows: ClaimedRow[];
let sendOutcomes: SendOutcome[];
let allowlisted: boolean;
let runningRun: { id: string; cancelRequestedAt: Date | null } | null;
let runCancelRequestedAt: Date | null;
let cancelAfterSend: boolean;
let claimSql: string;
let recoverySql: string;

const findMany = mock(async () => [{ id: "u1" }, { id: "u2" }]);
const findFirstRun = mock(async () => runningRun);
const findUniqueRun = mock(async () => ({ cancelRequestedAt: runCancelRequestedAt }));
const createRun = mock(async () => ({ id: "run_1" }));
const updateRun = mock(async () => ({}));
const updateManyRun = mock(async () => ({ count: 1 }));
const createMany = mock(async () => ({ count: 2 }));
const countOutreach = mock(async () => 0);
const findUniqueUser = mock(
  async (args: { where: { id: string } }) => usersById[args.where.id] ?? null,
);
const updateUser = mock(async () => ({}));
const updateOutreach = mock(async () => ({}));
const updateManyOutreach = mock(async () => ({ count: 0 }));
const auditLog = mock(async () => undefined);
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
  async (input: { slackId: string; outreachId: string; clientMsgId: string }) => {
    if (cancelAfterSend) runCancelRequestedAt = new Date();
    return (
      sendOutcomes.shift() ?? {
        ok: true as const,
        channelId: `D-${input.outreachId}`,
        messageTs: "1.000",
      }
    );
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
mock.module("@/lib/slack-outreach", () => ({
  ...realSlackOutreach,
  outreachAllowed,
  sendOutreachDm,
}));

const {
  cancelSlackOutreachAction,
  queueSlackOutreachAction,
  runSlackOutreachBatchAction,
} = await import("@/app/actions/slack-outreach");

beforeEach(() => {
  process.env.FEATURE_SLACK_OUTREACH = "true";
  process.env.SLACK_BOT_TOKEN = "token";
  mock.clearAllMocks();

  usersById = {
    u1: { slackId: "U1", slackDmConsent: "ALLOWED", slackUnreachableAt: null },
    u2: { slackId: "U2", slackDmConsent: "ALLOWED", slackUnreachableAt: null },
  };
  claimedRows = [];
  sendOutcomes = [];
  allowlisted = true;
  runningRun = { id: "run_1", cancelRequestedAt: null };
  runCancelRequestedAt = null;
  cancelAfterSend = false;
  claimSql = "";
  recoverySql = "";
});

afterEach(() => {
  delete process.env.FEATURE_SLACK_OUTREACH;
  delete process.env.SLACK_BOT_TOKEN;
});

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
    expect(createMany).toHaveBeenCalledWith({
      data: [
        { userId: "u1", runId: "run_1" },
        { userId: "u2", runId: "run_1" },
      ],
      skipDuplicates: true,
    });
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
  it("recovers stale SENDING rows before claiming", async () => {
    countOutreach.mockResolvedValueOnce(1);
    await runSlackOutreachBatchAction();
    expect(recoverySql).toContain("'SENDING'");
    expect(recoverySql).toContain("'QUEUED'");
    expect(recoverySql).toContain("10 minutes");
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
    expect(createRun).not.toHaveBeenCalled();
    expect(sendOutreachDm).toHaveBeenCalledWith({
      slackId: "U1",
      outreachId: "o1",
      clientMsgId: "cm1",
    });
    expect(updateOutreach).toHaveBeenCalledWith({
      where: { id: "o1" },
      data: {
        status: "SENT",
        channelId: "D-o1",
        messageTs: "1.000",
        sentAt: expect.any(Date),
        errorCode: null,
      },
    });
    expect(updateManyRun).toHaveBeenCalledWith({
      where: { id: "run_1", status: "RUNNING" },
      data: { status: "DONE", finishedAt: expect.any(Date) },
    });
    expect(result).toEqual({ sent: 1, failed: 0, unreachable: 0, skipped: 0, remaining: 0 });
    expect(auditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: "SLACK_OUTREACH_BATCH", actor: "admin_1" }),
    );
  });

  it("starts a run when none is running", async () => {
    runningRun = null;
    countOutreach.mockResolvedValueOnce(2);

    const result = await runSlackOutreachBatchAction();

    expect(createRun).toHaveBeenCalledWith({ data: { startedByUserId: "admin_1" } });
    expect(updateManyRun).not.toHaveBeenCalled();
    expect(result).toEqual({ sent: 0, failed: 0, unreachable: 0, skipped: 0, remaining: 2 });
  });

  it("rechecks consent at claim time and skips without calling Slack", async () => {
    claimedRows = [{ id: "o1", userId: "u1", clientMsgId: "cm1", attempts: 1 }];
    usersById.u1 = { slackId: "U1", slackDmConsent: "DENIED", slackUnreachableAt: null };

    const result = await runSlackOutreachBatchAction();

    expect(sendOutreachDm).not.toHaveBeenCalled();
    expect(updateOutreach).toHaveBeenCalledWith({
      where: { id: "o1" },
      data: { status: "SKIPPED", errorCode: "consent_withdrawn" },
    });
    expect(result).toEqual({ sent: 0, failed: 0, unreachable: 0, skipped: 1, remaining: 0 });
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
    expect(updateOutreach).toHaveBeenCalledWith({
      where: { id: "o1" },
      data: { status: "SKIPPED", errorCode: "not_allowlisted" },
    });
    expect(updateOutreach).toHaveBeenCalledWith({
      where: { id: "o2" },
      data: { status: "SKIPPED", errorCode: "unreachable" },
    });
    expect(result.skipped).toBe(2);
  });

  it("requeues transient failures while attempts remain", async () => {
    claimedRows = [{ id: "o1", userId: "u1", clientMsgId: "cm1", attempts: 1 }];
    sendOutcomes = [{ ok: false, failureClass: "transient", code: "rate_limited" }];
    countOutreach.mockResolvedValueOnce(1);

    const result = await runSlackOutreachBatchAction();

    expect(updateOutreach).toHaveBeenCalledWith({
      where: { id: "o1" },
      data: { status: "QUEUED", errorCode: "rate_limited" },
    });
    expect(result).toEqual({ sent: 0, failed: 0, unreachable: 0, skipped: 0, remaining: 1 });
    expect(updateManyRun).not.toHaveBeenCalled();
  });

  it("fails a row after the third transient failure", async () => {
    claimedRows = [{ id: "o1", userId: "u1", clientMsgId: "cm1", attempts: 3 }];
    sendOutcomes = [{ ok: false, failureClass: "transient", code: "rate_limited" }];

    const result = await runSlackOutreachBatchAction();

    expect(updateOutreach).toHaveBeenCalledWith({
      where: { id: "o1" },
      data: { status: "FAILED", errorCode: "rate_limited" },
    });
    expect(result.failed).toBe(1);
  });

  it("marks permanent failures unreachable and stops messaging the user", async () => {
    claimedRows = [{ id: "o1", userId: "u1", clientMsgId: "cm1", attempts: 1 }];
    sendOutcomes = [{ ok: false, failureClass: "permanent", code: "user_not_found" }];

    const result = await runSlackOutreachBatchAction();

    expect(updateOutreach).toHaveBeenCalledWith({
      where: { id: "o1" },
      data: { status: "UNREACHABLE", errorCode: "user_not_found" },
    });
    expect(updateUser).toHaveBeenCalledWith({
      where: { id: "u1" },
      data: { slackUnreachableAt: expect.any(Date), slackUnreachableReason: "user_not_found" },
    });
    expect(result.unreachable).toBe(1);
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
    expect(updateOutreach).toHaveBeenCalledWith({
      where: { id: "o1" },
      data: { status: "QUEUED", errorCode: "invalid_auth", attempts: { decrement: 1 } },
    });
    expect(updateManyOutreach).toHaveBeenCalledWith({
      where: { id: { in: ["o2"] } },
      data: { status: "QUEUED" },
    });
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
    expect(updateManyOutreach).toHaveBeenCalledWith({
      where: { id: { in: ["o2"] } },
      data: { status: "QUEUED" },
    });
    expect(result.sent).toBe(1);
    expect(updateManyRun).not.toHaveBeenCalled();
  });

  it("does not claim anything when the run is already cancelled", async () => {
    runningRun = { id: "run_1", cancelRequestedAt: new Date() };
    countOutreach.mockResolvedValueOnce(3);

    const result = await runSlackOutreachBatchAction();

    expect(queryRaw).not.toHaveBeenCalled();
    expect(sendOutreachDm).not.toHaveBeenCalled();
    expect(updateManyRun).not.toHaveBeenCalled();
    expect(result).toEqual({ sent: 0, failed: 0, unreachable: 0, skipped: 0, remaining: 3 });
  });
});

describe("cancelSlackOutreachAction", () => {
  it("marks the running run cancelled", async () => {
    const result = await cancelSlackOutreachAction();

    expect(updateRun).toHaveBeenCalledWith({
      where: { id: "run_1" },
      data: { cancelRequestedAt: expect.any(Date), status: "CANCELLED" },
    });
    expect(auditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: "SLACK_OUTREACH_CANCELLED", actor: "admin_1" }),
    );
    expect(result).toEqual({ ok: true });
  });

  it("returns an error when there is no running run", async () => {
    runningRun = null;
    const result = await cancelSlackOutreachAction();
    expect(updateRun).not.toHaveBeenCalled();
    expect(result).toEqual({ error: "There is no run to stop." });
  });
});
