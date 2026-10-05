import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const API_ROOT = join(import.meta.dir, "..", "app", "api");

const AUTH_MARKERS = [
  "getCurrentUser",
  "createHandler",
  "getServerSession",
  "timingSafeEqual",
];

const KNOWN_PUBLIC: Record<string, string> = {
  "auth/[...nextauth]": "Auth.js-owned signin/signout handlers",
  logout:
    "ends the caller's own session and reads nothing; POST-only with a same-origin check, and GET defers to Auth.js' CSRF-checked confirm page",
  health: "unauthenticated liveness probe",
  "images/[prefix]/[userId]/[file]":
    "public delivery of unguessable random keys (32-hex filename) with a strict segment whitelist",
  "uploads/mint": "retired route returning unconditional 410",
  feedback:
    "anonymous feedback by design: rate-limited, Redis NX-deduped, 2KB body cap; reads are ADMIN-gated",
  "avatar/[userId]/[rev]":
    "caching proxy for Slack avatars, which are already rendered publicly on the leaderboard; `private` cache headers, 512KB cap, both path segments regex-validated. TODO(owner): confirm no PII-bearing avatar source is ever pointed at this.",
};

function routeDirs(dir: string, base = ""): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const rel = base ? `${base}/${entry}` : entry;
    if (statSync(full).isDirectory()) {
      out.push(...routeDirs(full, rel));
    } else if (entry === "route.ts") {
      out.push(base);
    }
  }
  return out;
}

describe("api auth coverage", () => {
  const dirs = routeDirs(API_ROOT);
  expect(dirs.length).toBeGreaterThan(0);

  for (const dir of dirs) {
    test(`/${dir} authenticates or documents its exception`, () => {
      const source = readFileSync(join(API_ROOT, dir, "route.ts"), "utf8");
      const authed = AUTH_MARKERS.some((marker) => source.includes(marker));
      const documented = dir in KNOWN_PUBLIC;
      expect(
        authed || documented,
        `app/api/${dir}/route.ts has no auth marker and is not in KNOWN_PUBLIC. ` +
          `Add session/webhook auth, or document the public-by-design reason in tests/api-auth-coverage.test.ts.`,
      ).toBe(true);
    });
  }

  test("KNOWN_PUBLIC has no stale entries", () => {
    const dirs = new Set(routeDirs(API_ROOT));
    for (const known of Object.keys(KNOWN_PUBLIC)) {
      expect(dirs.has(known), `KNOWN_PUBLIC lists "${known}" but the route no longer exists`).toBe(
        true,
      );
    }
  });
});
