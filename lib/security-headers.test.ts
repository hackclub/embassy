import { describe, expect, it } from "bun:test";
import { fileURLToPath } from "node:url";
import { contentSecurityPolicy } from "./security-headers";

function directive(policy: string, name: string) {
  return policy.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${name} `));
}

describe("nonce CSP", () => {
  it("keeps script nonces strict without blocking existing inline UI styles", () => {
    const policy = contentSecurityPolicy("request-nonce", false);
    expect(directive(policy, "script-src")).toBe("script-src 'self' 'nonce-request-nonce' 'strict-dynamic'");
    expect(directive(policy, "script-src-elem")).toBe("script-src-elem 'self' 'nonce-request-nonce'");
    expect(directive(policy, "style-src")).toBe("style-src 'self' 'unsafe-inline'");
    expect(policy).not.toContain("unsafe-eval");
  });

  it("allows only the configured HTTPS upload and browser Sentry origins", () => {
    const policy = contentSecurityPolicy("request-nonce", false, {
      imageUrl: "https://images.example.test/uploads/",
      sentryDsn: "https://public-key@telemetry.example.test/123",
    });
    expect(directive(policy, "img-src")).toContain("https://images.example.test");
    expect(directive(policy, "connect-src")).toBe("connect-src 'self' https://telemetry.example.test");
    expect(policy).not.toContain("public-key");
    expect(policy).not.toContain("/uploads");
  });

  it("does not interpolate unsafe or malformed origin configuration", () => {
    for (const url of ["https://safe.test;script-src/", "http://insecure.test", "data:text/plain,test", "not a URL", "https://user:password@private.test/path"]) {
      const policy = contentSecurityPolicy("request-nonce", false, { imageUrl: url });
      expect(directive(policy, "img-src")).toBe("img-src 'self' blob: data: https://*.hackclub.com https://*.hackclub-assets.com https://avatars.githubusercontent.com https://lh3.googleusercontent.com https://authjs.dev");
    }
  });

  it("permits dev eval and HMR but never upgrades local HTTP requests", () => {
    const policy = contentSecurityPolicy("request-nonce", true);
    expect(directive(policy, "script-src")).toContain("'unsafe-eval'");
    expect(directive(policy, "connect-src")).toBe("connect-src 'self' ws: wss:");
    expect(policy).not.toContain("upgrade-insecure-requests");
  });

  it("forwards a fresh nonce for rendering but only reports unverified restrictions", async () => {
    const child = Bun.spawn([process.execPath, "--no-env-file", fileURLToPath(new URL("../tests/fixtures/csp-proxy.ts", import.meta.url))], {
      env: { PATH: process.env.PATH, NODE_ENV: "test" }, stdout: "pipe", stderr: "pipe",
    });
    const [exit, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()]);
    expect(stderr).toBe("");
    expect(exit).toBe(0);
  });

  it("waits for a request before rendering the root layout", async () => {
    const child = Bun.spawn([process.execPath, "--no-env-file", fileURLToPath(new URL("../tests/fixtures/csp-layout.ts", import.meta.url))], {
      env: { PATH: process.env.PATH, NODE_ENV: "test" }, stdout: "pipe", stderr: "pipe",
    });
    const [exit, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()]);
    expect(stderr).toBe("");
    expect(exit).toBe(0);
  });
});
