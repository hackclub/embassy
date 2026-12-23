import { beforeEach, describe, expect, mock, test } from "bun:test";

type Row = Record<string, unknown>;

let submission: Row;
let credits: Array<{ amount: number; submissionId: string }>;
let bonusEnabled: boolean;
let zineUploader: string | null;
let teammate: Row | null;

const base = "https://cdn.example.test";
process.env.R2_PUBLIC_URL = base;
const zineProject = () => ({
  zineUrl: zineUploader && `${base}/zines/${zineUploader}/${"0".repeat(32)}.webp`,
  userId: "maker",
  members: [{ userId: "maker" }, { userId: "mate" }],
});

const appSetting = {
  findUnique: async () => ({ zineBonusEnabled: bonusEnabled }),
};

const db = {
  appSetting,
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
      teammates: teammate ? [{ id: "s2", userId: "mate" }] : [],
    }),
  },
  $transaction: async (run: (tx: unknown) => Promise<unknown>) =>
    run({
      appSetting,
      project: { findUnique: async () => zineProject() },
      submission: {
        findUnique: async ({ where }: { where: { id: string } }) => ({
          ...(where.id === "s2" ? teammate : submission),
          userId: where.id === "s2" ? "mate" : "maker",
          projectId: "p1",
          title: "Lamp",
        }),
        update: async ({ where, data }: { where: { id: string }; data: Row }) =>
          Object.assign(where.id === "s2" ? teammate! : submission, data),
      },
    }),
};

mock.module("@/lib/prisma", () => ({ prisma: db }));
mock.module("@/lib/audit", () => ({ auditLog: async () => undefined }));
mock.module("@/lib/services/credits.service", () => ({
  addCredits: async (input: { amount: number; submissionId: string }) => {
    credits.push({ amount: input.amount, submissionId: input.submissionId });
  },
}));
mock.module("@/lib/services/review-notify.service", () => ({
  notifyMakerOfReview: async () => undefined,
}));
mock.module("@/lib/unified", () => ({
  isUnifiedEnabled: () => false,
  pushFinalSubmission: async () => ({ ok: true }),
}));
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
  submission = { status: "SUBMITTED", creditsAwarded: null, zineBonus: false };
  credits = [];
  bonusEnabled = true;
  zineUploader = "maker";
  teammate = null;
});

describe("journal review zine bonus", () => {
  test("pays 10 stamps an hour when the reviewer does not tick valid zine", async () => {
    const result = await decideJournalReview("admin", "s1", approval);
    expect(result.ok).toBe(true);
    expect(submission.creditsAwarded).toBe(40);
    expect(submission.zineBonus).toBe(false);
    expect(credits).toEqual([{ amount: 40, submissionId: "s1" }]);
  });

  test("pays 11 stamps an hour when the reviewer ticks valid zine and snapshots it", async () => {
    await decideJournalReview("admin", "s1", { ...approval, validZine: true });
    expect(submission.creditsAwarded).toBe(44);
    expect(submission.zineBonus).toBe(true);
    expect(credits).toEqual([{ amount: 44, submissionId: "s1" }]);
  });

  test("pays the base rate when the bonus is switched off, even if ticked", async () => {
    bonusEnabled = false;
    const result = await decideJournalReview("admin", "s1", {
      ...approval,
      validZine: true,
    });
    expect(result.ok).toBe(true);
    expect(submission.creditsAwarded).toBe(40);
    expect(submission.zineBonus).toBe(false);
  });

  for (const [name, uploader, amount] of [
    ["no zine", null, 40],
    ["a teammate's upload", "mate", 44],
    ["a former member's upload", "former", 40],
    ["a stranger's upload", "stranger", 40],
  ] as const) {
    test(`a tick with ${name} pays ${amount}`, async () => {
      zineUploader = uploader;
      await decideJournalReview("admin", "s1", { ...approval, validZine: true });
      expect(credits).toEqual([{ amount, submissionId: "s1" }]);
      expect(submission.zineBonus).toBe(amount === 44);
    });
  }

  test("pays each member of a team once, on their own hours", async () => {
    teammate = { status: "SUBMITTED", creditsAwarded: null, zineBonus: false };
    await decideJournalReview("admin", "s1", {
      ...approval,
      validZine: true,
      teammateHours: { s2: "2" },
    });
    expect(credits).toEqual([
      { amount: 44, submissionId: "s1" },
      { amount: 22, submissionId: "s2" },
    ]);
  });

  test("a second decision pays nothing and leaves the snapshot alone", async () => {
    await decideJournalReview("admin", "s1", { ...approval, validZine: true });
    const again = await decideJournalReview("admin", "s1", approval);
    expect(again.ok).toBe(false);
    expect(credits).toHaveLength(1);
    expect(submission.creditsAwarded).toBe(44);
    expect(submission.zineBonus).toBe(true);
  });
});
