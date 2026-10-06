import assert from "node:assert/strict";
import { mock } from "bun:test";

const calls: string[] = [];
let allowed = false;

mock.module("../../lib/rate-limit", () => ({
  RATE_LIMITS: { feedback: {}, feedbackRead: {} },
  rateLimit: async () => {
    calls.push("rateLimit");
    return { allowed, remaining: 0, resetTime: Date.now() + 1000, totalRequests: 99 };
  },
  createRateLimitResponse: () =>
    new Response(JSON.stringify({ error: "Rate limit exceeded" }), { status: 429 }),
}));

mock.module("../../lib/org", () => ({
  getCurrentUserWithRole: async () => {
    calls.push("getCurrentUserWithRole");
    return null;
  },
  hasRole: () => false,
}));

const { GET } = await import("../../app/api/feedback/route");

assert.deepEqual(calls, [], "module load must not touch the session or the limiter");

const limited = await GET(new Request("http://localhost/api/feedback"));
assert.equal(limited.status, 429, "a rate-limited caller must get 429");
assert.deepEqual(
  calls,
  ["rateLimit"],
  "the rate limit must be the only thing that runs before the rejection",
);

calls.length = 0;
allowed = true;
const forbidden = await GET(new Request("http://localhost/api/feedback"));
assert.equal(forbidden.status, 403, "a caller inside quota still gets 403");
assert.deepEqual(
  calls,
  ["rateLimit", "getCurrentUserWithRole"],
  "the session is resolved only after the caller is inside quota",
);

console.log("Feedback GET order checks passed");