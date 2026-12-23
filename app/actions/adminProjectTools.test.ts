import { beforeEach, describe, expect, it, mock } from "bun:test";

const currentUser = mock<() => Promise<{ id: string; role: string } | null>>(
  async () => ({ id: "admin-1", role: "ADMIN" }),
);
const realOrg = await import("@/lib/org");
mock.module("@/lib/org", () => ({
  ...realOrg,
  getCurrentUserWithRole: currentUser,
}));
const realRateLimit = await import("@/lib/rate-limit");
mock.module("@/lib/rate-limit", () => ({
  ...realRateLimit,
  rateLimitIdentifier: async () => ({ allowed: true }),
}));
const audit = mock<(...args: unknown[]) => Promise<void>>(
  async () => undefined,
);
const realAudit = await import("@/lib/audit");
mock.module("@/lib/audit", () => ({ ...realAudit, auditLog: audit }));
const findDoubleDip = mock<
  () => Promise<Array<{ ysws: string | null; matchedOn: string }>>
>(async () => []);
const realDoubleDip = await import("@/lib/double-dip");
mock.module("@/lib/double-dip", () => ({ ...realDoubleDip, findDoubleDip }));
const sendSubmissionToReview = mock<
  (id: string) => Promise<{ ok: boolean; error?: string; ariId?: string }>
>(async () => ({ ok: true, ariId: "ari-9" }));
const withdrawSubmissionFromReview = mock<(id: string) => Promise<void>>(
  async () => undefined,
);
mock.module("@/lib/review", () => ({
  sendSubmissionToReview,
  withdrawSubmissionFromReview,
}));
const realUnified = await import("@/lib/unified");
mock.module("@/lib/unified", () => ({
  ...realUnified,
  isUnifiedEnabled: () => false,
}));
mock.module("next/cache", () => ({
  revalidatePath: () => {},
  revalidateTag: () => {},
}));

const projectFindUnique = mock<
  (args?: unknown) => Promise<Record<string, unknown> | null>
>(async () => ({
  id: "p1",
  title: "Team App",
  userId: "u1",
  githubUrl: "https://github.com/a/b",
  demoUrl: null,
}));
const projectUpdate = mock<(args?: unknown) => Promise<unknown>>(
  async () => ({}),
);
const memberFindUnique = mock<(args?: unknown) => Promise<unknown | null>>(
  async () => ({ role: "COLLABORATOR" }),
);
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
const submissionUpdate = mock<(args?: unknown) => Promise<unknown>>(
  async () => ({}),
);
const submissionUpdateMany = mock<(args?: unknown) => Promise<unknown>>(
  async () => ({}),
);
const claimDeleteMany = mock<(args?: unknown) => Promise<unknown>>(
  async () => ({ count: 0 }),
);
const transaction = mock(async (operations: unknown) =>
  typeof operations === "function"
    ? (operations as (tx: unknown) => unknown)(txClient())
    : Promise.all(operations as unknown[]),
);

const txClient = () => prismaClient;
const prismaClient = {
  project: { findUnique: projectFindUnique, update: projectUpdate },
  projectMember: {
    findUnique: memberFindUnique,
    updateMany: memberUpdateMany,
    update: memberUpdate,
    delete: memberDelete,
  },
  submission: {
    findFirst: submissionFindFirst,
    findMany: submissionFindMany,
    update: submissionUpdate,
    updateMany: submissionUpdateMany,
  },
  projectHackatimeClaim: {
    findMany: async () => [{ name: "alpha" }],
    deleteMany: claimDeleteMany,
  },
  $queryRaw: async () => [],
  $transaction: transaction,
};
mock.module("@/lib/prisma", () => ({ prisma: prismaClient }));

const tools = await import("./adminProjectTools");
const projects = await import("./admin-projects");

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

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
  currentUser.mockImplementation(async () => ({
    id: "admin-1",
    role: "ADMIN",
  }));
  memberFindUnique.mockImplementation(async () => ({ role: "COLLABORATOR" }));
  submissionFindFirst.mockImplementation(async () => null);
  sendSubmissionToReview.mockImplementation(async () => ({
    ok: true,
    ariId: "ari-9",
  }));
  for (const fn of [
    audit,
    findDoubleDip,
    sendSubmissionToReview,
    withdrawSubmissionFromReview,
    projectUpdate,
    claimDeleteMany,
    memberUpdateMany,
    memberUpdate,
    memberDelete,
    submissionUpdate,
    submissionUpdateMany,
    transaction,
  ]) {
    fn.mockClear();
  }
});

describe("authorization", () => {
  const calls = {
    recheckDoubleDipAction: () =>
      projects.recheckDoubleDipAction(undefined, form({ id: "p1" })),
    sendProjectAsTeamAction: () =>
      tools.sendProjectAsTeamAction(undefined, form({ projectId: "p1" })),
    adminRemoveMemberAction: () =>
      tools.adminRemoveMemberAction(
        undefined,
        form({ projectId: "p1", userId: "u2" }),
      ),
    adminReassignOwnerAction: () =>
      tools.adminReassignOwnerAction(
        undefined,
        form({ projectId: "p1", userId: "u2" }),
      ),
  };

  for (const [name, call] of Object.entries(calls)) {
    it(`${name} refuses a participant`, async () => {
      currentUser.mockImplementation(async () => ({
        id: "user-1",
        role: "USER",
      }));
      const result = await call();
      expect(result!.error).toMatch(/Admins and superadmins/);
      expect(audit).not.toHaveBeenCalled();
      expect(transaction).not.toHaveBeenCalled();
      expect(memberDelete).not.toHaveBeenCalled();
      expect(projectUpdate).not.toHaveBeenCalled();
    });

    it(`${name} refuses a signed-out visitor`, async () => {
      currentUser.mockImplementation(async () => null);
      const result = await call();
      expect(result!.error).toBeTruthy();
      expect(audit).not.toHaveBeenCalled();
    });
  }
});

describe("recheckDoubleDipAction", () => {
  it("stores the match and audits it", async () => {
    findDoubleDip.mockImplementationOnce(async () => [
      { ysws: "Sprig", matchedOn: "code" },
    ]);
    const result = await projects.recheckDoubleDipAction(
      undefined,
      form({ id: "p1" }),
    );
    expect(result!.ok).toMatch(/Sprig/);
    expect(projectUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          doubleDipYsws: "Sprig",
          doubleDipMatchedOn: "code",
        }),
      }),
    );
    expect(audit).toHaveBeenCalledTimes(1);
  });

  it("clears the stored match when nothing matches", async () => {
    const result = await projects.recheckDoubleDipAction(
      undefined,
      form({ id: "p1" }),
    );
    expect(result!.ok).toMatch(/No match/);
    expect(projectUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ doubleDipYsws: null }),
      }),
    );
  });

  it("rejects a missing project", async () => {
    projectFindUnique.mockImplementationOnce(async () => null);
    const result = await projects.recheckDoubleDipAction(
      undefined,
      form({ id: "gone" }),
    );
    expect(result!.error).toMatch(/no longer exists/);
    expect(projectUpdate).not.toHaveBeenCalled();
  });
});

describe("sendProjectAsTeamAction", () => {
  it("joins separate ships behind the owner and sends the lead once", async () => {
    submissionFindMany.mockImplementationOnce(async () => separateShips);
    const result = await tools.sendProjectAsTeamAction(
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
    expect(
      withdrawSubmissionFromReview.mock.calls.map((call) => call[0]),
    ).toEqual(["s2"]);
    expect(sendSubmissionToReview.mock.calls.map((call) => call[0])).toEqual([
      "s1",
    ]);
    expect(audit).toHaveBeenCalledTimes(1);
  });

  it("refuses when fewer than two submissions are awaiting review", async () => {
    submissionFindMany.mockImplementationOnce(async () => [separateShips[0]!]);
    const result = await tools.sendProjectAsTeamAction(
      undefined,
      form({ projectId: "p1" }),
    );
    expect(result!.error).toMatch(/at least two members/);
    expect(transaction).not.toHaveBeenCalled();
    expect(sendSubmissionToReview).not.toHaveBeenCalled();
  });

  it("reports an earlier review that Ari would not release", async () => {
    submissionFindMany.mockImplementationOnce(async () => separateShips);
    withdrawSubmissionFromReview.mockImplementationOnce(async () => {
      throw new Error("ari down");
    });
    const result = await tools.sendProjectAsTeamAction(
      undefined,
      form({ projectId: "p1" }),
    );
    expect(result!.error).toMatch(/could not be withdrawn/);
    expect(sendSubmissionToReview).toHaveBeenCalledTimes(1);
  });

  it("reports a failed send to Ari", async () => {
    submissionFindMany.mockImplementationOnce(async () => separateShips);
    sendSubmissionToReview.mockImplementationOnce(async () => ({
      ok: false,
      error: "unavailable",
    }));
    const result = await tools.sendProjectAsTeamAction(
      undefined,
      form({ projectId: "p1" }),
    );
    expect(result!.error).toMatch(/send to Ari failed/);
  });
});

describe("adminRemoveMemberAction", () => {
  it("lets an admin remove a collaborator", async () => {
    const result = await tools.adminRemoveMemberAction(
      undefined,
      form({ projectId: "p1", userId: "u2" }),
    );
    expect(result!.ok).toBeDefined();
    expect(memberDelete).toHaveBeenCalledTimes(1);
    expect(audit).toHaveBeenCalledTimes(1);
  });

  it("clears the invite and frees an unshipped claim", async () => {
    submissionFindFirst.mockImplementation(async () => null);
    await tools.adminRemoveMemberAction(
      undefined,
      form({ projectId: "p1", userId: "u2" }),
    );
    expect(projectUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { inviteCode: null, inviteCodeRotatedAt: null },
      }),
    );
    expect(claimDeleteMany).toHaveBeenCalledWith({
      where: { projectId: "p1", userId: "u2", name: { in: ["alpha"] } },
    });
  });

  it("keeps a name the member's own ship counted", async () => {
    submissionFindMany.mockImplementationOnce(async () => [
      { hackatimeWaived: false, hackatimeSourceProjects: ["alpha"] },
    ]);
    const result = await tools.adminRemoveMemberAction(
      undefined,
      form({ projectId: "p1", userId: "u2" }),
    );
    expect(result!.ok).toBeDefined();
    expect(projectUpdate).toHaveBeenCalled();
    expect(claimDeleteMany).not.toHaveBeenCalled();
  });

  it("blocks removing the owner", async () => {
    memberFindUnique.mockImplementation(async () => ({ role: "OWNER" }));
    const result = await tools.adminRemoveMemberAction(
      undefined,
      form({ projectId: "p1", userId: "u1" }),
    );
    expect(result!.error).toMatch(/owner/);
    expect(memberDelete).not.toHaveBeenCalled();
  });

  it("blocks removing a member with an in-flight submission", async () => {
    submissionFindFirst.mockImplementation(async () => ({ id: "s1" }));
    const result = await tools.adminRemoveMemberAction(
      undefined,
      form({ projectId: "p1", userId: "u2" }),
    );
    expect(result!.error).toMatch(/in flight/);
    expect(memberDelete).not.toHaveBeenCalled();
  });

  it("rejects a missing member", async () => {
    memberFindUnique.mockImplementation(async () => null);
    const result = await tools.adminRemoveMemberAction(
      undefined,
      form({ projectId: "p1", userId: "nobody" }),
    );
    expect(result!.error).toBeDefined();
    expect(memberDelete).not.toHaveBeenCalled();
  });
});

describe("adminReassignOwnerAction", () => {
  it("flips the owner flag and the project owner id", async () => {
    const result = await tools.adminReassignOwnerAction(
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
    expect(audit).toHaveBeenCalledTimes(1);
  });

  it("rejects a non-member", async () => {
    memberFindUnique.mockImplementation(async () => null);
    const result = await tools.adminReassignOwnerAction(
      undefined,
      form({ projectId: "p1", userId: "nobody" }),
    );
    expect(result!.error).toBeDefined();
    expect(transaction).not.toHaveBeenCalled();
  });

  it("is a no-op when the target already owns", async () => {
    memberFindUnique.mockImplementation(async () => ({ role: "OWNER" }));
    const result = await tools.adminReassignOwnerAction(
      undefined,
      form({ projectId: "p1", userId: "u2" }),
    );
    expect(result!.error).toMatch(/already the owner/);
    expect(transaction).not.toHaveBeenCalled();
  });
});
