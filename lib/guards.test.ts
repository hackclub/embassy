import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * `requireRole` redirects rather than rendering a denial, which is the right
 * call for a security guard (a denied page must not emit a body at all) but
 * only while the destination is somewhere the caller can actually load.
 *
 * It used not to be: the destination was `/admin`, which is itself behind
 * `requireAdminPage()`, so a PARTICIPANT asking for `/admin` got
 * `307 -> /admin -> /admin -> ...`. The tests below pin the property that makes
 * the redirect safe — the destination is outside the guarded set — rather than
 * pinning the string "/me", so moving the landing page later cannot silently
 * reintroduce the loop.
 */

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

/** The redirect target, read out of the source rather than duplicated here. */
function adminHome(): string {
  const match = read("lib/guards.ts").match(/const ADMIN_HOME = "([^"]+)"/);
  if (!match) throw new Error("lib/guards.ts no longer declares ADMIN_HOME");
  return match[1]!;
}

/** Every page that refuses to render without a role. */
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
    // `/me` is the fallback `safeNext` uses too, so an unauthorised admin
    // request lands on a real page rather than nowhere.
    expect(adminHome()).toBe("/me");
  });

  it("is not itself behind a role guard, so no redirect loop is possible", () => {
    const destination = adminHome();
    const guarded = guardedPages();
    // Every guarded page lives under /admin; the destination must not.
    for (const path of guarded) {
      expect(path.startsWith("app/(admin)/admin/")).toBe(true);
    }
    expect(guarded.length).toBeGreaterThan(0);

    // Derived from the constant rather than hardcoded, so pointing ADMIN_HOME
    // back at /admin fails here on the route files and not only on the string.
    // The whole destination route, not just its entry page: a guard on a child
    // route is still a destination that answers the same question.
    const segment = destination.replace(/^\//, "");
    const destinationFiles = walk("app").filter((p) => p.includes(`/${segment}/`));
    expect(destinationFiles.length).toBeGreaterThan(0);
    for (const path of destinationFiles) {
      expect({ path, guarded: guarded.includes(path) }).toEqual({ path, guarded: false });
    }
    expect(destinationFiles).toContain(`app/(site)/${segment}/page.tsx`);
  });
});