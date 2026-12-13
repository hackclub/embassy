import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const apiRoot = join(import.meta.dir, "..", "app", "api");

const authMarkers = [
  "getCurrentUser",
  "getActiveUser",
  "createHandler",
  "createReviewWebhookHandler",
  "getServerSession",
  "timingSafeEqual",
  "authenticateMcpRequest",
];

const knownPublic: Record<string, string> = {
  "auth/[...nextauth]": "Auth.js-owned signin/signout handlers",
  logout:
    "ends the caller's own session and reads nothing; POST-only with a same-origin check, and GET defers to Auth.js' CSRF-checked confirm page",
  health: "unauthenticated liveness probe",
  "v1/queue":
    "public aggregate counts only (total projects and how many sit in each awaiting-review state) plus the age of the oldest queued project in whole hours; no titles, ids, names, or per-user data. Rate-limited, no-store, and the fraud-review tier is exposed only as a count by explicit decision of the project owner",
  "images/[prefix]/[userId]/[file]":
    "public delivery of unguessable random keys (32-hex filename) with a strict segment whitelist",
  "uploads/mint": "retired route returning unconditional 410",
  feedback:
    "anonymous feedback by design: rate-limited, Redis NX-deduped, 2KB body cap; reads are ADMIN-gated",
  visits:
    "anonymous page-view beacon, write-only: it stores the current path against a random first-party visitor cookie and never reads anything back. Paths under /admin, /api, /auth, /track and /recipient are rejected, there is no IP or user agent column, and the only reader is the ADMIN-gated analytics page",
  "avatar/[userId]/[rev]":
    "caching proxy for Slack avatars, which are already rendered publicly on the leaderboard; `private` cache headers, 512KB cap, both path segments regex-validated. The source is resolved and pinned by lib/avatar.ts, so only public addresses are dialled. The PII question it carried is answered by the test below, not by a comment.",
  "webhooks/slack/interactivity":
    "Slack signs every request with SLACK_SIGNING_SECRET; lib/slack-interactivity.ts verifies the HMAC and rejects timestamps older than five minutes before any work runs",
  "webhooks/slack/events":
    "Slack signs every request with SLACK_SIGNING_SECRET; the route verifies the HMAC and timestamp before dispatch, answers url_verification, and the handler answers only Slack ids in SLACK_AI_ALLOWED_SLACK_IDS",
  "thesis/hackatime":
    "signed by Thesis with THESIS_SIGNING_SECRET; lib/thesis-hackatime.ts checks the HMAC with timingSafeEqual, the five minute window and replays before any lookup, and the route answers 404 when the Thesis env is blank",
  "slack/consent":
    "verified by a signed, single-use consent token; lib/slack-consent-token.ts uses timingSafeEqual to compare the HMAC, and the route also confirms the user exists in the database before writing consent",
  mcp: "OAuth access token or manual bearer token verified by lib/mcp/auth.ts (argon2 hash, audience, revocation, expiry and role checks). It cannot use the session cookie because MCP clients are not browsers; every request re-checks the admin role and is rate-limited per token.",
  "oauth/register":
    "dynamic client registration is public by design (RFC 7591), rate-limited, and only stores a name plus exact redirect URIs validated by lib/mcp/oauth/clients.ts; it grants no access without an admin approving the consent screen",
  "oauth/token":
    "the token endpoint authenticates the authorization code or rotating refresh token (SHA-256 hash lookup, PKCE, client and resource binding, admin role re-check); public clients have no secret by design",
  "thesis/v1/[...path]":
    "signed server-to-server calls from Thesis; lib/thesisAdmin/verify.ts checks the HMAC (constant-time), a 300 second clock window and a database-backed nonce before any routing, and the API answers 404 when THESIS_ADMIN_SECRETS is blank",
  "oauth/revoke":
    "revocation only accepts a matching client_id and token hash, returns 200 for unknown tokens, and can only revoke the caller's own OAuth tokens",
};

const avatarRoute = "avatar/[userId]/[rev]";

const piiBearingImageFields = [
  "photoUrl",
  "recipientPhoto",
  "passportPhoto",
  "idPhoto",
  "birthCertificate",
];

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
  const dirs = routeDirs(apiRoot);
  expect(dirs.length).toBeGreaterThan(0);

  for (const dir of dirs) {
    test(`/${dir} authenticates or documents its exception`, () => {
      const source = readFileSync(join(apiRoot, dir, "route.ts"), "utf8");
      const authed = authMarkers.some((marker) => source.includes(marker));
      const documented = dir in knownPublic;
      expect(
        authed || documented,
        `app/api/${dir}/route.ts has no auth marker and is not in knownPublic. ` +
          `Add session/webhook auth, or document the public-by-design reason in tests/api-auth-coverage.test.ts.`,
      ).toBe(true);
    });
  }

  test("every webhook route is reachable without a session", () => {
    const proxySource = readFileSync(join(import.meta.dir, "..", "proxy.ts"), "utf8");
    for (const dir of routeDirs(join(apiRoot, "webhooks"))) {
      expect(
        proxySource.includes(`"/api/webhooks/${dir}"`),
        `proxy.ts must list /api/webhooks/${dir} in publicPaths, or Slack and ARI calls get redirected to sign-in`,
      ).toBe(true);
    }
  });

  test("the thesis budget feed is reachable without a session", () => {
    const proxySource = readFileSync(join(import.meta.dir, "..", "proxy.ts"), "utf8");
    expect(
      proxySource.includes('"/api/v1/budget"'),
      "proxy.ts must list /api/v1/budget in publicPaths, or Thesis's server-to-server call is redirected to sign-in before the route can check the bearer token",
    ).toBe(true);
  });

  test("the thesis admin api is reachable without a session", () => {
    const proxySource = readFileSync(join(import.meta.dir, "..", "proxy.ts"), "utf8");
    expect(
      proxySource.includes('"/api/thesis/v1"'),
      "proxy.ts must list /api/thesis/v1 in publicPaths, or Thesis's signed calls are redirected to sign-in before the route can verify the signature",
    ).toBe(true);
  });

  test("knownPublic has no stale entries", () => {
    const dirs = new Set(routeDirs(apiRoot));
    for (const known of Object.keys(knownPublic)) {
      expect(dirs.has(known), `knownPublic lists "${known}" but the route no longer exists`).toBe(
        true,
      );
    }
  });

  test("knownPublic carries no unresolved TODO", () => {
    for (const [route, reason] of Object.entries(knownPublic)) {
      expect(
        /TODO|FIXME|XXX/.test(reason),
        `knownPublic["${route}"] carries an unresolved marker: ${reason}`,
      ).toBe(false);
    }
  });
});

describe("the avatar proxy only ever renders a Slack or OAuth profile image", () => {
  const routeSource = readFileSync(join(apiRoot, avatarRoute, "route.ts"), "utf8");
  const avatarSource = readFileSync(
    join(import.meta.dir, "..", "lib", "avatar.ts"),
    "utf8",
  );
  const slackSource = readFileSync(
    join(import.meta.dir, "..", "lib", "slack-avatar.ts"),
    "utf8",
  );
  const authSource = readFileSync(join(import.meta.dir, "..", "auth.ts"), "utf8");

  test("the only columns it reads from User are image and slackId", () => {
    expect(routeSource).toContain("select: { image: true, slackId: true }");
    expect(
      /prisma\.[a-zA-Z]+\.[a-zA-Z]+\(\{[\s\S]{0,200}select:\s*\{([^}]*)\}/.exec(routeSource),
      "the route must have exactly one narrow User select",
    ).not.toBeNull();
  });

  test("the source is exactly user.image falling back to the Slack avatar cache", () => {
    expect(avatarSource).toContain("user.image ?? slackAvatarUrl(user.slackId)");
  });

  test("the Slack fallback is a fixed public host, not a stored URL", () => {
    expect(slackSource).toContain("const CACHET_BASE = \"https://cachet.dunkirk.sh\"");
    expect(slackSource).not.toMatch(/photoUrl|recipient|passport/i);
  });

  test("User.image is written only from the OAuth profile picture", () => {
    // match value positions only, never the adapter's type annotation.
    const writes = [...authSource.matchAll(/image:\s*([^;,}\n]+)[,}]/g)].map((match) =>
      match[1]!.trim(),
    );
    expect(writes.length).toBeGreaterThan(0);
    for (const write of writes) {
      expect(
        // every accepted field is the OAuth profile image, one hop removed.
        /\b(p\.(avatar|picture)|(user|data|u)\.image)\b/.test(write),
        `auth.ts writes image from something unexpected: ${write}`,
      ).toBe(true);
    }
  });

  test("no PII-bearing image field is reachable from the avatar path", () => {
    for (const field of piiBearingImageFields) {
      expect(routeSource, field).not.toContain(field);
      expect(avatarSource, field).not.toContain(field);
      expect(slackSource, field).not.toContain(field);
    }
  });

  test("the route pins the resolved address rather than trusting the name", () => {
    expect(avatarSource).toContain("export async function pinPublicHost");
    expect(avatarSource).toContain("export async function fetchPinnedImage");
  });
});
