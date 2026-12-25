import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { safeNext } from "./safe-next";

const SITE = "https://embassy.hackclub.com";

const CONSUMERS = [
  "../app/(site)/welcome/page.tsx",
  "../app/auth/popup-close/page.tsx",
  "../app/auth/signin/page.tsx",
] as const;

function readConsumer(relativePath: string): string {
  return readFileSync(fileURLToPath(new URL(relativePath, import.meta.url)), "utf8");
}

function executable(relativePath: string): string {
  const source = readConsumer(relativePath);
  let out = "";
  let i = 0;
  while (i < source.length) {
    const ch = source[i]!;
    const next = source[i + 1];
    if (ch === "/" && next === "/") {
      while (i < source.length && source[i] !== "\n") i++;
      continue;
    }
    if (ch === "/" && next === "*") {
      i += 2;
      while (i < source.length && !(source[i] === "*" && source[i + 1] === "/")) i++;
      i += 2;
      out += " ";
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      i++;
      while (i < source.length) {
        if (source[i] === "\\") {
          i += 2;
          continue;
        }
        if (source[i] === ch) {
          i++;
          break;
        }
        i++;
      }
      out += '""';
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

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

  it("never bounces back onto /welcome by default (infinite question loop)", () => {
    expect(safeNext("/welcome")).toBe("/me");
    expect(safeNext("/welcome?next=/welcome")).toBe("/me");
    expect(safeNext("/welcome#x")).toBe("/me");
  });

  it("allows /welcome only for the sign-in page's first landing", () => {
    expect(safeNext("/welcome", "/me", { allowWelcome: true })).toBe("/welcome");
    expect(safeNext("/welcome?next=/me", "/me", { allowWelcome: true })).toBe(
      "/welcome?next=/me",
    );
    expect(safeNext("/auth/signin", "/me", { allowWelcome: true })).toBe("/me");
    expect(safeNext("//evil.com", "/me", { allowWelcome: true })).toBe("/me");
  });

  it("never bounces back onto auth helper pages (re-login loop)", () => {
    for (const raw of [
      "/auth",
      "/auth/signin",
      "/auth/signin?callbackUrl=/me",
      "/auth/signin#x",
      "/auth/popup-close",
      "/auth/popup-close?next=/me",
    ]) {
      expect(safeNext(raw)).toBe("/me");
    }
  });

  it("keeps legitimate same-origin destinations intact", () => {
    expect(safeNext("/me")).toBe("/me");
    expect(safeNext("/me?tab=projects")).toBe("/me?tab=projects");
    expect(safeNext("/admin/projects")).toBe("/admin/projects");
    expect(safeNext("/me#top")).toBe("/me#top");
    expect(safeNext("/me?tab=log#recent")).toBe("/me?tab=log#recent");
    expect(safeNext("/%5Cevil.com")).toBe("/%5Cevil.com");
  });

  it("takes an absolute URL only when it is on the given origin", () => {
    const opts = { origin: SITE };
    expect(safeNext(`${SITE}/join/abc?x=1`, "/me", opts)).toBe("/join/abc?x=1");
    for (const raw of [
      SITE,
      `${SITE}//evil.com`,
      `${SITE}.evil.com/me`,
      `${SITE}@evil.com/me`,
      "https://evil.com/me",
    ]) {
      expect(safeNext(raw, "/me", opts)).toBe("/me");
    }
  });

  it("normalises dot segments instead of emitting them", () => {
    expect(safeNext("/../../etc")).toBe("/etc");
  });

  it("neutralises dot segments that the URL parser rewrites to a leading //", () => {
    for (const raw of [
      "/.//evil.com",
      "/%2e//evil.com",
      "/a/..//evil.com",
      "/./\\\\evil.com",
      "/a/%2e%2e//evil.com",
    ]) {
      const resolved = safeNext(raw);
      expect(resolved.startsWith("//")).toBe(false);
      expect(new URL(resolved, SITE).origin).toBe(SITE);
    }
  });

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

  it("no consumer re-implements the validator or inlines a raw check", () => {
    for (const path of CONSUMERS) {
      const source = executable(path);
      expect({ path, local: /function\s+safeNext\b|const\s+safeNext\s*=/.test(source) }).toEqual({
        path,
        local: false,
      });
      expect({ path, raw: source.includes('startsWith("")') }).toEqual({ path, raw: false });
      expect({ path, rawBackslash: source.includes('startsWith("/")') }).toEqual({
        path,
        rawBackslash: false,
      });
    }
  });

  it("every consumer imports safeNext from the module under test", () => {
    for (const path of CONSUMERS) {
      expect(readConsumer(path)).toMatch(/from\s+["']@\/lib\/safe-next["']/);
    }
  });

  it("no consumer reads the raw ?next=/?callbackUrl= param outside safeNext", () => {
    for (const path of CONSUMERS) {
      const source = readConsumer(path);
      const reads =
        source.match(/\.get\(\s*["'](?:next|callbackUrl)["']\s*\)/g) ?? [];
      const inline =
        source.match(
          /safeNext\([^()]*\.get\(\s*["'](?:next|callbackUrl)["']\s*\)/g,
        ) ?? [];
      const aliases = new Set(
        [...source.matchAll(/const\s+(\w+)\s*=\s*[^;]*?\.get\(\s*["'](?:next|callbackUrl)["']\s*\)/g)].map(
          (m) => m[1],
        ),
      );
      const aliased = [...source.matchAll(/safeNext\(\s*(\w+)\s*[,)]/g)]
        .map((m) => m[1])
        .filter((name) => aliases.has(name)).length;
      expect({ path, unwrapped: reads.length - inline.length - aliased }).toEqual({
        path,
        unwrapped: 0,
      });
    }
  });
});
