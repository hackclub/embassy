import { describe, expect, it } from "bun:test";

/**
 * `safeNext` guards the only redirect in the app whose target comes from user
 * input (`?next=` on /welcome).
 *
 * Duplicated rather than imported: the real function is module-private inside a
 * server component that imports `next/navigation` and `@/auth`, neither of which
 * loads under `bun test`. Keep in sync with the source.
 */
function safeNext(raw: string | undefined): string {
  if (!raw) return "/me";
  // Cheap rejects first, so the parser only ever sees plausible candidates.
  if (!raw.startsWith("/") || raw.startsWith("//")) return "/me";
  let url: URL;
  try {
    url = new URL(raw, "https://embassy.invalid");
  } catch {
    return "/me";
  }
  if (url.origin !== "https://embassy.invalid") return "/me";
  // Never bounce back onto /welcome: that would re-ask the question forever.
  if (url.pathname === "/welcome") return "/me";
  // Re-emit the parsed form so `\` and dot segments are already normalised.
  return `${url.pathname}${url.search}${url.hash}`;
}

const SITE = "https://embassy.hackclub.com";

describe("safeNext", () => {
  it("falls back to /me when absent or empty", () => {
    expect(safeNext(undefined)).toBe("/me");
    expect(safeNext("")).toBe("/me");
  });

  // The bug this guards: browsers resolve `\` as `/` for special schemes, so a
  // `startsWith("//")` check alone lets `/\evil.com` through and
  // `Location: /\evil.com` navigates off-origin.
  it("rejects every backslash form of a protocol-relative URL", () => {
    for (const raw of [
      "/\\evil.com",
      "/\\\\evil.com",
      "/\\/evil.com",
      "/\\@evil.com",
      "\\\\evil.com",
    ]) {
      expect(safeNext(raw)).toBe("/me");
    }
  });

  it("rejects absolute, protocol-relative and non-http URLs", () => {
    for (const raw of [
      "//evil.com",
      "//evil.com/me",
      "https://evil.com",
      "http://evil.com",
      "javascript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
    ]) {
      expect(safeNext(raw)).toBe("/me");
    }
  });

  it("never bounces back onto /welcome (infinite question loop)", () => {
    expect(safeNext("/welcome")).toBe("/me");
    expect(safeNext("/welcome?next=/welcome")).toBe("/me");
    expect(safeNext("/welcome#x")).toBe("/me");
  });

  it("keeps legitimate same-origin destinations intact", () => {
    expect(safeNext("/me")).toBe("/me");
    expect(safeNext("/me?tab=projects")).toBe("/me?tab=projects");
    expect(safeNext("/admin/projects")).toBe("/admin/projects");
    expect(safeNext("/me#top")).toBe("/me#top");
    // Percent-encoded stays put rather than being decoded into a separator.
    expect(safeNext("/%5Cevil.com")).toBe("/%5Cevil.com");
  });

  it("normalises dot segments instead of emitting them", () => {
    expect(safeNext("/../../etc")).toBe("/etc");
  });

  // The property that actually matters: whatever comes out is safe to use as a
  // Location header against the real site origin.
  it("no input produces an off-origin destination", () => {
    const hostile = [
      undefined, "", "/me", "//evil.com", "/\\evil.com", "/\\\\evil.com",
      "/\\/evil.com", "/%5C%5Cevil.com", "https://evil.com", "///evil.com",
      "/\\.evil.com", "javascript:alert(1)", "/welcome", "/../../x",
      "\\\\\\\\evil.com", "/\t/evil.com", "/ /evil.com",
    ];
    for (const raw of hostile) {
      const resolved = new URL(safeNext(raw), SITE);
      expect(resolved.origin).toBe(SITE);
    }
  });
});
