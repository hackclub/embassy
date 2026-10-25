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
mock.module("@/lib/unified", () => ({
  isUnifiedEnabled: () => false,
  pushFinalSubmission: async () => ({ ok: false, error: "unavailable" }),
}));
mock.module("@/lib/ari", () => ({
  sendSubmissionToAri: async () => ({ ok: false, error: "unavailable" }),
  withdrawSubmissionFromAri: async () => {},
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
const transaction = mock(async (ops: unknown[]) => Promise.all(ops));

const db = {
  project: { findUnique: project, update: projectUpdate },
  projectMember: {
    findUnique: memberFindUnique,
    updateMany: memberUpdateMany,
    update: memberUpdate,
    delete: memberDelete,
  },
  submission: { findFirst: submissionFindFirst },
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
