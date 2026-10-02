import { afterEach, describe, expect, it, spyOn } from "bun:test";
import { redis } from "./redis";
import { rateLimit, rateLimitIdentifier, QUOTA_LUA } from "./rate-limit";

const config = { windowMs: 60000, maxRequests: 3, keyPrefix: "test", failClosed: true };
afterEach(() => { evalSpy?.mockRestore(); });
let evalSpy: ReturnType<typeof spyOn<typeof redis, "eval">> | undefined;

describe("rate limits", () => {
  it("fails closed when quota storage is unavailable", async () => {
    evalSpy = spyOn(redis, "eval").mockRejectedValue(new Error("offline"));
    const result = await rateLimitIdentifier("user:example", config);
    expect(result.allowed).toBe(false);
    expect(result.degraded).toBe(true);
  });
  it("denies a full bucket and reports its actual reset", async () => {
    const reset = Date.now() + 10000;
    evalSpy = spyOn(redis, "eval").mockResolvedValue([4, 10000]);
    const result = await rateLimitIdentifier("user:example", config);
    expect(result.allowed).toBe(false);
    expect(result.remaining).toBe(0);
    expect(result.resetTime).toBeGreaterThanOrEqual(reset);
    expect(result.resetTime).toBeLessThanOrEqual(Date.now() + 10000);
  });
  it("allows requests below the quota", async () => {
    evalSpy = spyOn(redis, "eval").mockResolvedValue([1, 60000]);
    const result = await rateLimit(new Request("https://example.test"), config);
    expect(result.allowed).toBe(true);
    expect(result.remaining).toBe(2);
  });
  it("treats malformed quota responses as an outage", async () => {
    evalSpy = spyOn(redis, "eval").mockResolvedValue(null);
    expect((await rateLimitIdentifier("user:example", config)).allowed).toBe(false);
  });

  // A bucket key can exist with no expiry (restored from a snapshot taken between
  // INCR and PEXPIRE, or written by other tooling on the prefix). PTTL then
  // returns -1, the guard reads it as an outage, and non-failClosed limits fail
  // open. Asserted on the real script, since a mock cannot see Lua.
  it("re-arms a quota window that has no expiry", async () => {
    const reachable = await redis
      .ping()
      .then(() => true)
      .catch(() => false);
    if (!reachable) return; // no Redis in this environment

    const key = "ratelimit:test:no-ttl-window";
    await redis.del(key);
    // INCR without PEXPIRE reproduces the restored-snapshot state.
    await redis.incr(key);
    expect(await redis.pttl(key)).toBe(-1);

    const [, ttl] = (await redis.eval(
      QUOTA_LUA,
      1,
      key,
      "60000",
    )) as [number, number];

    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(60000);
    // The key is now self-healing: a real window exists.
    expect(await redis.pttl(key)).toBeGreaterThan(0);

    // And a second call must count down, not reset the window.
    const [, ttl2] = (await redis.eval(
      QUOTA_LUA,
      1,
      key,
      "60000",
    )) as [number, number];
    expect(ttl2).toBeLessThanOrEqual(ttl);
    await redis.del(key);
  });
});
