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

const rateLimit = mock<(...args: unknown[]) => Promise<{ allowed: boolean }>>(
  async () => ({ allowed: true }),
);
const realRateLimit = await import("@/lib/rate-limit");
mock.module("@/lib/rate-limit", () => ({
  ...realRateLimit,
  rateLimitIdentifier: rateLimit,
}));

type JoinProject = {
  id: string;
  title: string;
  userId: string;
  inviteCodeRotatedAt: Date | null;
  permanentlyRejectedAt: Date | null;
};
const joinProject = (overrides: Partial<JoinProject> = {}): JoinProject => ({
  id: "p1",
  title: "Team App",
  userId: "u1",
  inviteCodeRotatedAt: new Date(),
  permanentlyRejectedAt: null,
  ...overrides,
});

const project = mock<(args?: unknown) => Promise<JoinProject | null>>(
  async () => joinProject(),
);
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
const claimDeleteMany = mock<(args?: unknown) => Promise<unknown>>(
  async () => ({ count: 0 }),
);
// the member's own ships on the project that still count
const submissionFindMany = mock<(args?: unknown) => Promise<unknown[]>>(
  async () => [],
);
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
  submission: { findFirst: submissionFindFirst, findMany: submissionFindMany },
  projectHackatimeClaim: {
    findMany: async () => [{ name: "alpha" }],
    deleteMany: claimDeleteMany,
  },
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
  claimDeleteMany.mockClear();
  rateLimit.mockClear();
  rateLimit.mockImplementation(async () => ({ allowed: true }));
  project.mockClear();
  project.mockImplementation(async () => joinProject());
  submissionFindFirst.mockReset();
  submissionFindFirst.mockImplementation(async () => null);
  submissionFindMany.mockReset();
  submissionFindMany.mockImplementation(async () => []);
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
    const form = new FormData();
    form.set("code", "secret");
    const result = await actions.joinProjectAction(form);
    expect(result.ok).toBeDefined();
    expect(memberCreate).not.toHaveBeenCalled();
  });

  it("rejects a full team", async () => {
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

const cleared = { inviteCode: null, inviteCodeRotatedAt: null };

function claimsDeletedFor(userId: string) {
  return claimDeleteMany.mock.calls.some(
    (call) =>
      JSON.stringify((call[0] as { where: unknown }).where) ===
      JSON.stringify({ projectId: "p1", userId, name: { in: ["alpha"] } }),
  );
}

function leaveForm() {
  const form = new FormData();
  form.set("projectId", "p1");
  return form;
}

function removeForm() {
  const form = new FormData();
  form.set("projectId", "p1");
  form.set("memberUserId", "u2");
  return form;
}

function joinForm() {
  const form = new FormData();
  form.set("code", "secret");
  return form;
}

describe("joinProjectAction guards", () => {
  beforeEach(() => {
    memberFindUnique.mockImplementation(async () => null);
    memberCount.mockImplementation(async () => 2);
  });

  it("is rate limited per user", async () => {
    rateLimit.mockImplementation(async () => ({ allowed: false }));
    const result = await actions.joinProjectAction(joinForm());
    expect(result.error).toMatch(/too many/i);
    expect(project).not.toHaveBeenCalled();
    expect(memberCreate).not.toHaveBeenCalled();
    expect(rateLimit.mock.calls[0]![0]).toBe("user:u1");
  });

  it("rejects a code older than the invite lifetime", async () => {
    const old = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    project.mockImplementation(async () =>
      joinProject({ inviteCodeRotatedAt: old }),
    );
    const result = await actions.joinProjectAction(joinForm());
    expect(result.error).toMatch(/isn't valid/);
    expect(memberCreate).not.toHaveBeenCalled();
  });

  it("lets a legacy code without a rotation stamp join", async () => {
    project.mockImplementation(async () =>
      joinProject({ inviteCodeRotatedAt: null }),
    );
    const result = await actions.joinProjectAction(joinForm());
    expect(result.error).toBeUndefined();
    expect(memberCreate).toHaveBeenCalled();
  });

  it("refuses a project that already has an accepted submission", async () => {
    submissionFindFirst.mockImplementation(async () => ({ id: "s1" }));
    const result = await actions.joinProjectAction(joinForm());
    expect(result.error).toMatch(/shipped/);
    expect(memberCreate).not.toHaveBeenCalled();
  });

  it("refuses a permanently rejected project", async () => {
    project.mockImplementation(async () =>
      joinProject({ permanentlyRejectedAt: new Date() }),
    );
    const result = await actions.joinProjectAction(joinForm());
    expect(result.error).toMatch(/shipped/);
    expect(memberCreate).not.toHaveBeenCalled();
  });
});

describe("departing members", () => {
  it("leave clears the invite and frees an unshipped claim", async () => {
    memberFindUnique.mockImplementation(async () => collaboratorRow());
    const result = await actions.leaveProjectAction(leaveForm());
    expect(result.ok).toBeDefined();
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({ data: cleared }),
    );
    expect(claimsDeletedFor("u1")).toBe(true);
  });

  it("leave keeps a name the member's own ship counted", async () => {
    memberFindUnique.mockImplementation(async () => collaboratorRow());
    submissionFindMany.mockImplementation(async () => [
      { hackatimeWaived: false, hackatimeSourceProjects: ["alpha"] },
    ]);
    const result = await actions.leaveProjectAction(leaveForm());
    expect(result.ok).toBeDefined();
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({ data: cleared }),
    );
    expect(claimDeleteMany).not.toHaveBeenCalled();
  });

  it("remove clears the invite and frees an unshipped claim", async () => {
    const result = await actions.removeMemberAction(removeForm());
    expect(result.ok).toBeDefined();
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({ data: cleared }),
    );
    expect(claimsDeletedFor("u2")).toBe(true);
  });

  it("leave frees a name no ship of the member counted", async () => {
    memberFindUnique.mockImplementation(async () => collaboratorRow());
    submissionFindFirst.mockImplementation(async (args) =>
      (args as { where: { status?: unknown } }).where.status
        ? null
        : { id: "lead-ship" },
    );
    const result = await actions.leaveProjectAction(leaveForm());
    expect(result.ok).toBeDefined();
    expect(claimsDeletedFor("u1")).toBe(true);
  });

  it("remove keeps a name the member's own ship counted", async () => {
    submissionFindMany.mockImplementation(async () => [
      { hackatimeWaived: false, hackatimeSourceProjects: ["alpha"] },
    ]);
    const result = await actions.removeMemberAction(removeForm());
    expect(result.ok).toBeDefined();
    expect(claimDeleteMany).not.toHaveBeenCalled();
  });

  it("a removed member cannot rejoin with the old code", async () => {
    await actions.removeMemberAction(removeForm());
    const stored = (update.mock.calls[0]![0] as { data: { inviteCode: null } })
      .data.inviteCode;
    project.mockImplementation(async () =>
      stored === null ? null : joinProject(),
    );
    memberFindUnique.mockImplementation(async () => null);
    const result = await actions.joinProjectAction(joinForm());
    expect(result.error).toMatch(/isn't valid/);
    expect(memberCreate).not.toHaveBeenCalled();
  });
});
