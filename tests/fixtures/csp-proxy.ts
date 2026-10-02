import { expect, mock } from "bun:test";
import { NextRequest } from "next/server";
// Real auth loads Prisma; this fixture tests only the proxy header boundary.
mock.module("../../auth", () => ({ auth: async () => null }));
mock.module("../../lib/bypass", () => ({ isAuthBypassEnabled: () => false }));
const { proxy } = await import("../../proxy");
process.env.R2_PUBLIC_URL = "https://images.example.test/uploads";
process.env.NEXT_PUBLIC_SENTRY_DSN = "https://key@telemetry.example.test/123";
const request = () => new NextRequest("http://localhost/", {
  headers: { "x-nonce": "attacker", "content-security-policy": "script-src *", "x-request-id": "test-request" },
});
const response = await proxy(request());
const report = response.headers.get("content-security-policy-report-only");
// The nonce policy is now enforced, not merely reported. It still contains
// `frame-ancestors 'none'`, so this is a strict superset of the old baseline.
const enforced = response.headers.get("content-security-policy");
expect(enforced).toBe(report);
expect(enforced).toContain("'strict-dynamic'");
expect(enforced).toContain("frame-ancestors 'none'");
const nonce = response.headers.get("x-middleware-request-x-nonce");
expect(nonce).toBeTruthy();
expect(nonce).not.toBe("attacker");
expect(report).toContain(`'nonce-${nonce}'`);
expect(report).toContain("https://images.example.test");
expect(report).toContain("https://telemetry.example.test");
expect(response.headers.get("x-middleware-request-content-security-policy")).toBe(report);
expect(response.headers.get("x-request-id")).toBe("test-request");
const second = await proxy(request());
expect(second.headers.get("x-middleware-request-x-nonce")).not.toBe(nonce);
const redirect = await proxy(new NextRequest("http://localhost/admin"));
expect(redirect.status).toBe(307);
expect(redirect.headers.get("location")).toContain("/api/auth/signin");
expect(redirect.headers.get("content-security-policy-report-only")).toContain("'strict-dynamic'");
expect(redirect.headers.get("content-security-policy")).toBe(
  redirect.headers.get("content-security-policy-report-only"),
);
