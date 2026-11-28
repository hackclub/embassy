import { beforeEach, describe, expect, mock, test } from "bun:test";

type Row = Record<string, unknown>;

let submission: Row;
let project: Row;
let credits: Array<{ amount: number; submissionId: string }>;

const db = {
  submission: {
    findFirst: async () => ({
      id: "s1",
      userId: "maker",
      title: "Lamp",
      status: submission.status,
      creditsAwarded: submission.creditsAwarded,
      journalHours: 10,
      projectId: "p1",
      project: { title: "Lamp", flaggedAt: null },
      teammates: [],
    }),
  },
  $transaction: async (run: (tx: unknown) => Promise<unknown>) =>
    run({
      submission: {
        findUnique: async () => ({ ...submission, userId: "maker", title: "Lamp" }),
        update: async ({ data }: { data: Row }) => Object.assign(submission, data),
      },
      project: { findUnique: async () => ({ ...project }) },
    }),
};

mock.module("@/lib/prisma", () => ({ prisma: db }));
mock.module("@/lib/audit", () => ({ auditLog: async () => undefined }));
mock.module("@/lib/services/credits.service", () => ({
  addCredits: async (input: { amount: number; submissionId: string }) => {
    credits.push({ amount: input.amount, submissionId: input.submissionId });
  },
}));
mock.module("@/lib/services/review-notify.service", () => ({ notifyMakerOfReview: async () => undefined }));
mock.module("@/lib/unified", () => ({ isUnifiedEnabled: () => false, pushFinalSubmission: async () => ({ ok: true }) }));
const realAccounting = await import("@/lib/submission-accounting");
mock.module("@/lib/submission-accounting", () => ({
  ...realAccounting,
  lockSubmissionUser: async () => undefined,
  assertSubmissionCanBeAwarded: async () => undefined,
}));

process.env.FEATURE_JOURNAL_REVIEW = "true";
const { decideJournalReview } = await import("./journalReview.service");

const approval = {
  kind: "approve",
  approvedHours: "4",
  hoursReasoning: "journal matches",
  technicalFeatures: "a lamp",
  deflationReason: "trimmed",
};

beforeEach(() => {
  process.env.R2_PUBLIC_URL = "https://cdn.example.test";
  submission = { status: "SUBMITTED", creditsAwarded: null, zineBonus: false };
  project = { zineUrl: null, userId: "u1" };
  credits = [];
});

describe("journal review zine bonus", () => {
  test("pays 10 stamps an hour without a zine", async () => {
    const result = await decideJournalReview("admin", "s1", approval);
    expect(result.ok).toBe(true);
    expect(submission.creditsAwarded).toBe(40);
    expect(submission.zineBonus).toBe(false);
    expect(credits).toEqual([{ amount: 40, submissionId: "s1" }]);
  });

  test("pays 11 stamps an hour with a zine and snapshots it", async () => {
    project = { zineUrl: "https://cdn.example.test/zines/u1/0123456789abcdef0123456789abcdef.webp", userId: "u1" };
    await decideJournalReview("admin", "s1", approval);
    expect(submission.creditsAwarded).toBe(44);
    expect(submission.zineBonus).toBe(true);
    expect(credits).toEqual([{ amount: 44, submissionId: "s1" }]);
  });

  test("a blank zine url does not count", async () => {
    project = { zineUrl: "  ", userId: "u1" };
    await decideJournalReview("admin", "s1", approval);
    expect(submission.creditsAwarded).toBe(40);
  });

  test("a second decision pays nothing and leaves the snapshot alone", async () => {
    project = { zineUrl: "https://cdn.example.test/zines/u1/0123456789abcdef0123456789abcdef.webp", userId: "u1" };
    await decideJournalReview("admin", "s1", approval);
    project = { zineUrl: null, userId: "u1" };
    const again = await decideJournalReview("admin", "s1", approval);
    expect(again.ok).toBe(false);
    expect(credits).toHaveLength(1);
    expect(submission.creditsAwarded).toBe(44);
    expect(submission.zineBonus).toBe(true);
  });
});
