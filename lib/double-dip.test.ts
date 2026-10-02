import { describe, expect, it } from "bun:test";
import { normaliseRepoUrl, toEntries } from "./double-dip";

// The feed fetch needs Redis + network, so only the pure helpers are covered
// here. The matching loop is exercised through the exported normaliser.
describe("normaliseRepoUrl", () => {
  it("treats the same repo as identical across cosmetic differences", () => {
    const expected = "github.com/bluefeng2/simple-esc";
    for (const variant of [
      "https://github.com/bluefeng2/Simple-ESC",
      "https://github.com/bluefeng2/Simple-ESC/",
      "https://github.com/bluefeng2/Simple-ESC.git",
      "http://github.com/bluefeng2/simple-esc",
      "https://GitHub.com/bluefeng2/simple-esc/",
      "github.com/bluefeng2/simple-esc",
    ]) {
      expect(normaliseRepoUrl(variant)).toBe(expected);
    }
  });

  it("keeps genuinely different repos apart", () => {
    const a = normaliseRepoUrl("https://github.com/bluefeng2/Simple-ESC");
    const b = normaliseRepoUrl("https://github.com/bluefeng2/other-repo");
    const c = normaliseRepoUrl("https://github.com/someone-else/Simple-ESC");
    expect(a).not.toBe(b);
    expect(a).not.toBe(c);
  });

  it("returns null for absent or unusable input", () => {
    for (const bad of [null, "", "   ", "https://", "not a url", "https://github.com/"]) {
      expect(normaliseRepoUrl(bad)).toBeNull();
    }
  });

  it("preserves path case-insensitively but keeps the path", () => {
    expect(normaliseRepoUrl("https://github.com/User/Repo")).toBe(
      "github.com/user/repo",
    );
  });
});

describe("toEntries", () => {
  it("drops rows without a usable id and coerces field types", () => {
    const rows = toEntries([
      {
        id: "rec1",
        ysws: "Stardance",
        approved_at: 1788998400,
        code_url: "https://github.com/a/b",
        demo_url: null,
        github_username: "a",
        hours: 7,
      },
      { ysws: "no id" },
      "not an object",
      null,
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.ysws).toBe("Stardance");
    expect(rows[0]?.hours).toBe(7);
    expect(rows[0]?.demo_url).toBeNull();
  });

  it("returns empty for a non-array payload", () => {
    expect(toEntries(null)).toEqual([]);
    expect(toEntries({ error: "nope" })).toEqual([]);
  });
});