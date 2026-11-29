import { describe, expect, test } from "bun:test";
import type { RepoFileLookup } from "./github";
import { zineBonusAllowed, zineRepoVerdict } from "./zineRepo";

const base = "https://cdn.example.test";
const uploaded = `${base}/zines/owner1/0123456789abcdef0123456789abcdef.webp`;

function clientWith(project: { zineUrl: string | null; userId: string; githubUrl: string | null } | null) {
  return { project: { findUnique: async () => project } } as never;
}

function lookupReturning(result: RepoFileLookup) {
  const calls: Array<[string | null | undefined, string]> = [];
  const lookup = async (url: string | null | undefined, name: string) => {
    calls.push([url, name]);
    return result;
  };
  return { lookup, calls };
}

describe("zineRepoVerdict", () => {
  test("asks github for zine.pdf in the project repo when a zine was uploaded", async () => {
    const { lookup, calls } = lookupReturning("found");
    const project = { zineUrl: uploaded, userId: "owner1", githubUrl: "https://github.com/a/b" };
    expect(await zineRepoVerdict(clientWith(project), "p1", base, lookup)).toBe("found");
    expect(calls).toEqual([["https://github.com/a/b", "zine.pdf"]]);
  });

  test("passes the lookup result through", async () => {
    const project = { zineUrl: uploaded, userId: "owner1", githubUrl: "https://github.com/a/b" };
    for (const result of ["missing", "unavailable", "inaccessible"] as const) {
      const { lookup } = lookupReturning(result);
      expect(await zineRepoVerdict(clientWith(project), "p1", base, lookup)).toBe(result);
    }
  });

  test("skips github when there is no genuine uploaded zine", async () => {
    const { lookup, calls } = lookupReturning("missing");
    const github = "https://github.com/a/b";
    expect(await zineRepoVerdict(clientWith({ zineUrl: null, userId: "owner1", githubUrl: github }), "p1", base, lookup)).toBe("notNeeded");
    expect(await zineRepoVerdict(clientWith({ zineUrl: uploaded, userId: "other", githubUrl: github }), "p1", base, lookup)).toBe("notNeeded");
    expect(await zineRepoVerdict(clientWith(null), "p1", base, lookup)).toBe("notNeeded");
    expect(await zineRepoVerdict(clientWith(null), null, base, lookup)).toBe("notNeeded");
    expect(calls).toEqual([]);
  });
});

describe("zineBonusAllowed", () => {
  test("pays the bonus only for an uploaded zine whose pdf is in the repo", () => {
    expect(zineBonusAllowed(true, "found")).toBe(true);
    expect(zineBonusAllowed(true, "missing")).toBe(false);
    expect(zineBonusAllowed(true, "inaccessible")).toBe(false);
    expect(zineBonusAllowed(true, "unavailable")).toBe(false);
    expect(zineBonusAllowed(true, "notNeeded")).toBe(false);
    expect(zineBonusAllowed(false, "found")).toBe(false);
  });
});
