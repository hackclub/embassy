import { beforeEach, describe, expect, it, mock } from "bun:test";

type Row = Record<string, unknown>;
type Vote = { userId: string; projectId: string | null; submissionId: string };

let user: { id: string } | null;
let votable: boolean;
let allowed: boolean;
let raceLost: boolean;
let ships: { id: string; status: string }[];
let votes: Vote[];
let ranked: { id: string; votes: number }[];
const projectWheres: Row[] = [];
const rawValues: unknown[][] = [];
const cacheCalls: { args: unknown[]; value: unknown }[] = [];
const limits: unknown[] = [];

const projectRow = (id: string) => ({
  id,
  title: id,
  description: null,
  thumbnailUrl: null,
  demoUrl: null,
  githubUrl: null,
  track: "software",
  user: { slackId: null },
  submissions: [],
});

mock.module("next/cache", () => ({
  revalidateTag: () => {},
  unstable_cache:
    <Args extends unknown[], Value>(run: (...args: Args) => Promise<Value>) =>
    async (...args: Args) => {
      const value = await run(...args);
      cacheCalls.push({ args, value: structuredClone(value) });
      return value;
    },
}));
mock.module("@/lib/org", () => ({ getCurrentUserWithRole: async () => user }));
mock.module("@/lib/rate-limit", () => ({
  RATE_LIMITS: { projectVote: { keyPrefix: "project-vote" } },
  rateLimitIdentifier: async (identifier: string) => {
    limits.push(identifier);
    return { allowed };
  },
}));
mock.module("@/lib/profile/publicHandles", () => ({ publicHandles: async () => new Map() }));
mock.module("./slackAuthors", () => ({
  slackNamesFor: async () => new Map(),
  authorName: () => "a maker",
}));
mock.module("@/lib/prisma", () => ({
  prisma: {
    $queryRaw: async (_strings: TemplateStringsArray, ...values: unknown[]) => {
      rawValues.push(values);
      return ranked;
    },
    project: {
      findFirst: async ({ where }: { where: Row }) => {
        projectWheres.push(where);
        return votable ? { id: where.id } : null;
      },
      // hydration comes back in no particular order
      findMany: async ({ where }: { where: { id?: { in: string[] } } }) =>
        [...(where.id?.in ?? ["project1"])].sort().map(projectRow),
    },
    profileHiddenProject: { findMany: async () => [] },
    submission: {
      findMany: async () =>
        ships.map((ship) => {
          const onShip = votes.filter((vote) => vote.submissionId === ship.id);
          return {
            ...ship,
            projectId: "project1",
            votes: onShip.filter((vote) => vote.userId === user?.id),
            _count: { votes: onShip.length },
          };
        }),
    },
    vote: {
      findFirst: async ({ where }: { where: { userId: string } }) =>
        votes.find(
          (vote) =>
            vote.userId === where.userId && ships.some((ship) => ship.id === vote.submissionId),
        ) ?? null,
      upsert: async ({ create }: { create: Vote }) => {
        if (raceLost) {
          votes.push(create);
          throw Object.assign(new Error("unique"), { code: "P2002" });
        }
        const existing = votes.find(
          (vote) => vote.userId === create.userId && vote.projectId === create.projectId,
        );
        if (existing) existing.submissionId = create.submissionId;
        else votes.push({ ...create });
      },
      deleteMany: async ({ where }: { where: { userId: string } }) => {
        votes = votes.filter((vote) => vote.userId !== where.userId);
      },
      count: async () =>
        votes.filter((vote) => ships.some((ship) => ship.id === vote.submissionId)).length,
    },
  },
}));

const { castProjectVote, loadViewerPage } = await import("./votes");
const { listExploreProjects } = await import("./exploreData");

beforeEach(() => {
  user = { id: "voter" };
  votable = true;
  allowed = true;
  raceLost = false;
  ships = [
    { id: "shipped1", status: "ACCEPTED" },
    { id: "shipped2", status: "SUBMITTED" },
  ];
  votes = [];
  ranked = [];
  projectWheres.length = 0;
  rawValues.length = 0;
  cacheCalls.length = 0;
  limits.length = 0;
});

describe("who can vote", () => {
  it("turns away a signed out or banned visitor", async () => {
    user = null;
    expect((await castProjectVote("project1", true)).ok).toBe(false);
    expect(votes).toHaveLength(0);
  });

  it("asks for a visible shipped project the voter had no part in", async () => {
    await castProjectVote("project1", true);
    const shipped = { status: { in: ["SUBMITTED", "ACCEPTED"] } };
    expect(projectWheres[0]).toEqual({
      id: "project1",
      flaggedAt: null,
      deletedAt: null,
      userId: { not: "voter" },
      members: { none: { userId: "voter" } },
      AND: [{ submissions: { some: shipped } }, { submissions: { none: { userId: "voter" } } }],
    });
  });

  it("answers every ineligible project and bad input the same way", async () => {
    votable = false;
    const results = [
      await castProjectVote("project1", true),
      await castProjectVote("project1", false),
      await castProjectVote("missing", true),
      await castProjectVote({ not: "" }, true),
      await castProjectVote("project1", "yes"),
    ];
    for (const result of results) {
      expect(result).toEqual({ ok: false, message: "you can't vote on this project" });
    }
  });

  it("stops at the rate limit", async () => {
    allowed = false;
    expect((await castProjectVote("project1", true)).ok).toBe(false);
    expect(limits).toEqual(["user:voter"]);
    expect(votes).toHaveLength(0);
  });
});

describe("voting", () => {
  it("keeps one vote per project, on the accepted ship, across retries", async () => {
    await castProjectVote("project1", true);
    const again = await castProjectVote("project1", true);
    expect(again).toEqual({ ok: true, voted: true, votes: 1 });
    expect(votes).toEqual([{ userId: "voter", projectId: "project1", submissionId: "shipped1" }]);
  });

  it("counts an older vote on any ship as already voted", async () => {
    votes = [{ userId: "voter", projectId: null, submissionId: "shipped2" }];
    expect(await castProjectVote("project1", true)).toEqual({ ok: true, voted: true, votes: 1 });
    expect(votes).toHaveLength(1);
  });

  it("moves a vote left on a returned ship to the latest waiting one", async () => {
    ships = [
      { id: "waiting1", status: "SUBMITTED" },
      { id: "waiting2", status: "SUBMITTED" },
    ];
    votes = [{ userId: "voter", projectId: "project1", submissionId: "returned" }];
    await castProjectVote("project1", true);
    expect(votes).toEqual([{ userId: "voter", projectId: "project1", submissionId: "waiting2" }]);
  });

  it("treats a lost race as done", async () => {
    raceLost = true;
    expect(await castProjectVote("project1", true)).toEqual({ ok: true, voted: true, votes: 1 });
  });

  it("toggles off, and again, without error", async () => {
    await castProjectVote("project1", true);
    const off = { ok: true, voted: false, votes: 0 } as const;
    expect(await castProjectVote("project1", false)).toEqual(off);
    expect(await castProjectVote("project1", false)).toEqual(off);
  });
});

describe("viewer state", () => {
  it("is laid over a cached page without entering the cache", async () => {
    votes = [{ userId: "voter", projectId: "project1", submissionId: "shipped1" }];
    const page = await loadViewerPage("voter", { following: false, sort: "newest", cursor: null });
    expect(page.projects[0]).toMatchObject({ voted: true, canVote: true, votes: 1 });
    expect(cacheCalls).toHaveLength(1);
    expect(cacheCalls[0]!.args).toEqual([null, 24, "newest"]);
    const stored = JSON.stringify(cacheCalls[0]!.value);
    for (const word of ["voter", "voted", "canVote"]) expect(stored).not.toContain(word);
  });
});

describe("most upvoted", () => {
  it("keeps the ranked order and hands back a count cursor", async () => {
    ranked = [
      { id: "zeta", votes: 9 },
      { id: "alpha", votes: 4 },
      { id: "mid", votes: 1 },
    ];
    const page = await listExploreProjects(null, 2, "top");
    expect(page.projects.map((project) => project.id)).toEqual(["zeta", "alpha"]);
    expect(page.nextCursor).toBe("4.alpha");
  });

  it("passes a valid cursor to the query as parameters", async () => {
    await listExploreProjects("4.alpha", 2, "top");
    expect(rawValues[0]).toContain("alpha");
    expect(rawValues[0]).toContain(4);
  });

  it("gives an empty page for a bad cursor", async () => {
    for (const cursor of ["alpha", "-1.alpha", "1.", "1.a'; drop", "9999999999.alpha"]) {
      expect(await listExploreProjects(cursor, 2, "top")).toEqual({
        projects: [],
        nextCursor: null,
      });
    }
    expect(rawValues).toHaveLength(0);
  });
});
