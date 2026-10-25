import { describe, expect, it, mock } from "bun:test";

const count = mock<(args?: unknown) => Promise<number>>(async () => 2);
const countWhere = mock<(args?: unknown) => Promise<number>>(async () => 1);
type Row = {
  id: string;
  projectId: string;
  userId: string;
  role: string;
  joinedAt: Date;
};
const memberRow = mock<(args?: unknown) => Promise<Row>>(async () => ({
  id: "m1",
  projectId: "p1",
  userId: "u1",
  role: "COLLABORATOR",
  joinedAt: new Date(),
}));
const ownerRow = mock<(args?: unknown) => Promise<Row>>(async () => ({
  id: "m1",
  projectId: "p1",
  userId: "u1",
  role: "OWNER",
  joinedAt: new Date(),
}));
const findUnique = mock<(args?: unknown) => Promise<Row | null>>(
  async () => null,
);

mock.module("@/lib/prisma", () => ({
  prisma: {
    projectMember: {
      count: (args: unknown) => {
        const where = (args as { where?: { role?: string } })?.where;
        return where?.role ? countWhere() : count();
      },
      findUnique,
    },
  },
}));

const membership = await import("./membership");
const { MAX_PROJECT_MEMBERS } = await import("./constants");

describe("projectMemberCount / atMemberCap", () => {
  it("counts the roster", async () => {
    expect(await membership.projectMemberCount("p1")).toBe(2);
  });

  it("knows when the team is full", async () => {
    count.mockImplementation(async () => MAX_PROJECT_MEMBERS);
    expect(await membership.atMemberCap("p1")).toBe(true);
    count.mockImplementation(async () => 1);
    expect(await membership.atMemberCap("p1")).toBe(false);
  });
});

describe("isProjectMember / isProjectOwner", () => {
  it("detects membership", async () => {
    count.mockImplementation(async () => 1);
    expect(await membership.isProjectMember("p1", "u1")).toBe(true);
    count.mockImplementation(async () => 0);
    expect(await membership.isProjectMember("p1", "u1")).toBe(false);
  });

  it("detects the owner by role", async () => {
    countWhere.mockImplementation(async () => 1);
    expect(await membership.isProjectOwner("p1", "u1")).toBe(true);
    countWhere.mockImplementation(async () => 0);
    expect(await membership.isProjectOwner("p1", "u1")).toBe(false);
  });
});

describe("requireProjectMember / requireProjectOwner", () => {
  it("returns a collaborator member", async () => {
    findUnique.mockImplementation(async () => await memberRow());
    const member = await membership.requireProjectMember("p1", "u1");
    expect(member.role).toBe("COLLABORATOR");
  });

  it("throws for a non-member", async () => {
    findUnique.mockImplementation(async () => null);
    await expect(
      membership.requireProjectMember("p1", "uX"),
    ).rejects.toBeInstanceOf(membership.ProjectMembershipError);
  });

  it("throws when a collaborator acts as owner", async () => {
    findUnique.mockImplementation(async () => await memberRow());
    await expect(
      membership.requireProjectOwner("p1", "u1"),
    ).rejects.toBeInstanceOf(membership.ProjectMembershipError);
  });

  it("accepts an owner", async () => {
    findUnique.mockImplementation(async () => await ownerRow());
    const owner = await membership.requireProjectOwner("p1", "u1");
    expect(owner.role).toBe("OWNER");
  });
});

describe("assertRosterShippingReady", () => {
  const claimCount = mock(async () => 1);
  const journalCount = mock(async () => 1);
  const txMembers = mock(async () => [
    {
      projectId: "p1",
      userId: "a",
      user: { name: null, displayName: "Alice" },
    },
    { projectId: "p1", userId: "b", user: { name: null, displayName: "Bob" } },
  ]);

  const tx = {
    projectMember: { findMany: txMembers },
    projectHackatimeClaim: { count: claimCount },
    journalEntry: { count: journalCount },
  } as never;

  function setEvidence(hasTime: boolean, hasJournal: boolean) {
    claimCount.mockImplementation(async () => (hasTime ? 1 : 0));
    journalCount.mockImplementation(async () => (hasJournal ? 1 : 0));
  }

  it("passes when every member has tracked time and a journal entry", async () => {
    setEvidence(true, true);
    await membership.assertRosterShippingReady(tx, "p1");
  });

  it("names a member with no journal and blocks the team", async () => {
    setEvidence(true, false);
    await expect(
      membership.assertRosterShippingReady(tx, "p1"),
    ).rejects.toThrow(/Alice/);
  });

  it("names a member with no tracked time and blocks the team", async () => {
    setEvidence(false, true);
    await expect(
      membership.assertRosterShippingReady(tx, "p1"),
    ).rejects.toThrow(/Alice/);
  });

  it("passes an empty roster", async () => {
    txMembers.mockImplementation(async () => []);
    await membership.assertRosterShippingReady(tx, "p1");
  });
});
