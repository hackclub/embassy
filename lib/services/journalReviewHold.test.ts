import { beforeEach, describe, expect, mock, test } from "bun:test";

type Row = Record<string, unknown>;

const heldUsers = new Set<string>();
const credits: Array<{ userId: string; submissionId: string }> = [];
const audits: Array<{ action: string; entityId: string }> = [];
const updates: Array<{ id: string; data: Row }> = [];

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
        findUnique: async ({ where }: { where: { id: string } }) => rows[where.id],
        update: async ({ where, data }: { where: { id: string }; data: Row }) => {
          updates.push({ id: where.id, data });
          return data;
        },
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
