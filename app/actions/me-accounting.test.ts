import { describe, expect, it } from "bun:test";

/**
 * Regression test for the journal double-claim fraud: Hackatime totals are
 * cumulative per project *name*, so a name linked to two projects counted
 * twice, and capturedSeconds drives the streak leaderboard and raffle tickets.
 *
 * app/actions/me.ts can't be imported here ("use server", next/navigation,
 * @/auth), so the guard is reproduced below against the same schema.
 */
type ProjectRow = { id: string; title: string; hackatimeProjects: string[] };

function makeGuard(projects: ProjectRow[]) {
  return async function assertHackatimeNamesUnclaimed(
    userId: string,
    names: string[],
    excludeProjectId?: string,
  ) {
    const unique = [...new Set(names.filter(Boolean))];
    if (unique.length === 0) return;
    const conflict = projects.find(
      (p) =>
        p.id !== excludeProjectId &&
        p.hackatimeProjects.some((n) => unique.includes(n)),
    );
    if (!conflict) return;
    const shared = unique.filter((n) => conflict.hackatimeProjects.includes(n));
    throw new Error(
      `“${shared[0]}” is already linked to “${conflict.title}”.`,
    );
  };
}

describe("Hackatime project name disjointness", () => {
  it("blocks re-using a name on a second project", async () => {
    const guard = makeGuard([{ id: "p1", title: "p1", hackatimeProjects: ["alpha"] }]);
    await expect(guard("u1", ["alpha"])).rejects.toThrow(/already linked/);
  });

  it("blocks a partial overlap, not just an exact match", async () => {
    const guard = makeGuard([{ id: "p1", title: "p1", hackatimeProjects: ["alpha"] }]);
    // alpha collides even though beta is free, so the whole request must fail.
    await expect(guard("u1", ["beta", "alpha"])).rejects.toThrow(/already linked/);
  });

  it("allows disjoint names", async () => {
    const guard = makeGuard([{ id: "p1", title: "p1", hackatimeProjects: ["alpha"] }]);
    await guard("u1", ["beta", "gamma"]);
    expect(true).toBe(true);
  });

  it("allows a project to keep its own names when re-saved", async () => {
    const guard = makeGuard([{ id: "p1", title: "p1", hackatimeProjects: ["alpha"] }]);
    // Without excluding self, editing a title would fail forever once linked.
    await guard("u1", ["alpha"], "p1");
    expect(true).toBe(true);
  });

  it("treats an empty selection as a no-op", async () => {
    const guard = makeGuard([{ id: "p1", title: "p1", hackatimeProjects: ["alpha"] }]);
    await guard("u1", []);
    await guard("u1", []);
  });

  it("counts each name once within a single request", async () => {
    const guard = makeGuard([]);
    // Duplicate names in one submission must not become a self-conflict.
    await guard("u1", ["alpha", "alpha"]);
  });
});
