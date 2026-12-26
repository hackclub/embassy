import { beforeEach, describe, expect, it, mock } from "bun:test";

const queries: { where: unknown }[] = [];
const cached: string[] = [];

mock.module("next/cache", () => ({
  revalidateTag: () => {},
  unstable_cache: <Value>(run: Value, keys: string[]) => {
    cached.push(...keys);
    return run;
  },
}));
mock.module("@/lib/prisma", () => ({
  prisma: {
    project: {
      findMany: async (args: { where: unknown }) => {
        queries.push(args);
        return [];
      },
    },
  },
}));
mock.module("./slackAuthors", () => ({
  slackNamesFor: async () => new Map(),
  authorName: () => "a maker",
}));

const { listFollowingProjects } = await import("./exploreData");

beforeEach(() => {
  queries.length = 0;
});

describe("following filter", () => {
  it("keeps the explore rules and drops private, banned and hidden", async () => {
    await listFollowingProjects("visitor");
    expect(queries[0]!.where).toEqual({
      flaggedAt: null,
      deletedAt: null,
      submissions: { some: { status: { in: ["SUBMITTED", "ACCEPTED"] } } },
      user: {
        bannedAt: null,
        makerProfile: { is: { isPublic: true } },
        followers: { some: { followerId: "visitor" } },
      },
      profileHiddenBy: { none: {} },
    });
  });

  it("asks the database every time, so a page turned private drops out at once", async () => {
    await listFollowingProjects("visitor");
    await listFollowingProjects("visitor");
    expect(queries).toHaveLength(2);
    expect(cached).toEqual(["explore-projects-sorted"]);
  });
});
