import { beforeEach, describe, expect, it, mock } from "bun:test";

type Row = {
  id: string;
  userId: string;
  deletedAt: Date | null;
  githubUrl: string | null;
  memberIds: string[];
  claimed: boolean;
  createdAt: Date;
  user: {
    slackId: string | null;
    name: string;
    displayName: string;
    email: string;
  };
};

const realName = "Real Person";
const realEmail = "real.person@example.com";
let rows: Row[] = [];

function makeRow(overrides: Partial<Row>): Row {
  return {
    id: "other",
    userId: "owner",
    deletedAt: null,
    githubUrl: "https://github.com/acme/widget",
    memberIds: ["owner"],
    claimed: true,
    createdAt: new Date("2026-12-01"),
    user: {
      slackId: "slackOwner",
      name: realName,
      displayName: realName,
      email: realEmail,
    },
    ...overrides,
  };
}

type Where = {
  deletedAt: null;
  userId: { not: string };
  members: { none: { userId: string } };
  id?: { not: string };
  createdAt?: { lt: Date };
  submissions: { some: { status: { in: string[] } } };
  OR: { githubUrl: { contains: string } }[];
};

mock.module("@/lib/redis", () => ({ redis: {} }));
mock.module("@/lib/slack-avatar", () => ({
  fetchSlackDisplayName: async (slackId: string | null) =>
    slackId === "slackOwner" ? "ownerSlack" : null,
}));
mock.module("@/lib/prisma", () => ({
  prisma: {
    project: {
      findUnique: async () => ({ createdAt: new Date("2026-12-10") }),
      findMany: async (args: {
        where: Where;
        select: Record<string, unknown>;
        take?: number;
      }) => {
        expect(args.take).toBeUndefined();
        expect(args.where.submissions.some.status.in).toEqual([
          "SUBMITTED",
          "FRAUD_REVIEW",
          "ACCEPTED",
        ]);
        const { where, select } = args;
        const hasOnlySlackId =
          JSON.stringify(select) ===
          JSON.stringify({
            githubUrl: true,
            user: { select: { slackId: true } },
          });
        expect(hasOnlySlackId).toBe(true);
        return rows
          .filter(
            (row) =>
              row.deletedAt === null &&
              row.githubUrl !== null &&
              where.OR.some((clause) =>
                row
                  .githubUrl!.toLowerCase()
                  .includes(clause.githubUrl.contains.toLowerCase()),
              ) &&
              row.userId !== where.userId.not &&
              !row.memberIds.includes(where.members.none.userId) &&
              (!where.id || row.id !== where.id.not) &&
              row.claimed &&
              (!where.createdAt || row.createdAt < where.createdAt.lt),
          )
          .map((row) => ({
            githubUrl: row.githubUrl,
            user: { slackId: row.user.slackId },
          }));
      },
    },
  },
}));

const { findRepoConflictMessage } = await import("./repoConflict");

beforeEach(() => {
  rows = [makeRow({})];
});

describe("findRepoConflictMessage", () => {
  it("refuses a create that reuses another maker's repo", async () => {
    const message = await findRepoConflictMessage({
      githubUrl: "https://www.github.com/Acme/Widget.git",
      makerId: "maker",
    });
    expect(message).toContain("ownerSlack's project");
    expect(message).toContain("team invite link");
  });

  it("refuses an edit that points at another maker's repo", async () => {
    const message = await findRepoConflictMessage({
      githubUrl: "https://github.com/acme/widget/",
      makerId: "maker",
      projectId: "makerProject",
    });
    expect(message).not.toBeNull();
  });

  it("refuses a submit that reuses another maker's repo", async () => {
    const message = await findRepoConflictMessage({
      githubUrl: "github.com/acme/widget",
      makerId: "maker",
      projectId: "makerProject",
    });
    expect(message).not.toBeNull();
  });

  it("allows the same team's project", async () => {
    rows = [makeRow({ memberIds: ["owner", "maker"] })];
    expect(
      await findRepoConflictMessage({
        githubUrl: "https://github.com/acme/widget",
        makerId: "maker",
      }),
    ).toBeNull();
  });

  it("ignores the maker's own other projects and deleted ones", async () => {
    rows = [
      makeRow({ userId: "maker", memberIds: ["maker"] }),
      makeRow({ deletedAt: new Date() }),
    ];
    expect(
      await findRepoConflictMessage({
        githubUrl: "https://github.com/acme/widget",
        makerId: "maker",
      }),
    ).toBeNull();
  });

  it("allows different monorepo folders", async () => {
    rows = [
      makeRow({
        githubUrl: "https://github.com/acme/widget/tree/main/apps/one",
      }),
    ];
    expect(
      await findRepoConflictMessage({
        githubUrl: "https://github.com/acme/widget/tree/main/apps/two",
        makerId: "maker",
      }),
    ).toBeNull();
  });

  it("an empty or never-submitted project cannot squat a repository", async () => {
    rows = [makeRow({ claimed: false })];
    expect(
      await findRepoConflictMessage({
        githubUrl: "https://github.com/acme/widget",
        makerId: "maker",
      }),
    ).toBeNull();
  });

  it("a project holding the repo blocks an older project re-pointed at it", async () => {
    rows = [makeRow({ createdAt: new Date("2026-12-12") })];
    expect(
      await findRepoConflictMessage({
        githubUrl: "https://github.com/acme/widget",
        makerId: "maker",
        projectId: "makerProject",
      }),
    ).not.toBeNull();
  });

  it("finds a percent-encoded copy of the repository", async () => {
    rows = [makeRow({ githubUrl: "https://github.com/acme/w%69dget" })];
    expect(
      await findRepoConflictMessage({
        githubUrl: "https://github.com/acme/widget",
        makerId: "maker",
      }),
    ).not.toBeNull();
  });

  it("allows a different repo", async () => {
    expect(
      await findRepoConflictMessage({
        githubUrl: "https://github.com/acme/other",
        makerId: "maker",
      }),
    ).toBeNull();
  });

  it("never puts the owner's real name or email in the message", async () => {
    for (const slackId of ["slackOwner", null]) {
      rows = [
        makeRow({
          user: {
            slackId,
            name: realName,
            displayName: realName,
            email: realEmail,
          },
        }),
      ];
      const message = await findRepoConflictMessage({
        githubUrl: "https://github.com/acme/widget",
        makerId: "maker",
      });
      expect(message).not.toContain(realName);
      expect(message).not.toContain("real.person");
      expect(message).not.toContain("Real");
    }
  });
});
