import { beforeEach, describe, expect, it, mock } from "bun:test";

const findUnique = mock(async (): Promise<unknown> => null);
const sendReviewDm = mock(async () => ({ ok: true as const }));
const auditLogSafe = mock(async () => undefined);

mock.module("@/lib/prisma", () => ({
  prisma: { submission: { findUnique } },
}));
mock.module("@/lib/slack", () => ({
  isSlackEnabled: () => true,
  sendFraudReviewDm: mock(async () => ({ ok: true as const })),
  sendReviewDm,
  sendRevertDm: mock(async () => ({ ok: true as const })),
}));
mock.module("@/lib/audit", () => ({ auditLogSafe }));

const { notifyMakerOfReview } =
  await import("@/lib/services/review-notify.service");

function submission(user: Record<string, unknown>) {
  return {
    id: "sub_1",
    title: "Project",
    status: "ACCEPTED",
    ariDecision: null,
    reviewReason: null,
    ariApprovedHours: null,
    hackatimeHours: null,
    user: { slackId: "U1", ...user },
  };
}

describe("permanent rejection DM", () => {
  it("tells the maker the project cannot be reshipped", async () => {
    sendReviewDm.mockClear();
    findUnique.mockImplementation(async () => ({
      ...submission({ slackDmConsent: "ALLOWED" }),
      status: "REJECTED",
      project: { permanentlyRejectedAt: new Date() },
    }));
    await notifyMakerOfReview("sub_1");
    expect((sendReviewDm.mock.calls as unknown[][])[0]?.[0]).toMatchObject({ permanentlyRejected: true });
  });
});

describe("notifyMakerOfReview consent", () => {
  beforeEach(() => {
    findUnique.mockClear();
    sendReviewDm.mockClear();
  });

  it("sends when consent is allowed", async () => {
    findUnique.mockImplementation(async () =>
      submission({ slackDmConsent: "ALLOWED" }),
    );
    await notifyMakerOfReview("sub_1");
    expect(sendReviewDm).toHaveBeenCalled();
  });

  it("still sends when updates are turned off", async () => {
    findUnique.mockImplementation(async () =>
      submission({ slackDmConsent: "DENIED" }),
    );
    await notifyMakerOfReview("sub_1");
    expect(sendReviewDm).toHaveBeenCalled();
  });

  it("skips when the person is unreachable", async () => {
    findUnique.mockImplementation(async () =>
      submission({ slackDmConsent: "ALLOWED", slackUnreachableAt: new Date() }),
    );
    await notifyMakerOfReview("sub_1");
    expect(sendReviewDm).not.toHaveBeenCalled();
  });
});
