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

mock.module("@/lib/slack-avatar", () => ({
  fetchSlackDisplayName: async (slackId: string | null) =>
    slackId === "slackAlice" ? "alice" : null,
}));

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
  const txMembers = mock(async () => [
    {
      projectId: "p1",
      userId: "a",
      user: { slackId: "slackAlice" },
    },
    { projectId: "p1", userId: "b", user: { slackId: null } },
  ]);

  const tx = {
    projectMember: { findMany: txMembers },
    projectHackatimeClaim: { count: claimCount },
  } as never;

  it("passes when every member has linked tracked time", async () => {
    claimCount.mockImplementation(async () => 1);
    await membership.assertRosterShippingReady(tx, "p1");
  });

  it("throws a typed error carrying slack ids without resolving names", async () => {
    claimCount.mockImplementation(async () => 0);
    const error = await membership
      .assertRosterShippingReady(tx, "p1")
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(membership.RosterMissingEvidenceError);
    expect(error).toBeInstanceOf(membership.ProjectMembershipError);
    expect((error as { slackIds: unknown }).slackIds).toEqual([
      "slackAlice",
      null,
    ]);
  });

  it("resolves names after the throw and names the member", async () => {
    const error = new membership.RosterMissingEvidenceError(["slackAlice", null]);
    const resolved = await membership.withRosterNames(error);
    expect(resolved.message).toContain("“alice”, 1 more have no tracked-time link");
    expect(resolved).not.toBeInstanceOf(membership.RosterMissingEvidenceError);
  });

  it("passes an empty roster", async () => {
    txMembers.mockImplementation(async () => []);
    await membership.assertRosterShippingReady(tx, "p1");
  });
});

describe("rosterShippingMessage", () => {
  const names = new Map([["slackAlice", "alice"]]);

  it("says one member for a single unnamed member", () => {
    expect(membership.rosterShippingMessage([null], names)).toBe(
      "One member has no tracked-time link on this project yet. Have the team link their Hackatime before submitting.",
    );
  });

  it("counts several unnamed members", () => {
    expect(membership.rosterShippingMessage([null, "slackUnknown"], names)).toStartWith(
      "2 members have no tracked-time link",
    );
  });

  it("uses singular for one named member", () => {
    expect(membership.rosterShippingMessage(["slackAlice"], names)).toStartWith(
      "“alice” has no tracked-time link",
    );
  });
});
