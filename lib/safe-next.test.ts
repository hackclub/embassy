import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { safeNext } from "./safe-next";

const SITE = "https://embassy.hackclub.com";

/**
 * The two `?next=` consumers, read as text.
 *
 * safeNext being correct is necessary but not sufficient: these pages each fed
 * its result to a redirect, and popup-close used to carry its own
 * `startsWith("/") && !startsWith("//")` copy — byte-identical minus the
 * backslash case that made it wrong. The bug was never in this module, it was
 * in a caller bypassing it, so the invariant has to be asserted against the
 * callers' source, not described in a comment here.
 */
const CONSUMERS = [
  "../app/(site)/welcome/page.tsx",
  "../app/auth/popup-close/page.tsx",
] as const;

function readConsumer(relativePath: string): string {
  return readFileSync(fileURLToPath(new URL(relativePath, import.meta.url)), "utf8");
}

/**
 * Strip comments and string literals before scanning a consumer.
 *
 * Two traps, both of which a regex gets wrong:
 *
 * 1. These pages carry comments that name the very pattern being banned (the
 *    popup-close comment explains the `startsWith("//")` bug it removed), so a
 *    substring search would fail on prose documenting the fix.
 * 2. A comment stripper that is not string-aware is itself defeated by the
 *    pattern: in `!x.startsWith("//")` the first `//` is *inside a string*, so
 *    a naive strip-to-end-of-line eats the evidence and the guard passes.
 *
 * That second trap was not theoretical — this test was mutation-checked by
 * re-introducing the hand-rolled check, and the naive version stayed green.
 * So: scan character by character, blanking comments and string bodies, which
 * leaves only identifiers and operators. The import check below deliberately
 * runs on the raw text instead, since a module specifier is a string.
 */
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

  // The bug this guards: browsers resolve `\` as `/` for special schemes, so a
  // `startsWith("//")` check alone lets `/\evil.com` through and
  // `Location: /\evil.com` navigates off-origin. Both redirect consumers
  // (/welcome and the OAuth popup-close page) go through this one function —
  // an assertion on their source, below, rather than a promise.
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

  // What the comment above used to assert as fact. A comment cannot fail; these
  // can. Each pattern is a way the open redirect came back the last time:
  // re-declaring the validator locally, or re-inlining the two string checks
  // that the URL parser exists to replace.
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

  // Imports the module and calls it, but still redirects the raw param would
  // pass the two checks above. Every read of `?next=` has to be the argument of
  // a safeNext call and nothing else.
  it("no consumer reads the raw ?next= param outside safeNext", () => {
    for (const path of CONSUMERS) {
      const source = readConsumer(path);
      const reads = source.match(/\.get\(\s*["']next["']\s*\)/g) ?? [];
      const wrapped =
        source.match(/safeNext\([^)]*\.get\(\s*["']next["']\s*\)/g) ?? [];
      expect({ path, unwrapped: reads.length - wrapped.length }).toEqual({
        path,
        unwrapped: 0,
      });
    }
  });
});
