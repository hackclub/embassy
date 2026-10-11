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

  it("the jwt callback does not gate the read on a flag or a trigger", () => {
    const jwt = jwtCallback();
    expect(jwt).not.toContain("trigger");
    expect(jwt).not.toContain("seeded");
    expect(jwt).not.toContain("DiscoverySourceChecked");
  });

  it("the discovery form navigates without waiting on the session value", () => {
    const form = readFileSync(
      join(ROOT, "app/(site)/welcome/WelcomeForm.tsx"),
      "utf8",
    );
    expect(form).toContain("update()");
    expect(form).not.toMatch(/if\s*\(!session\)/);
  });

  it("the proxy gate reads the session value rather than the raw token", () => {
    const proxy = readFileSync(join(ROOT, "proxy.ts"), "utf8");
    expect(proxy).toContain("!session.user.discoverySource");
  });
});