import { beforeEach, describe, expect, it, mock } from "bun:test";

const admin = mock(async () => ({ id: "admin-1", role: "ADMIN" }));
const realOrg = await import("@/lib/org");
mock.module("@/lib/org", () => ({ ...realOrg, getCurrentUserWithRole: admin }));
const realRateLimit = await import("@/lib/rate-limit");
mock.module("@/lib/rate-limit", () => ({
  ...realRateLimit,
  rateLimitIdentifier: async () => ({ allowed: true }),
}));
const audit = mock<(...args: unknown[]) => Promise<void>>(
  async () => undefined,
);
const realAudit = await import("@/lib/audit");
const realDoubleDip = await import("@/lib/double-dip");
mock.module("@/lib/audit", () => ({ ...realAudit, auditLog: audit }));
mock.module("@/lib/double-dip", () => ({
  ...realDoubleDip,
  findDoubleDip: async () => [],
}));
const sendSubmissionToReview = mock<
  (id: string) => Promise<{ ok: boolean; error?: string; ariId?: string }>
>(async () => ({ ok: false, error: "unavailable" }));
const reverseSubmissionCredits = mock(async () => undefined);
const removeFromUnified = mock<
  (id: string) => Promise<{ ok: boolean; removed: boolean; error?: string }>
>(async () => ({ ok: true, removed: true }));
const isUnifiedEnabled = mock(() => false);
const pushFinalSubmission = mock(
  async (): Promise<Record<string, unknown>> => ({
    ok: false,
    error: "unavailable",
  }),
);
mock.module("@/lib/unified", () => ({
  isUnifiedEnabled,
  pushFinalSubmission,
  removeFromUnified,
  PENDING_UNIFIED_WHERE: {},
}));
const withdrawSubmissionFromReview = mock<(id: string) => Promise<void>>(
  async () => undefined,
);
mock.module("@/lib/review", () => ({
  sendSubmissionToReview,
  withdrawSubmissionFromReview,
}));
const realAccounting = await import("@/lib/submission-accounting");
mock.module("@/lib/submission-accounting", () => ({
  ...realAccounting,
  lockSubmissionUser: async () => {},
  reverseSubmissionCredits,
}));
mock.module("next/navigation", () => ({
  redirect: () => {
    throw new Error("redirect");
  },
}));
mock.module("next/cache", () => ({ revalidatePath: () => {} }));

const project = mock<
  (
    args?: unknown,
  ) => Promise<{ id: string; title: string; userId: string } | null>
>(async () => ({ id: "p1", title: "Team App", userId: "u1" }));
const projectUpdate = mock<(args?: unknown) => Promise<unknown>>(
  async () => ({}),
);
const memberFindUnique = mock<
  (args?: {
    where: { projectId_userId: { userId: string } };
  }) => Promise<unknown | null>
>(async () => ({ id: "m2", role: "COLLABORATOR" }));
const memberUpdateMany = mock<(args?: unknown) => Promise<unknown>>(
  async () => ({}),
);
const memberUpdate = mock<(args?: unknown) => Promise<unknown>>(
  async () => ({}),
);
const memberDelete = mock<(args?: unknown) => Promise<unknown>>(
  async () => ({}),
);
const submissionFindFirst = mock<
  (args?: unknown) => Promise<{ id: string } | null>
>(async () => null);
const submissionFindMany = mock<
  (args?: unknown) => Promise<Array<Record<string, unknown>>>
>(async () => []);
const submissionFindUnique = mock<
  (args?: unknown) => Promise<Record<string, unknown> | null>
>(async () => ({
  id: "s1",
  title: "Team App",
  userId: "u1",
  status: "ACCEPTED",
  creditsAwarded: 50,
  projectId: "p1",
  unifiedAirtableRecordId: "rec123",
}));
const submissionUpdate = mock<(args?: unknown) => Promise<unknown>>(
  async () => ({}),
);
const submissionUpdateMany = mock<(args?: unknown) => Promise<unknown>>(
  async () => ({}),
);
const transaction = mock(async (opsOrCb: unknown) => {
  if (typeof opsOrCb === "function") {
    const tx = {
      submission: {
        findUnique: async () => ({
          id: "s1",
          userId: "u1",
          status: "ACCEPTED",
          creditsAwarded: 50,
          title: "Team App",
        }),
        update: submissionUpdate,
      },
      user: { update: async () => ({ creditsBalance: 0 }) },
      creditTransaction: { create: async () => ({}) },
    };
    return (opsOrCb as (tx: unknown) => Promise<unknown>)(tx);
  }
  return Promise.all(opsOrCb as unknown[]);
});

const db = {
  project: { findUnique: project, update: projectUpdate },
  projectMember: {
    findUnique: memberFindUnique,
    updateMany: memberUpdateMany,
    update: memberUpdate,
    delete: memberDelete,
  },
  submission: {
    findFirst: submissionFindFirst,
    findMany: submissionFindMany,
    findUnique: submissionFindUnique,
    update: submissionUpdate,
    updateMany: submissionUpdateMany,
  },
  $transaction: transaction,
};
mock.module("@/lib/prisma", () => ({ prisma: db }));

const actions = await import("./admin-projects");

function form(fields: Record<string, string>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
}

beforeEach(() => {
  memberFindUnique.mockImplementation(async () => ({
    id: "m2",
    role: "COLLABORATOR",
  }));
  memberUpdate.mockClear();
  memberUpdateMany.mockClear();
  memberDelete.mockClear();
  projectUpdate.mockClear();
  submissionFindFirst.mockClear();
  transaction.mockClear();
});

describe("adminRemoveMemberAction", () => {
  it("lets an admin remove a collaborator", async () => {
    const result = await actions.adminRemoveMemberAction(
      undefined,
      form({ projectId: "p1", userId: "u2" }),
    );
    expect(result!.ok).toBeDefined();
    expect(memberDelete).toHaveBeenCalledTimes(1);
  });

  it("blocks removing the owner", async () => {
    memberFindUnique.mockImplementation(async () => ({
      id: "m1",
      role: "OWNER",
    }));
    const result = await actions.adminRemoveMemberAction(
      undefined,
      form({ projectId: "p1", userId: "u1" }),
    );
    expect(result!.error).toMatch(/owner/);
    expect(memberDelete).not.toHaveBeenCalled();
  });

  it("blocks removing a member with an in-flight submission", async () => {
    submissionFindFirst.mockImplementation(async () => ({ id: "s1" }));
    const result = await actions.adminRemoveMemberAction(
      undefined,
      form({ projectId: "p1", userId: "u2" }),
    );
    expect(result!.error).toMatch(/in flight/);
    expect(memberDelete).not.toHaveBeenCalled();
  });

  it("rejects a missing member", async () => {
    memberFindUnique.mockImplementation(async () => null);
    const result = await actions.adminRemoveMemberAction(
      undefined,
      form({ projectId: "p1", userId: "nobody" }),
    );
    expect(result!.error).toBeDefined();
    expect(memberDelete).not.toHaveBeenCalled();
  });
});

describe("adminReassignOwnerAction", () => {
  it("flips the owner flag and the project owner id", async () => {
    const result = await actions.adminReassignOwnerAction(
      undefined,
      form({ projectId: "p1", userId: "u2" }),
    );
    expect(result!.ok).toBeDefined();
    expect(memberUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ role: "COLLABORATOR" }),
      }),
    );
    expect(memberUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ role: "OWNER" }),
      }),
    );
    expect(projectUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ userId: "u2" }),
      }),
    );
    expect(transaction).toHaveBeenCalled();
  });

  it("rejects a non-member", async () => {
    memberFindUnique.mockImplementation(async () => null);
    const result = await actions.adminReassignOwnerAction(
      undefined,
      form({ projectId: "p1", userId: "nobody" }),
    );
    expect(result!.error).toBeDefined();
    expect(transaction).not.toHaveBeenCalled();
  });

  it("is a no-op when the target already owns", async () => {
    memberFindUnique.mockImplementation(async () => ({
      id: "m2",
      role: "OWNER",
    }));
    const result = await actions.adminReassignOwnerAction(
      undefined,
      form({ projectId: "p1", userId: "u2" }),
    );
    expect(result!.error).toMatch(/already the owner/);
    expect(transaction).not.toHaveBeenCalled();
  });
});

describe("revertSubmissionToAriAction", () => {
  beforeEach(() => {
    submissionFindUnique.mockClear();
    submissionUpdate.mockClear();
    transaction.mockClear();
    sendSubmissionToReview.mockClear();
    reverseSubmissionCredits.mockClear();
    removeFromUnified.mockClear();
    sendSubmissionToReview.mockImplementation(async () => ({
      ok: false,
      error: "unavailable",
    }));
    removeFromUnified.mockImplementation(async () => ({
      ok: true,
      removed: true,
    }));
  });

  it("reverts an approved submission to SUBMITTED and reverses credits", async () => {
    sendSubmissionToReview.mockImplementation(async () => ({
      ok: true,
      ariId: "ari-9",
    }));
    const result = await actions.revertSubmissionToAriAction(
      undefined,
      form({
        submissionId: "s1",
        reason: "Noah: missed the second review pass.",
        reverseCredits: "1",
      }),
    );
    expect(result!.ok).toBeDefined();
    const update = submissionUpdate.mock.calls[0]?.[0] as {
      data: Record<string, unknown>;
    };
    expect(update.data.status).toBe("SUBMITTED");
    expect(update.data.creditsAwarded).toBeNull();
    expect(update.data.ariSubmissionId).toBeNull();
    expect(reverseSubmissionCredits).toHaveBeenCalled();
    expect(sendSubmissionToReview).toHaveBeenCalledWith("s1");
  });

  it("skips the credit reversal when the admin already handled credits", async () => {
    sendSubmissionToReview.mockImplementation(async () => ({
      ok: true,
      ariId: "ari-9",
    }));
    const result = await actions.revertSubmissionToAriAction(
      undefined,
      form({ submissionId: "s1", reason: "Noah: missed the second review pass." }),
    );
    expect(result!.ok).toBeDefined();
    expect(reverseSubmissionCredits).not.toHaveBeenCalled();
  });

  it("removes the Unified record when asked and one exists", async () => {
    sendSubmissionToReview.mockImplementation(async () => ({
      ok: true,
      ariId: "ari-9",
    }));
    const result = await actions.revertSubmissionToAriAction(
      undefined,
      form({
        submissionId: "s1",
        reason: "Noah: missed the second review pass.",
        removeUnified: "1",
      }),
    );
    expect(result!.ok).toMatch(/Unified\/Airtable record was removed/);
    expect(removeFromUnified).toHaveBeenCalledWith("s1");
  });

  it("leaves the Unified record alone when not asked to remove it", async () => {
    sendSubmissionToReview.mockImplementation(async () => ({
      ok: true,
      ariId: "ari-9",
    }));
    const result = await actions.revertSubmissionToAriAction(
      undefined,
      form({ submissionId: "s1", reason: "Noah: missed the second review pass." }),
    );
    expect(result!.ok).toBeDefined();
    expect(removeFromUnified).not.toHaveBeenCalled();
  });

  it("still reverts when the re-send to Ari fails", async () => {
    const result = await actions.revertSubmissionToAriAction(
      undefined,
      form({ submissionId: "s1", reason: "Noah: missed the second review pass." }),
    );
    expect(result!.error).toMatch(/re-send to Ari failed/);
    expect(submissionUpdate).toHaveBeenCalled();
  });

  it("sends the approved teammates on the same ship back with it", async () => {
    sendSubmissionToReview.mockImplementation(async () => ({
      ok: true,
      ariId: "ari-9",
    }));
    submissionFindMany.mockImplementationOnce(async () => [
      {
        id: "s2",
        title: "Team App",
        userId: "u2",
        status: "ACCEPTED",
        creditsAwarded: 20,
        projectId: "p1",
        unifiedAirtableRecordId: null,
        teamLeadSubmissionId: "s1",
      },
      {
        id: "s3",
        title: "Team App",
        userId: "u3",
        status: "REJECTED",
        creditsAwarded: null,
        projectId: "p1",
        unifiedAirtableRecordId: null,
        teamLeadSubmissionId: "s1",
      },
    ]);
    audit.mockClear();
    const result = await actions.revertSubmissionToAriAction(
      undefined,
      form({
        submissionId: "s1",
        reason: "Noah: missed the second review pass.",
        reverseCredits: "1",
      }),
    );
    expect(result!.ok).toMatch(/1 teammate submission on the same ship/);
    expect(submissionUpdate).toHaveBeenCalledTimes(2);
    expect(reverseSubmissionCredits).toHaveBeenCalledTimes(2);
    expect(sendSubmissionToReview).toHaveBeenCalledTimes(1);
    expect(audit.mock.calls.map((call) => (call[0] as { entityId: string }).entityId)).toEqual([
      "s1",
      "s2",
    ]);
  });

  it("refuses a submission that is not approved", async () => {
    submissionFindUnique.mockImplementation(async () => ({
      id: "s1",
      title: "Team App",
      userId: "u1",
      status: "REJECTED",
      creditsAwarded: null,
      projectId: "p1",
    }));
    const result = await actions.revertSubmissionToAriAction(
      undefined,
      form({ submissionId: "s1", reason: "Noah: missed the second review pass." }),
    );
    expect(result!.error).toMatch(/approved/);
    expect(submissionUpdate).not.toHaveBeenCalled();
  });

  it("rejects a missing reason", async () => {
    const result = await actions.revertSubmissionToAriAction(
      undefined,
      form({ submissionId: "s1", reason: "short" }),
    );
    expect(result!.error).toBeDefined();
    expect(submissionUpdate).not.toHaveBeenCalled();
  });
});

describe("setSubmissionStatusAction", () => {
  const teammate = {
    id: "s2",
    title: "Team App",
    userId: "u2",
    status: "SUBMITTED",
    creditsAwarded: null,
    projectId: "p1",
    unifiedAirtableRecordId: null,
    teamLeadSubmissionId: "s1",
  };

  beforeEach(() => {
    submissionUpdate.mockClear();
    audit.mockClear();
    submissionFindUnique.mockImplementation(async () => ({
      id: "s1",
      title: "Team App",
      userId: "u1",
      status: "SUBMITTED",
      creditsAwarded: null,
      projectId: "p1",
      unifiedAirtableRecordId: null,
      teamLeadSubmissionId: null,
    }));
  });

  const reject = (submissionId: string) =>
    actions.setSubmissionStatusAction(
      undefined,
      form({
        submissionId,
        status: "REJECTED",
        reason: "The demo link is dead, fix it and reship.",
      }),
    );

  it("rejects every teammate on the same ship", async () => {
    submissionFindMany.mockImplementationOnce(async () => [teammate]);
    const result = await reject("s1");
    expect(result!.ok).toMatch(/1 teammate submission on the same ship/);
    const updated = submissionUpdate.mock.calls.map(
      (call) => (call[0] as { where: { id: string } }).where.id,
    );
    expect(updated).toEqual(["s1", "s2"]);
  });

  it("reaches a teammate stranded behind a lead that already moved", async () => {
    submissionFindUnique.mockImplementation(async () => ({
      id: "s1",
      title: "Team App",
      userId: "u1",
      status: "REJECTED",
      creditsAwarded: null,
      projectId: "p1",
      unifiedAirtableRecordId: null,
      teamLeadSubmissionId: null,
    }));
    submissionFindMany.mockImplementationOnce(async () => [teammate]);
    const result = await reject("s1");
    expect(result!.ok).toBeDefined();
    expect(submissionUpdate).toHaveBeenCalledTimes(1);
    expect(
      (submissionUpdate.mock.calls[0]?.[0] as { where: { id: string } }).where.id,
    ).toBe("s2");
  });

  it("leaves a teammate who was already paid alone", async () => {
    submissionFindMany.mockImplementationOnce(async () => [
      { ...teammate, status: "ACCEPTED", creditsAwarded: 20 },
    ]);
    const result = await reject("s1");
    expect(result!.ok).toBeDefined();
    expect(submissionUpdate).toHaveBeenCalledTimes(1);
  });
});

describe("sendProjectAsTeamAction", () => {
  const separateShips = [
    {
      id: "s2",
      userId: "u2",
      teamLeadSubmissionId: null,
      ariSubmissionId: "ari-2",
      ariPhase: "review",
    },
    {
      id: "s1",
      userId: "u1",
      teamLeadSubmissionId: null,
      ariSubmissionId: "ari-1",
      ariPhase: "review",
    },
  ];

  beforeEach(() => {
    submissionUpdate.mockClear();
    submissionUpdateMany.mockClear();
    sendSubmissionToReview.mockClear();
    withdrawSubmissionFromReview.mockClear();
    audit.mockClear();
    sendSubmissionToReview.mockImplementation(async () => ({
      ok: true,
      ariId: "ari-9",
    }));
  });

  it("joins separate ships behind the owner and sends the lead once", async () => {
    submissionFindMany.mockImplementationOnce(async () => separateShips);
    const result = await actions.sendProjectAsTeamAction(
      undefined,
      form({ projectId: "p1" }),
    );
    expect(result!.ok).toMatch(/one team of 2/);
    const linked = submissionUpdateMany.mock.calls[1]?.[0] as {
      where: { id: { in: string[] } };
      data: Record<string, unknown>;
    };
    expect(linked.where.id.in).toEqual(["s2"]);
    expect(linked.data.teamLeadSubmissionId).toBe("s1");
    expect(linked.data.ariSubmissionId).toBeNull();
    expect(withdrawSubmissionFromReview.mock.calls.map((call) => call[0])).toEqual(["s2"]);
    expect(sendSubmissionToReview.mock.calls.map((call) => call[0])).toEqual(["s1"]);
  });

  it("refuses when fewer than two submissions are awaiting review", async () => {
    submissionFindMany.mockImplementationOnce(async () => [separateShips[0]!]);
    const result = await actions.sendProjectAsTeamAction(
      undefined,
      form({ projectId: "p1" }),
    );
    expect(result!.error).toMatch(/at least two members/);
    expect(submissionUpdateMany).not.toHaveBeenCalled();
    expect(sendSubmissionToReview).not.toHaveBeenCalled();
  });

  it("reports an earlier review that Ari would not release", async () => {
    submissionFindMany.mockImplementationOnce(async () => separateShips);
    withdrawSubmissionFromReview.mockImplementationOnce(async () => {
      throw new Error("ari down");
    });
    const result = await actions.sendProjectAsTeamAction(
      undefined,
      form({ projectId: "p1" }),
    );
    expect(result!.error).toMatch(/could not be withdrawn/);
    expect(sendSubmissionToReview).toHaveBeenCalledTimes(1);
  });
});

describe("pushPendingUnifiedBatchAction", () => {
  beforeEach(() => {
    isUnifiedEnabled.mockImplementation(() => true);
    pushFinalSubmission.mockClear();
    submissionFindMany.mockClear();
    audit.mockClear();
  });

  it("pushes the batch and reports failures without stopping", async () => {
    submissionFindMany.mockImplementation(async () => [
      {
        id: "s1",
        title: "One",
        status: "ACCEPTED",
        projectId: "p1",
        unifiedAirtableRecordId: null,
      },
      {
        id: "s2",
        title: "Two",
        status: "ACCEPTED",
        projectId: "p2",
        unifiedAirtableRecordId: null,
      },
    ]);
    pushFinalSubmission
      .mockImplementationOnce(async () => ({
        ok: true,
        recordId: "rec1",
        updated: false,
      }))
      .mockImplementationOnce(async () => ({ ok: false, error: "broken" }));

    const result = await actions.pushPendingUnifiedBatchAction(null);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.pushed).toBe(1);
    expect(result.failed).toBe(1);
    expect(result.failures).toEqual([
      { id: "s2", title: "Two", error: "broken" },
    ]);
    expect(result.nextCursor).toBe("s2");
    expect(result.hasMore).toBe(false);
    expect(pushFinalSubmission).toHaveBeenCalledTimes(2);
    expect(audit).toHaveBeenCalledTimes(2);
  });

  it("refuses the batch when Unified is not configured", async () => {
    isUnifiedEnabled.mockImplementation(() => false);

    const result = await actions.pushPendingUnifiedBatchAction(null);

    expect(result.ok).toBe(false);
    expect(pushFinalSubmission).not.toHaveBeenCalled();
    expect(submissionFindMany).not.toHaveBeenCalled();
  });
});

describe("permanent rejection", () => {
  const projectRow = (permanentlyRejectedAt: Date | null) =>
    ({
      id: "p1",
      title: "Team App",
      userId: "u1",
      permanentlyRejectedAt,
      permanentlyRejectedReason: permanentlyRejectedAt ? "No new work." : null,
    }) as { id: string; title: string; userId: string };

  beforeEach(() => {
    admin.mockImplementation(async () => ({ id: "admin-1", role: "ADMIN" }));
    project.mockImplementation(async () => projectRow(null));
    projectUpdate.mockClear();
    submissionUpdate.mockClear();
    submissionFindMany.mockImplementation(async () => []);
    withdrawSubmissionFromReview.mockClear();
    withdrawSubmissionFromReview.mockImplementation(async () => undefined);
    audit.mockClear();
  });

  const reject = (reason: string) =>
    actions.permanentlyRejectProjectAction(undefined, form({ id: "p1", reason }));

  it("needs a reason the maker can read", async () => {
    const result = await reject("   ");
    expect(result?.error).toBeTruthy();
    expect(projectUpdate).not.toHaveBeenCalled();
  });

  it("is refused below admin", async () => {
    admin.mockImplementation(async () => ({ id: "rev-1", role: "REVIEWER" }));
    const result = await reject("No new work since the last ship.");
    expect(result?.error).toBeTruthy();
    expect(projectUpdate).not.toHaveBeenCalled();
  });

  it("locks the project and closes ships still waiting", async () => {
    submissionFindMany.mockImplementation(async () => [
      { id: "s2", status: "SUBMITTED", ariSubmissionId: "ari-2" },
      { id: "s3", status: "FRAUD_REVIEW", ariSubmissionId: null },
    ]);
    const result = await reject("No new work since the last ship.");
    expect(result?.ok).toContain("Closed 2 waiting submissions");
    expect(projectUpdate.mock.calls[0]?.[0]).toMatchObject({
      where: { id: "p1" },
      data: { permanentlyRejectedReason: "No new work since the last ship." },
    });
    expect(submissionFindMany.mock.calls[0]?.[0]).toMatchObject({
      where: { projectId: "p1", creditsAwarded: null },
    });
    expect(submissionUpdate.mock.calls.map((call) => call[0])).toMatchObject([
      { where: { id: "s2" }, data: { status: "REJECTED", reviewedById: "admin-1" } },
      { where: { id: "s3" }, data: { status: "REJECTED" } },
    ]);
    expect(withdrawSubmissionFromReview.mock.calls).toEqual([["s2"]]);
    expect(audit.mock.calls[0]?.[0]).toMatchObject({
      action: "PROJECT_PERMANENTLY_REJECTED",
    });
  });

  it("still locks the project when ari cannot be reached", async () => {
    submissionFindMany.mockImplementation(async () => [
      { id: "s2", status: "SUBMITTED", ariSubmissionId: "ari-2" },
    ]);
    withdrawSubmissionFromReview.mockImplementation(async () => {
      throw new Error("ari down");
    });
    const result = await reject("No new work since the last ship.");
    expect(result?.error).toContain("could not be withdrawn");
    expect(projectUpdate).toHaveBeenCalledTimes(1);
  });

  it("cannot be applied twice", async () => {
    project.mockImplementation(async () => projectRow(new Date()));
    const result = await reject("No new work since the last ship.");
    expect(result?.error).toContain("already permanently rejected");
    expect(projectUpdate).not.toHaveBeenCalled();
  });

  it("can be lifted, which clears the reason", async () => {
    project.mockImplementation(async () => projectRow(new Date()));
    const result = await actions.liftPermanentRejectionAction(
      undefined,
      form({ id: "p1" }),
    );
    expect(result?.ok).toContain("Lifted");
    expect(projectUpdate.mock.calls[0]?.[0]).toMatchObject({
      data: { permanentlyRejectedAt: null, permanentlyRejectedReason: null },
    });
    expect(audit.mock.calls[0]?.[0]).toMatchObject({
      action: "PROJECT_PERMANENT_REJECTION_LIFTED",
    });
  });

  it("has nothing to lift on a project that was never rejected", async () => {
    const result = await actions.liftPermanentRejectionAction(
      undefined,
      form({ id: "p1" }),
    );
    expect(result?.error).toContain("not permanently rejected");
    expect(projectUpdate).not.toHaveBeenCalled();
  });
});
