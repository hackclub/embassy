import assert from "node:assert/strict";
const url = new URL(process.env.REDIS_URL ?? "");
assert.equal(url.hostname, "127.0.0.1");
assert.equal(process.env.ALLOW_DISPOSABLE_REDIS_TEST, "embassy-audit-redis");
const { redis } = await import("../lib/redis");
const { rateLimitIdentifier } = await import("../lib/rate-limit");
try {
  const config = { windowMs: 60000, maxRequests: 3, keyPrefix: `integration-${crypto.randomUUID()}`, failClosed: true };
  const results = await Promise.all(Array.from({ length: 10 }, () => rateLimitIdentifier("same-user", config)));
  assert.equal(results.filter(r => r.allowed).length, 3);
  assert.ok(results.every(r => !r.degraded && r.resetTime > Date.now()));
  console.log("Redis: concurrent quota enforcement passed");
} finally { redis.disconnect(); }
