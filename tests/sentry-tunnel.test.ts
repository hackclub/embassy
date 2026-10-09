import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");

const NEXT_CONFIG = readFileSync(join(ROOT, "next.config.ts"), "utf8");
const PROXY = readFileSync(join(ROOT, "proxy.ts"), "utf8");
const SECURITY_HEADERS = readFileSync(join(ROOT, "lib/security-headers.ts"), "utf8");
const INSTRUMENTATION_CLIENT = readFileSync(join(ROOT, "instrumentation-client.ts"), "utf8");
const ENV_EXAMPLE = readFileSync(join(ROOT, ".env.example"), "utf8");

describe("the browser tunnel is enabled", () => {
  it("configures the tunnel route", () => {
    expect(NEXT_CONFIG).toMatch(/^\s*tunnelRoute:\s*"\/monitoring"\s*,/m);
  });

  it("is not left commented out", () => {
    // A commented tunnelRoute leaves every other guard here green while nothing
    // reaches Sentry, which is exactly how client errors went missing before.
    expect(NEXT_CONFIG).not.toMatch(/^\s*\/\/\s*tunnelRoute:/m);
  });
});

describe("the tunnel path is reachable without a session", () => {
  const publicPaths = PROXY.slice(
    PROXY.indexOf("const PUBLIC_PATHS"),
    PROXY.indexOf("const STATIC_ASSET_PATTERN"),
  );

  it("lists the tunnel route", () => {
    expect(publicPaths.length).toBeGreaterThan(0);
    expect(publicPaths).toContain('"/monitoring"');
  });

  it("is not commented out of that list", () => {
    expect(publicPaths).not.toMatch(/\/\/\s*"\/monitoring"/);
  });
});

describe("the tunnel request is allowed by the CSP", () => {
  it("posts same-origin, so connect-src keeps 'self'", () => {
    expect(SECURITY_HEADERS).toContain("connect-src 'self'");
  });

  it("keeps the DSN origin for DSNs the SDK does not tunnel", () => {
    // Only Sentry SaaS DSNs are tunnelled; anything else still posts straight to
    // the ingest host the rewrite would otherwise have replaced.
    expect(PROXY).toContain("sentryDsn:");
    expect(SECURITY_HEADERS).toContain("sentryOrigin");
  });
});

describe("the browser still has the DSN it needs to build the tunnel target", () => {
  it("documents both DSNs", () => {
    expect(ENV_EXAMPLE).toContain('SENTRY_DSN=""');
    expect(ENV_EXAMPLE).toContain('NEXT_PUBLIC_SENTRY_DSN=""');
  });

  it("initialises the client with the browser DSN", () => {
    expect(INSTRUMENTATION_CLIENT).toContain("NEXT_PUBLIC_SENTRY_DSN");
  });
});
