import { beforeEach, describe, expect, mock, test } from "bun:test";
import { Prisma } from "@/generated/prisma/client";

type Row = Record<string, unknown>;

const bannedUsers = new Set<string>();
let projectFlaggedAt: Date | null;
const heldAudits: Row[] = [];
const updates: Row[] = [];
const credits: Row[] = [];

const tx = {
  user: {
    findUnique: async ({ where }: { where: { id: string } }) => ({
      bannedAt: bannedUsers.has(where.id) ? new Date() : null,
    }),
  },
  project: {
    findUnique: async () => ({
      permanentlyRejectedAt: null,
      flaggedAt: projectFlaggedAt,
    }),
  },
  auditLog: {
    findFirst: async ({ where }: { where: { entityId: string; afterValue: { equals: string } } }) =>
      heldAudits.find(
        (audit) =>
          audit.entityId === where.entityId &&
          (audit.afterValue as Row).shipId === where.afterValue.equals,
      ) ?? null,
  },
  journalEntry: { findMany: async () => [] },
  submission: {
    findMany: async () => [],
    update: async ({ data }: { data: Row }) => {
      updates.push(data);
      return data;
    },
  },
  appSetting: { findUnique: async () => null },
};

mock.module("@/lib/prisma", () => ({ prisma: {} }));
mock.module("@/lib/appSettings", () => ({
  getZineBonusEnabled: async () => false,
}));
mock.module("@/lib/services/credits.service", () => ({
  addCredits: async (input: Row) => {
    credits.push(input);
  },
}));

const { applyApproved } = await import("./approved");

const submission = {
  id: "s1",
  userId: "maker",
  projectId: "p1",
  title: "Fixture",
  status: "SUBMITTED",
  creditsAwarded: null,
  hackatimeWaived: true,
  hackatimeHours: 2,
  aiProject: false,
  ariSubmissionId: "ari-1",
};

const teammateRow = { ...submission, id: "s2", userId: "mate" };

function approval(sequence?: number, justification: Row | null = null) {
  return {
    event: "review.approved",
    id: "ari-1",
    external_id: "s1",
    ...(sequence === undefined ? {} : { sequence }),
    collaborators: [],
    review: {
      approved_hours: 2,
      note_to_maker: "nice",
      fields: {},
      justification,
    },
  };
}

const context = {
  source: {},
  label: "Ari",
  log: { warn: () => {}, error: () => {}, info: () => {} },
  delivered: { deliveryId: "delivery-1" },
  sync: {},
  teammate: null,
};

function run(sequence?: number, row: Row = submission, justification: Row | null = null) {
  return applyApproved(
    tx as never,
    approval(sequence, justification) as never,
    row as never,
    context as never,
  );
}

function recordHeld(audit: { id: string; afterValue: Row } | null) {
  if (audit) heldAudits.push({ entityId: audit.id, afterValue: audit.afterValue });
}

beforeEach(() => {
  bannedUsers.clear();
  projectFlaggedAt = null;
  heldAudits.length = 0;
  updates.length = 0;
  credits.length = 0;
});

describe("approval webhook for held makers", () => {
  test("a banned maker's approval is held: status untouched, nothing paid, one audit", async () => {
    bannedUsers.add("maker");
    const audit = await run(4);
    expect(audit?.action).toBe("SUBMISSION_APPROVAL_HELD");
    expect(audit?.afterValue).toMatchObject({
      shipId: "ari-1",
      sequence: 4,
      deliveryId: "delivery-1",
    });
    expect(String(audit?.afterValue.reason)).toContain("banned");
    expect(updates).toHaveLength(0);
    expect(credits).toHaveLength(0);
  });

  test("a flagged project's approval is held the same way", async () => {
    projectFlaggedAt = new Date();
    const audit = await run(1);
    expect(audit?.action).toBe("SUBMISSION_APPROVAL_HELD");
    expect(String(audit?.afterValue.reason)).toContain("flagged");
    expect(updates).toHaveLength(0);
    expect(credits).toHaveLength(0);
  });

  test("a sequence-less resend of a held ship writes no second audit", async () => {
    bannedUsers.add("maker");
    recordHeld(await run(4));
    expect(await run()).toBeNull();
    expect(updates).toHaveLength(0);
    expect(credits).toHaveLength(0);
  });

  test("a held ship with no sequence at all is audited once", async () => {
    projectFlaggedAt = new Date();
    recordHeld(await run());
    expect(heldAudits).toHaveLength(1);
    expect(await run()).toBeNull();
  });

  test("a later decision after the ban is lifted applies normally", async () => {
    bannedUsers.add("maker");
    recordHeld(await run(4));
    bannedUsers.clear();
    const audit = await run(5);
    expect(audit?.action).toBe("SUBMISSION_ACCEPTED");
    expect(updates[0]).toMatchObject({ status: "ACCEPTED" });
    expect(credits).toHaveLength(1);
  });

  test("a banned teammate is held on their own row while the lead still pays", async () => {
    bannedUsers.add("mate");
    const lead = await run(2);
    const mate = await run(2, teammateRow);
    expect(lead?.action).toBe("SUBMISSION_ACCEPTED");
    expect(mate?.action).toBe("SUBMISSION_APPROVAL_HELD");
    expect(mate?.id).toBe("s2");
    expect(credits).toHaveLength(1);
    expect(credits[0]).toMatchObject({ userId: "maker" });
  });

  test("a normal approval still pays", async () => {
    const audit = await run(1);
    expect(audit?.action).toBe("SUBMISSION_ACCEPTED");
    expect(updates[0]).toMatchObject({ status: "ACCEPTED" });
    expect(credits).toHaveLength(1);
  });
});

describe("approval webhook justification fields", () => {
  test("stores the new justification fields from the wire", async () => {
    await run(1, submission, {
      hours_justification: "T2: fits the journal\nT3: agreed",
      duplicate_justification: "team project",
      age_justification: "maker is 19",
      lapse_links: "https://lapse.example.test/a\nhttps://lapse.example.test/b",
      fraud: {
        outcome: "passed",
        trust_score: 8,
        note: "clean",
        credited_hours: 2,
        claimed_hours: 3,
      },
    });
    expect(updates[0]).toMatchObject({
      status: "ACCEPTED",
      ariHoursJustification: "T2: fits the journal\nT3: agreed",
      ariDuplicateJustification: "team project",
      ariAgeJustification: "maker is 19",
      ariLapseLinks: "https://lapse.example.test/a\nhttps://lapse.example.test/b",
      ariFraudOutcome: "passed",
      ariFraudReviewTrustScore: 8,
      ariFraudNote: "clean",
      ariFraudCreditedHours: 2,
      ariFraudClaimedHours: 3,
    });
  });

  test("stores the entries the reviewer lowered, and clears them on the next approval", async () => {
    const cut = { index: 0, claimed_seconds: 7200, credited_seconds: 3600, reason: "Too long." };
    const event = {
      ...approval(1),
      stages: [{ stage: "t2", hours: { journal_entries: [cut] } }, { stage: "t3" }],
    };
    await applyApproved(tx as never, event as never, submission as never, context as never);
    expect(updates[0]).toMatchObject({
      status: "ACCEPTED",
      journalEvidence: {
        cuts: [{ index: 0, claimedSeconds: 7200, creditedSeconds: 3600, reason: "Too long." }],
      },
    });
    await run(2);
    expect(updates[1]?.journalEvidence).toBe(Prisma.DbNull);
  });

  test("an old payload without the fields still applies and sets none of them", async () => {
    const audit = await run(1, submission, { technical_features: "a BVH" });
    expect(audit?.action).toBe("SUBMISSION_ACCEPTED");
    const written = Object.keys(updates[0] ?? {});
    expect(written).toContain("ariTechnicalFeatures");
    for (const key of [
      "ariHoursJustification",
      "ariDuplicateJustification",
      "ariAgeJustification",
      "ariLapseLinks",
      "ariFraudOutcome",
      "ariFraudReviewTrustScore",
      "ariFraudNote",
    ]) {
      expect(written).not.toContain(key);
    }
  });
});
