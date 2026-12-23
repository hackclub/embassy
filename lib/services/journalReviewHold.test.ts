import { beforeEach, describe, expect, mock, test } from "bun:test";

type Row = Record<string, unknown>;

const heldUsers = new Set<string>();
const credits: Array<{ userId: string; submissionId: string }> = [];
const audits: Array<{ action: string; entityId: string }> = [];
const updates: Array<{ id: string; data: Row }> = [];

let extra: Record<string, Row> = {};
let elsewhere: Row[] = [];
const published: Row[] = [];

const rows: Record<string, Row> = {
  lead: { id: "lead", userId: "maker", title: "Lamp", status: "SUBMITTED", creditsAwarded: null },
  mate: { id: "mate", userId: "teammate", title: "Lamp", status: "SUBMITTED", creditsAwarded: null },
};

const appSetting = { findUnique: async () => ({ zineBonusEnabled: false }) };

const db = {
  appSetting,
  submission: {
    findFirst: async () => ({
      id: "lead",
      userId: "maker",
      title: "Lamp",
      status: "SUBMITTED",
      creditsAwarded: null,
      journalHours: 10,
      projectId: "p1",
      project: { title: "Lamp", flaggedAt: null },
      teammates: [{ id: "mate", userId: "teammate" }],
    }),
  },
  $transaction: async (run: (tx: unknown) => Promise<unknown>) =>
    run({
      appSetting,
      submission: {
        findFirst: async () => null,
        findMany: async () => elsewhere,
        findUnique: async ({ where }: { where: { id: string } }) => ({
          ...rows[where.id],
          ...extra[where.id],
        }),
        updateMany: async () => ({ count: 0 }),
        update: async ({ where, data }: { where: { id: string }; data: Row }) => {
          updates.push({ id: where.id, data });
          return data;
        },
      },
      project: {
        findUnique: async () => ({ demoUrl: null, thumbnailUrl: null }),
        update: async ({ data }: { data: Row }) => published.push(data),
      },
    }),
};

mock.module("@/lib/prisma", () => ({ prisma: db }));
mock.module("@/lib/audit", () => ({
  auditLog: async (params: { action: string; entityId: string }) => {
    audits.push({ action: params.action, entityId: params.entityId });
  },
}));
mock.module("@/lib/services/credits.service", () => ({
  addCredits: async (input: { userId: string; submissionId: string }) => {
    credits.push({ userId: input.userId, submissionId: input.submissionId });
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
  assertSubmissionCanBeAwarded: async (_tx: unknown, row: { userId: string }) => {
    if (heldUsers.has(row.userId)) {
      throw new realAccounting.SubmissionHeldError("The maker is banned.");
    }
  },
}));

process.env.FEATURE_JOURNAL_REVIEW = "true";
const { decideJournalReview } = await import("./journalReview.service");

const approval = {
  kind: "approve",
  approvedHours: "4",
  hoursReasoning: "journal matches",
  technicalFeatures: "a lamp",
  deflationReason: "trimmed",
  teammateHours: { mate: "3" },
};

beforeEach(() => {
  heldUsers.clear();
  credits.length = 0;
  audits.length = 0;
  updates.length = 0;
  published.length = 0;
  extra = {};
  elsewhere = [];
});

describe("journal review holds", () => {
  test("a banned teammate is skipped with an audit while the lead still pays", async () => {
    heldUsers.add("teammate");
    const result = await decideJournalReview("admin", "lead", approval as never);
    expect(result.ok).toBe(true);
    expect(credits.map((credit) => credit.submissionId)).toEqual(["lead"]);
    expect(updates.map((update) => update.id)).toEqual(["lead"]);
    expect(audits).toContainEqual({ action: "SUBMISSION_APPROVAL_HELD", entityId: "mate" });
  });

  test("a held lead fails the decision, pays nobody and changes no status", async () => {
    heldUsers.add("maker");
    const result = await decideJournalReview("admin", "lead", approval as never);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toContain("Held");
    expect(credits).toHaveLength(0);
    expect(updates).toHaveLength(0);
    expect(audits).toEqual([{ action: "SUBMISSION_APPROVAL_HELD", entityId: "lead" }]);
  });
});

test("a typed-hours reship is held with the suggested number and its teammate still pays", async () => {
  extra = {
    lead: {
      projectId: "p1",
      hackatimeWaived: true,
      reshipBaselineHours: 6,
      journalHours: 8,
      shippedDemoUrl: "https://example.test/new",
    },
  };
  const result = await decideJournalReview("admin", "lead", approval as never);
  expect(result.ok).toBe(false);
  expect(updates[0]?.data.hoursHold).toMatchObject({
    kind: "typedHours",
    source: "journalReview",
    suggestedHours: 2,
    approvedHours: 4,
  });
  expect(updates[0]?.data.status).toBeUndefined();
  expect(credits.map((credit) => credit.submissionId)).toEqual(["mate"]);
  expect(published).toHaveLength(0);
});

test("a lead held for time paid another way does not keep the teammate waiting", async () => {
  const journalUrl = "https://github.com/example/lamp/blob/main/journal.md";
  extra = {
    lead: {
      projectId: "p1",
      createdAt: new Date("2026-10-01T00:00:00Z"),
      hackatimeWaived: true,
      measuredJournalSeconds: 8 * 3600,
      journalHours: null,
      journalUrl,
      countedShipIds: [],
    },
  };
  elsewhere = [
    {
      id: "other",
      projectId: "p2",
      title: "Lamp",
      createdAt: new Date("2026-09-01T00:00:00Z"),
      hackatimeWaived: true,
      journalHours: 6,
      ariApprovedHours: 6,
      journalUrl,
    },
  ];
  const result = await decideJournalReview("admin", "lead", approval as never);
  expect(result.ok).toBe(false);
  expect(updates[0]?.data.hoursHold).toMatchObject({
    kind: "otherSource",
    source: "journalReview",
    suggestedHours: 2,
  });
  expect(credits.map((credit) => credit.submissionId)).toEqual(["mate"]);
});
