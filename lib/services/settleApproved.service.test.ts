import { beforeEach, describe, expect, mock, test } from "bun:test";

type Row = Record<string, unknown>;

let stored: Row;
let liveStatus: Row;
let heldReason: string | null = null;
const updateSubmission = mock<(args: unknown) => Promise<unknown>>(
  async () => ({}),
);
const addCredits = mock<(args: unknown, tx?: unknown) => Promise<unknown>>(
  async () => ({}),
);
const auditLog = mock<(params: unknown) => Promise<undefined>>(
  async () => undefined,
);
const pushFinalSubmission = mock<(id: string) => Promise<unknown>>(
  async () => ({ ok: true }),
);

const updateProject = mock<(args: unknown) => Promise<unknown>>(async () => ({}));

const tx = {
  journalEntry: {
    findMany: async () => [
      { createdAt: new Date("2026-09-10T00:00:00Z"), updatedAt: new Date("2026-09-10T00:00:00Z"), unrecordedSeconds: 9000, lapses: [] },
    ],
  },
  submission: {
    findFirst: async () => null,
    findMany: async () => [{ ...stored, reshipBaselineHours: null, countedShipIds: [] }],
    findUnique: async () => stored,
    update: updateSubmission,
    updateMany: async () => ({ count: 0 }),
  },
  project: {
    findUnique: async () => ({ demoUrl: "https://example.test/old", thumbnailUrl: null }),
    update: updateProject,
  },
};
mock.module("@/lib/prisma", () => ({
  prisma: {
    submission: { findUnique: async () => ({ ...stored, journalHours: null }) },
    $transaction: async (callback: (client: typeof tx) => Promise<unknown>) =>
      callback(tx),
  },
}));
mock.module("@/lib/review-platform", () => ({
  clientForPlatform: () => ({ ships: { status: async () => liveStatus } }),
  platformHolding: () => "ari",
  platformForNewShip: () => "ari",
  platformLabel: () => "Ari",
}));
mock.module("@/lib/services/credits.service", () => ({ addCredits }));
mock.module("@/lib/audit", () => ({ auditLog }));
mock.module("@/lib/appSettings", () => ({
  getZineBonusEnabled: async () => false,
}));
const realAccounting = await import("@/lib/submission-accounting");
mock.module("@/lib/submission-accounting", () => ({
  ...realAccounting,
  lockSubmissionUser: async () => undefined,
  assertSubmissionCanBeAwarded: async () => {
    if (heldReason) throw new realAccounting.SubmissionHeldError(heldReason);
  },
}));
mock.module("@/lib/unified", () => ({ pushFinalSubmission }));

const { settleApproved } = await import("./settleApproved.service");

const actor = { id: "ari", actorType: "SYSTEM" as const };
const doubleDipRejection: Row = {
  id: "sub-1",
  userId: "maker",
  title: "Thing",
  status: "REJECTED",
  creditsAwarded: null,
  reviewReason: "Double-dip: this project already appears elsewhere.",
  hackatimeHours: 10,
  reshipBaselineHours: null,
  hackatimeWaived: false,
};

beforeEach(() => {
  for (const fn of [
    updateSubmission,
    addCredits,
    auditLog,
    pushFinalSubmission,
    updateProject,
  ])
    fn.mockClear();
  heldReason = null;
  liveStatus = {
    id: "ari-1",
    phase: "reviewed",
    decision: "approved",
    approved_hours: 5,
  };
  stored = { ...doubleDipRejection };
});

describe("settleApproved", () => {
  test("refuses a rejected submission without the reinstate flag", async () => {
    await expect(
      settleApproved({
        submissionId: "sub-1",
        validZine: false,
        allowDoubleDipReinstate: false,
        actor,
      }),
    ).rejects.toThrow("Submission is REJECTED, not awaiting review.");
    expect(updateSubmission).not.toHaveBeenCalled();
    expect(addCredits).not.toHaveBeenCalled();
    expect(pushFinalSubmission).not.toHaveBeenCalled();
  });

  test("refuses when Ari has not approved", async () => {
    liveStatus = { id: "ari-1", phase: "reviewed", decision: "rejected" };
    await expect(
      settleApproved({
        submissionId: "sub-1",
        validZine: false,
        allowDoubleDipReinstate: true,
        actor,
      }),
    ).rejects.toThrow("Refusing: Ari reports");
    expect(updateSubmission).not.toHaveBeenCalled();
  });

  test("reinstating settles a double-dip rejection, credits, audits and pushes", async () => {
    const result = await settleApproved({
      submissionId: "sub-1",
      validZine: false,
      allowDoubleDipReinstate: true,
      actor: { id: "admin-1", actorType: "ADMIN" },
    });

    expect(result).toMatchObject({
      already: false,
      id: "sub-1",
      credits: expect.any(Number),
    });
    const data = (updateSubmission.mock.calls[0]?.[0] as { data: Row }).data;
    expect(data).toMatchObject({
      status: "ACCEPTED",
      ariApprovedHours: 5,
      unifiedError: null,
    });
    expect(addCredits).toHaveBeenCalledTimes(1);
    expect(auditLog).toHaveBeenCalledTimes(1);
    expect(pushFinalSubmission).toHaveBeenCalledWith("sub-1");
  });

  test("reinstating falls back to the stored ari hours when the live status has none", async () => {
    liveStatus = { id: "ari-1", phase: "reviewed", decision: "approved" };
    stored = { ...doubleDipRejection, ariApprovedHours: 7, ariReportedHours: 8 };
    await settleApproved({
      submissionId: "sub-1",
      validZine: false,
      allowDoubleDipReinstate: true,
      actor,
    });
    const data = (updateSubmission.mock.calls[0]?.[0] as { data: Row }).data;
    expect(data).toMatchObject({ ariApprovedHours: 7, ariReportedHours: 8 });
  });

  test("without the reinstate flag a missing live hours figure still refuses", async () => {
    liveStatus = { id: "ari-1", phase: "reviewed", decision: "approved" };
    stored = { ...doubleDipRejection, status: "SUBMITTED", ariApprovedHours: 7 };
    await expect(
      settleApproved({ submissionId: "sub-1", validZine: false, allowDoubleDipReinstate: false, actor }),
    ).rejects.toThrow("sent no hours figure");
    expect(updateSubmission).not.toHaveBeenCalled();
  });

  test("the reinstate flag does not accept other rejections or credited rows", async () => {
    stored = { ...doubleDipRejection, reviewReason: "Not enough hours." };
    await expect(
      settleApproved({
        submissionId: "sub-1",
        validZine: false,
        allowDoubleDipReinstate: true,
        actor,
      }),
    ).rejects.toThrow("not awaiting review");

    stored = { ...doubleDipRejection, creditsAwarded: 3 };
    const result = await settleApproved({
      submissionId: "sub-1",
      validZine: false,
      allowDoubleDipReinstate: true,
      actor,
    });
    expect(result).toEqual({ already: true });
    expect(updateSubmission).not.toHaveBeenCalled();
    expect(pushFinalSubmission).not.toHaveBeenCalled();
  });
});

describe("settleApproved for held makers", () => {
  test("a held row keeps its status, pays nothing, pushes nothing and audits the hold", async () => {
    heldReason = "The maker is banned, so nothing can be awarded.";
    stored = { ...doubleDipRejection, status: "SUBMITTED" };
    await expect(
      settleApproved({ submissionId: "sub-1", validZine: false, allowDoubleDipReinstate: false, actor }),
    ).rejects.toThrow("Held: The maker is banned");
    expect(updateSubmission).not.toHaveBeenCalled();
    expect(addCredits).not.toHaveBeenCalled();
    expect(pushFinalSubmission).not.toHaveBeenCalled();
    expect(auditLog).toHaveBeenCalledTimes(1);
    expect(auditLog.mock.calls[0]?.[0]).toMatchObject({ action: "SUBMISSION_APPROVAL_HELD" });
  });
});

describe("settling a journal-timed reship", () => {
  beforeEach(() => {
    stored = {
      ...doubleDipRejection,
      projectId: "p1",
      status: "SUBMITTED",
      reviewReason: null,
      hackatimeHours: null,
      hackatimeWaived: true,
      reshipBaselineHours: 6,
      measuredJournalSeconds: 9000,
      createdAt: new Date("2026-09-20T00:00:00Z"),
      shippedDemoUrl: "https://example.test/new",
    };
  });
  const settle = () =>
    settleApproved({ submissionId: "sub-1", validZine: false, allowDoubleDipReinstate: false, actor });

  test("pays the stored journal time at most and publishes the reviewed link", async () => {
    await settle();
    const [paid] = updateSubmission.mock.calls[0]!;
    expect((paid as { data: Row }).data.ariApprovedHours).toBe(2.5);
    const [published] = updateProject.mock.calls[0]!;
    expect((published as { data: Row }).data.demoUrl).toBe("https://example.test/new");
  });
});
