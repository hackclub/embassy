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
mock.module("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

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
