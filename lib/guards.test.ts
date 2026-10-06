import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const REPO_ROOT = new URL("../", import.meta.url).pathname;

function read(relativePath: string): string {
  return readFileSync(join(REPO_ROOT, relativePath), "utf8");
}

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(join(REPO_ROOT, dir))) {
    if (entry === "node_modules" || entry.startsWith(".")) continue;
    const path = `${dir}/${entry}`;
    if (statSync(join(REPO_ROOT, path)).isDirectory()) out.push(...walk(path));
    else if (/\.(ts|tsx)$/.test(entry)) out.push(path);
  }
  return out;
}

function adminHome(): string {
  const match = read("lib/guards.ts").match(/const ADMIN_HOME = "([^"]+)"/);
  if (!match) throw new Error("lib/guards.ts no longer declares ADMIN_HOME");
  return match[1]!;
}

function guardedPages(): string[] {
  return walk("app").filter((path) => {
    const source = read(path);
    return (
      /from ["']@\/lib\/guards["']/.test(source) &&
      /require(AdminPage|SuperadminPage|Role)\(/.test(source)
    );
  });
}

describe("admin guard redirect target", () => {
  it("redirects somewhere a signed-in participant can load", () => {
    expect(adminHome()).toBe("/me");
  });

  it("is not itself behind a role guard, so no redirect loop is possible", () => {
    const destination = adminHome();
    const guarded = guardedPages();
    for (const path of guarded) {
      expect(path.startsWith("app/(admin)/admin/")).toBe(true);
    }
    expect(guarded.length).toBeGreaterThan(0);

    const segment = destination.replace(/^\//, "");
    const destinationFiles = walk("app").filter((p) => p.includes(`/${segment}/`));
    expect(destinationFiles.length).toBeGreaterThan(0);
    for (const path of destinationFiles) {
      expect({ path, guarded: guarded.includes(path) }).toEqual({ path, guarded: false });
    }
    expect(destinationFiles).toContain(`app/(site)/${segment}/page.tsx`);
  });
});