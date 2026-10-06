import { describe, expect, it } from "bun:test";

import { safeNext } from "@/lib/safe-next";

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

  // The guard used to be an exact compare on url.pathname, so any spelling the
  // router resolves back to /welcome got through and re-entered the loop.
  it("never bounces back onto /welcome however it is spelled", () => {
    for (const raw of [
      "/welcome/",
      "/welcome///",
      "/%77elcome",
      "/%2Fwelcome",
      "/welcome/../welcome",
    ]) {
      expect(safeNext(raw)).toBe("/me");
    }
  });

  it("does not send anyone back through the auth endpoints", () => {
    for (const raw of [
      "/api/auth/signin",
      "/api/auth/signin?callbackUrl=/me",
      "/api/auth/callback/hackclub",
      "/api/auth/session",
    ]) {
      expect(safeNext(raw)).toBe("/me");
    }
  });

  it("falls back rather than throwing on malformed percent encoding", () => {
    expect(safeNext("/%E0%A4%A")).toBe("/me");
    expect(safeNext("/%")).toBe("/me");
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
