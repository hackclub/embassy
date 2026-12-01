import { beforeEach, describe, expect, it, mock } from "bun:test";

const now = new Date();
const actor = mock(async () => ({
  id: "u1",
  role: "PARTICIPANT",
  displayName: "Alice",
}));
const realOrg = await import("@/lib/org");
mock.module("@/lib/org", () => ({ ...realOrg, getCurrentUserWithRole: actor }));

const ownerRow = () => ({
  id: "m1",
  projectId: "p1",
  userId: "u1",
  role: "OWNER",
  joinedAt: now,
});
const collaboratorRow = () => ({
  id: "m2",
  projectId: "p1",
  userId: "u2",
  role: "COLLABORATOR",
  joinedAt: now,
});

const project = mock<
  (
    args?: unknown,
  ) => Promise<{ id: string; title: string; userId: string } | null>
>(async () => ({ id: "p1", title: "Team App", userId: "u1" }));
const update = mock<(args?: unknown) => Promise<unknown>>(async () => ({}));
const branchDefault = async (args: {
  where: { projectId_userId: { userId: string } };
}) => {
  const userId = args.where.projectId_userId.userId;
  if (userId === "u2") return collaboratorRow();
  if (userId === "u3") return null;
  return ownerRow();
};
const memberFindUnique = mock(branchDefault);
const memberCount = mock<(args?: unknown) => Promise<number>>(async () => 2);
const memberCreate = mock<(args?: unknown) => Promise<unknown>>(
  async () => ({}),
);
const memberDelete = mock<(args?: unknown) => Promise<unknown>>(
  async () => ({}),
);
const submissionFindFirst = mock<
  (args?: unknown) => Promise<{ id: string } | null>
>(async () => null);
const rawQuery = mock<(args?: unknown) => Promise<unknown[]>>(async () => []);
const audit = mock<(...args: unknown[]) => Promise<void>>(
  async () => undefined,
);

const db = {
  project: { findUnique: project, update },
  projectMember: {
    findUnique: memberFindUnique,
    count: memberCount,
    create: memberCreate,
    delete: memberDelete,
  },
  submission: { findFirst: submissionFindFirst },
  user: { findUnique: mock(async () => ({ displayName: "Alice" })) },
  $queryRaw: rawQuery,
};

const transaction = mock(async (cb: (t: unknown) => unknown) => cb(db));

mock.module("@/lib/prisma", () => ({
  prisma: { ...db, $transaction: transaction },
}));
mock.module("@/lib/audit", () => ({ auditLog: audit }));
mock.module("next/navigation", () => ({
  redirect: () => {
    throw new Error("redirect");
  },
}));
mock.module("next/cache", () => ({ revalidatePath: () => {} }));

const actions = await import("./project-members");

beforeEach(() => {
  memberFindUnique.mockImplementation(branchDefault);
  memberCount.mockImplementation(async () => 2);
  memberCreate.mockClear();
  memberDelete.mockClear();
  update.mockClear();
  submissionFindFirst.mockClear();
});

describe("generateInviteAction", () => {
  it("creates a code and stores its hash", async () => {
    memberFindUnique.mockImplementation(async () => ownerRow());
    const result = await actions.generateInviteAction("p1");
    expect(result.code).toBeTypeOf("string");
    expect(result.link).toBe(`/join/${result.code}`);
    const data = (
      update.mock.calls[0]![0] as {
        data?: { inviteCode?: string; inviteCodeRotatedAt?: Date };
      }
    ).data!;
    expect(data.inviteCode).toMatch(/^sha256:/);
    expect(data.inviteCodeRotatedAt).toBeInstanceOf(Date);
  });

  it("blocks a collaborator", async () => {
    memberFindUnique.mockImplementation(async () => collaboratorRow());
    update.mockClear();
    const result = await actions.generateInviteAction("p1");
    expect(result.error).toBeDefined();
    expect(update).not.toHaveBeenCalled();
  });
});

describe("joinProjectAction", () => {
  it("rejects an unknown code", async () => {
    project.mockImplementation(async () => null);
    const form = new FormData();
    form.set("code", "nope");
    const result = await actions.joinProjectAction(form);
    expect(result.error).toBeDefined();
    expect(memberCreate).not.toHaveBeenCalled();
  });

  it("adds a collaborator when there is room", async () => {
    project.mockImplementation(async () => ({
      id: "p1",
      title: "Team App",
      userId: "u1",
    }));
    memberFindUnique.mockImplementation(async () => null);
    memberCount.mockImplementation(async () => 3);
    memberCreate.mockClear();
    const form = new FormData();
    form.set("code", "secret");
    const result = await actions.joinProjectAction(form);
    expect(result.ok).toBeDefined();
    expect(memberCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ role: "COLLABORATOR" }),
      }),
    );
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({ description: "Alice joined the project team" }),
      expect.anything(),
    );
  });

  it("is idempotent for an existing member", async () => {
    project.mockImplementation(async () => ({
      id: "p1",
      title: "Team App",
      userId: "u1",
    }));
    const form = new FormData();
    form.set("code", "secret");
    const result = await actions.joinProjectAction(form);
    expect(result.ok).toBeDefined();
    expect(memberCreate).not.toHaveBeenCalled();
  });

  it("rejects a full team", async () => {
    project.mockImplementation(async () => ({
      id: "p1",
      title: "Team App",
      userId: "u1",
    }));
    memberFindUnique.mockImplementation(async () => null);
    memberCount.mockImplementation(async () => 5);
    const form = new FormData();
    form.set("code", "secret");
    const result = await actions.joinProjectAction(form);
    expect(result.error).toMatch(/full/);
  });
});

describe("removeMemberAction", () => {
  it("lets the owner remove a collaborator", async () => {
    submissionFindFirst.mockImplementation(async () => null);
    const form = new FormData();
    form.set("projectId", "p1");
    form.set("memberUserId", "u2");
    const result = await actions.removeMemberAction(form);
    expect(result.ok).toBeDefined();
  });

  it("rejects a collaborator", async () => {
    memberFindUnique.mockImplementation(async () => collaboratorRow());
    const form = new FormData();
    form.set("projectId", "p1");
    form.set("memberUserId", "u2");
    const result = await actions.removeMemberAction(form);
    expect(result.error).toBeDefined();
  });

  it("rejects removing a member who isn't tracked", async () => {
    const form = new FormData();
    form.set("projectId", "p1");
    form.set("memberUserId", "u3");
    const result = await actions.removeMemberAction(form);
    expect(result.error).toBeDefined();
  });

  it("blocks removing a member with a review in flight", async () => {
    submissionFindFirst.mockImplementation(async () => ({ id: "s1" }));
    const form = new FormData();
    form.set("projectId", "p1");
    form.set("memberUserId", "u2");
    const result = await actions.removeMemberAction(form);
    expect(result.error).toMatch(/under review/);
  });
});
