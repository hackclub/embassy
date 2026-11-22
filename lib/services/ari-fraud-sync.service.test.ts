import { beforeEach, describe, expect, mock, test } from "bun:test";

type Row = Record<string, unknown>;

let existing: Row | null = null;
let freshQueue: (Row | null)[] = [];
let mates: Row[] = [];

const findUnique = mock(async (): Promise<Row | null> => existing);
const auditLog = mock(async (params: Row, tx?: unknown) => ({ params, tx }));
const lockUser = mock(async () => undefined);
const txFindUnique = mock(async (): Promise<Row | null> => freshQueue.shift() ?? null);
const txFindMany = mock(
  async (args: {
    where: { id: { not: string }; status: string; creditsAwarded: unknown };
  }): Promise<Row[]> =>
    mates.filter(
      (mate) =>
        mate.id !== args.where.id.not &&
        mate.status === args.where.status &&
        mate.creditsAwarded == null,
    ),
);
const txUpdate = mock(async (args: { where: { id: string }; data: Row }) => args.where.id);
const transaction = mock(async (fn: (tx: unknown) => Promise<unknown>) => fn(tx));

const tx = {
  submission: { findUnique: txFindUnique, findMany: txFindMany, update: txUpdate },
};

mock.module("@/lib/prisma", () => ({
  prisma: { submission: { findUnique }, $transaction: transaction },
}));
mock.module("@/lib/audit", () => ({ auditLog }));
mock.module("@/lib/base-url", () => ({ getBaseUrl: () => "https://embassy.test" }));
mock.module("@/lib/submission-accounting", () => ({ lockSubmissionUser: lockUser }));

const { markFraudReviewFromAri, shouldMarkFraudReview } =
  await import("./ari-fraud-sync.service");

function setUp(overrides: {
  existing?: Row;
  fresh?: Row;
  locked?: Row;
  mates?: Row[];
} = {}) {
  existing = {
    id: "lead-1",
    userId: "user-1",
    status: "SUBMITTED",
    creditsAwarded: null,
    title: "Lead submission",
    teamLeadSubmissionId: null,
    project: { title: "Project" },
    ...overrides.existing,
  };
  freshQueue = [
    {
      userId: "user-1",
      status: "SUBMITTED",
      creditsAwarded: null,
      ...overrides.fresh,
    },
    {
      status: "SUBMITTED",
      creditsAwarded: null,
      ...overrides.locked,
    },
  ];
  mates = overrides.mates ?? [
    {
      id: "mate-1",
      status: "SUBMITTED",
      title: "Mate submission",
      project: { title: "Project" },
    },
  ];
}

beforeEach(() => {
  setUp();
  findUnique.mockClear();
  auditLog.mockClear();
  lockUser.mockClear();
  txFindUnique.mockClear();
  txFindMany.mockClear();
  txUpdate.mockClear();
  transaction.mockClear();
});

describe("shouldMarkFraudReview", () => {
  test("matches only an uncredited submission awaiting review held in Ari fraud review", () => {
    expect(shouldMarkFraudReview("fraud_review", "SUBMITTED", null)).toBe(true);
    expect(shouldMarkFraudReview("review", "SUBMITTED", null)).toBe(false);
    expect(shouldMarkFraudReview("fraud_review", "FRAUD_REVIEW", null)).toBe(false);
    expect(shouldMarkFraudReview("fraud_review", "SUBMITTED", 10)).toBe(false);
    expect(shouldMarkFraudReview(null, "SUBMITTED", null)).toBe(false);
  });
});

describe("markFraudReviewFromAri", () => {
  test("marks the lead and open teammates, auditing each with the ari actor", async () => {
    const updated = await markFraudReviewFromAri("lead-1");

    expect(updated).toEqual(["lead-1", "mate-1"]);
    expect(lockUser).toHaveBeenCalledTimes(1);
    expect(txUpdate).toHaveBeenCalledTimes(2);

    const leadUpdate = txUpdate.mock.calls[0]?.[0];
    expect(leadUpdate?.where.id).toBe("lead-1");
    expect(leadUpdate?.data).toMatchObject({
      status: "FRAUD_REVIEW",
      reviewedById: null,
      ariPhase: "fraud_review",
    });
    expect(leadUpdate?.data.reviewReason).toContain("fraud review");
    expect(leadUpdate?.data.reviewReason).toContain("https://embassy.test/me/shop");

    const audits = auditLog.mock.calls.map(([params]) => params);
    expect(audits).toHaveLength(2);
    expect(audits[0]).toMatchObject({
      action: "SUBMISSION_FRAUD_REVIEW",
      actor: "ari",
      actorType: "SYSTEM",
      beforeValue: { status: "SUBMITTED" },
    });
    expect(audits[0]?.afterValue).toMatchObject({
      status: "FRAUD_REVIEW",
      ariPhase: "fraud_review",
    });
    expect(audits[0]?.afterValue).not.toHaveProperty("teamShipOf");
    expect(audits[1]?.afterValue).toMatchObject({ teamShipOf: "lead-1" });
  });

  test("does nothing when the submission is already in fraud review", async () => {
    setUp({ existing: { status: "FRAUD_REVIEW" } });
    expect(await markFraudReviewFromAri("lead-1")).toEqual([]);
    expect(transaction).not.toHaveBeenCalled();
    expect(auditLog).not.toHaveBeenCalled();
  });

  test("does nothing when credits were already awarded", async () => {
    setUp({ existing: { creditsAwarded: 10 } });
    expect(await markFraudReviewFromAri("lead-1")).toEqual([]);
    expect(transaction).not.toHaveBeenCalled();
  });

  test("skips teammates that are no longer awaiting review", async () => {
    setUp({
      mates: [{ id: "mate-1", status: "FRAUD_REVIEW", title: "Mate", project: null }],
    });
    expect(await markFraudReviewFromAri("lead-1")).toEqual(["lead-1"]);
    expect(txUpdate).toHaveBeenCalledTimes(1);
    expect(auditLog).toHaveBeenCalledTimes(1);
  });

  test("leaves the row alone when a concurrent change moved it out of the awaiting set", async () => {
    setUp({ locked: { status: "ACCEPTED" } });
    expect(await markFraudReviewFromAri("lead-1")).toEqual([]);
    expect(txUpdate).not.toHaveBeenCalled();
    expect(auditLog).not.toHaveBeenCalled();
  });
});
