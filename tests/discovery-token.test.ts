import { describe, expect, it } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const SKIP = new Set(["node_modules", ".next", ".git", "generated", ".agents"]);

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      sourceFiles(full, out);
    } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

const jwtCallback = () => {
  const src = readFileSync(join(ROOT, "auth.ts"), "utf8");
  const start = src.indexOf("async jwt(");
  const end = src.indexOf("session({");
  expect(start).toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(start);
  return src.slice(start, end);
};

describe("discoverySource is never cached in the session token", () => {
  it("no source file reintroduces a read-once flag", () => {
    const self = join(ROOT, "tests/discovery-token.test.ts");
    const offenders = sourceFiles(ROOT).filter(
      (file) =>
        file !== self &&
        readFileSync(file, "utf8").includes("discoverySourceChecked"),
    );
    expect(offenders).toEqual([]);
  });

  it("the jwt callback reads the column on every call", () => {
    expect(jwtCallback()).toContain("prisma.user.findUnique");
  });

  // The bug: the column was read once, stamped with a checked flag, and then
  // trusted by proxy.ts on every request for the life of the 30 day cookie.
  // saveDiscoveryAction writes it at runtime, so a token that remembers it stays
  // null, the proxy bounces to /welcome, /welcome redirects back, forever.
  it("the jwt callback does not gate the read on a flag or a trigger", () => {
    const jwt = jwtCallback();
    expect(jwt).not.toContain("trigger");
    expect(jwt).not.toContain("seeded");
    expect(jwt).not.toContain("DiscoverySourceChecked");
  });

  // The form must not gate navigation on the refreshed session value:
  // useSession().update() with no args sends a GET, which never triggers the
  // jwt callback refresh — the old code waited on it, got the stale null, and
  // left users stranded on this page with their answer already saved.
  it("the discovery form navigates without waiting on the session value", () => {
    const form = readFileSync(
      join(ROOT, "app/(site)/welcome/WelcomeForm.tsx"),
      "utf8",
    );
    expect(form).toContain("update()");
    // Navigation must happen in a `finally` (or unconditionally), never inside
    // a branch that requires a non-null refreshed session.
    expect(form).not.toMatch(/if\s*\(!session\)/);
  });

  it("the proxy gate reads the session value rather than the raw token", () => {
    const proxy = readFileSync(join(ROOT, "proxy.ts"), "utf8");
    expect(proxy).toContain("!session.user.discoverySource");
  });
});