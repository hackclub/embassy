import { describe, expect, it, mock } from "bun:test";

mock.module("@/lib/redis", () => ({ redis: {} }));

const { repoKey, repoKeysConflict } = await import("./repoKey");

describe("repoKey", () => {
  it("treats cosmetic variants as the same repo", () => {
    const expected = { repo: "github.com/owner/repo", subPath: null };
    for (const variant of [
      "https://github.com/Owner/Repo",
      "https://github.com/owner/repo/",
      "https://github.com/owner/repo.git",
      "http://github.com/owner/repo",
      "https://www.github.com/owner/repo",
      "github.com/owner/repo",
      "https://github.com/owner/repo?tab=readme#install",
    ]) {
      expect(repoKey(variant)).toEqual(expected);
    }
  });

  it("splits a sub-folder off the repo", () => {
    expect(repoKey("https://github.com/owner/repo/tree/main/apps/web")).toEqual(
      {
        repo: "github.com/owner/repo",
        subPath: "apps/web",
      },
    );
    expect(
      repoKey("https://github.com/owner/repo/blob/dev/packages/ui/"),
    ).toEqual({
      repo: "github.com/owner/repo",
      subPath: "packages/ui",
    });
    expect(repoKey("https://github.com/owner/repo/tree/main")).toEqual({
      repo: "github.com/owner/repo",
      subPath: null,
    });
  });

  it("extra path segments, ports, encoding and a trailing dot never make a new repo", () => {
    const expected = { repo: "github.com/owner/repo", subPath: null };
    for (const variant of [
      "https://github.com/owner/repo/extra",
      "https://github.com/owner/repo/issues/4",
      "https://github.com:443/owner/repo",
      "https://github.com./owner/repo",
      "https://github.com/%6Fwner/repo",
      "https://github.com//owner//repo",
    ]) {
      expect(repoKey(variant)).toEqual(expected);
    }
  });

  it("keeps only wildcard-free text for the database prefilter", async () => {
    const { prefilterToken } = await import("./repoConflict");
    expect(prefilterToken("github.com/owner/my_cool%repo")).toBe("cool");
    expect(prefilterToken("github.com/owner/repo")).toBe("repo");
  });

  it("returns null for junk", () => {
    expect(repoKey("")).toBeNull();
    expect(repoKey(null)).toBeNull();
    expect(repoKey("https://github.com")).toBeNull();
  });
});

describe("repoKeysConflict", () => {
  const key = (url: string) => {
    const result = repoKey(url);
    if (!result) throw new Error("bad url");
    return result;
  };

  it("conflicts on the same repo", () => {
    expect(
      repoKeysConflict(
        key("https://github.com/a/b"),
        key("https://www.GitHub.com/A/B.git"),
      ),
    ).toBe(true);
  });

  it("allows different repos", () => {
    expect(
      repoKeysConflict(
        key("https://github.com/a/b"),
        key("https://github.com/a/c"),
      ),
    ).toBe(false);
  });

  it("allows different monorepo folders", () => {
    expect(
      repoKeysConflict(
        key("https://github.com/a/b/tree/main/apps/one"),
        key("https://github.com/a/b/tree/main/apps/two"),
      ),
    ).toBe(false);
  });

  it("conflicts when only one side has a folder or the folders match", () => {
    expect(
      repoKeysConflict(
        key("https://github.com/a/b"),
        key("https://github.com/a/b/tree/main/x"),
      ),
    ).toBe(true);
    expect(
      repoKeysConflict(
        key("https://github.com/a/b/tree/main/x"),
        key("https://github.com/a/b/tree/dev/x"),
      ),
    ).toBe(true);
  });
});
