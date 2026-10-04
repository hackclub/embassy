import { describe, expect, it } from "bun:test";
import { safeNext } from "./safe-next";

const SITE = "https://embassy.hackclub.com";

describe("safeNext", () => {
  it("falls back when absent or empty", () => {
    expect(safeNext(undefined)).toBe("/me");
    expect(safeNext(null)).toBe("/me");
    expect(safeNext("")).toBe("/me");
  });

  it("honours an explicit fallback", () => {
    expect(safeNext("https://evil.com", "/")).toBe("/");
    expect(safeNext("/me", "/")).toBe("/me");
  });

  // The bug this guards: browsers resolve `\` as `/` for special schemes, so a
  // `startsWith("//")` check alone lets `/\evil.com` through and
  // `Location: /\evil.com` navigates off-origin. Both redirect consumers
  // (/welcome and the OAuth popup-close page) go through this one function.
  it("rejects every backslash form of a protocol-relative URL", () => {
    for (const raw of ["/\\evil.com", "/\\\\evil.com", "\\/evil.com", "/\\@evil.com", "\\\\evil.com"]) {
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
    // The popup-close flow: sign-in starts from a path with a query and a hash.
    expect(safeNext("/me?tab=log#recent")).toBe("/me?tab=log#recent");
    // Percent-encoded stays put rather than being decoded into a separator.
    expect(safeNext("/%5Cevil.com")).toBe("/%5Cevil.com");
  });

  it("normalises dot segments instead of emitting them", () => {
    expect(safeNext("/../../etc")).toBe("/etc");
  });

  // The property that actually matters: whatever comes out is safe to use as a
  // Location header (or an href) against the real site origin.
  it("no input produces an off-origin destination", () => {
    const hostile = [
      undefined, null, "", "/me", "//evil.com", "/\\evil.com", "/\\\\evil.com",
      "\\/evil.com", "/%5C%5Cevil.com", "https://evil.com", "///evil.com",
      "/\\.evil.com", "javascript:alert(1)", "/welcome", "/../../x",
      "\\\\\\\\evil.com", "/\t/evil.com", "/ /evil.com",
    ];
    for (const raw of hostile) {
      const resolved = new URL(safeNext(raw), SITE);
      expect(resolved.origin).toBe(SITE);
    }
  });
});
