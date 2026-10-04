import { afterEach, describe, expect, it, spyOn } from "bun:test";
import { redis } from "./redis";
import {
  rateLimit,
  rateLimitIdentifier,
  QUOTA_LUA,
  __resetLocalQuotas,
} from "./rate-limit";

const config = { windowMs: 60000, maxRequests: 3, keyPrefix: "test" };
afterEach(() => {
  evalSpy?.mockRestore();
  __resetLocalQuotas();
});
let evalSpy: ReturnType<typeof spyOn<typeof redis, "eval">> | undefined;

describe("rate limits", () => {
  // An outage in the quota store must not be the cheapest way to remove a
  // limit. The limiter used to fail *open* here (failClosed defaulted to false),
  // so a Redis blip silently removed throttling from every bucket that had not
  // opted in -- which was all but three of them, including `auth` and `orders`.
  // It now degrades to an in-process quota: still enforced, just per process.
  it("still enforces the quota when quota storage is unavailable", async () => {
    evalSpy = spyOn(redis, "eval").mockRejectedValue(new Error("offline"));
    __resetLocalQuotas();

    const underQuota = [];
    for (let i = 0; i < config.maxRequests; i++) {
      underQuota.push(await rateLimitIdentifier("user:example", config));
    }
    expect(underQuota.every((r) => r.allowed)).toBe(true);
    expect(underQuota.every((r) => r.degraded)).toBe(true);

    // The bucket still fills, so the abuse ceiling survives the outage.
    const overQuota = await rateLimitIdentifier("user:example", config);
    expect(overQuota.allowed).toBe(false);
    expect(overQuota.degraded).toBe(true);
  });

  it("counts degraded usage per identifier, not globally", async () => {
    evalSpy = spyOn(redis, "eval").mockRejectedValue(new Error("offline"));
    __resetLocalQuotas();
    for (let i = 0; i < config.maxRequests; i++) {
      await rateLimitIdentifier("user:a", config);
    }
    // A different caller must not inherit a's exhausted bucket.
    expect((await rateLimitIdentifier("user:b", config)).allowed).toBe(true);
  });

  it("allows through on outage only when a limit opts in to failOpen", async () => {
    evalSpy = spyOn(redis, "eval").mockRejectedValue(new Error("offline"));
    __resetLocalQuotas();
    const result = await rateLimitIdentifier("user:example", {
      ...config,
      maxRequests: 1,
      failOpen: true,
    });
    expect(result.allowed).toBe(true);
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
  it("treats malformed quota responses as an outage, not as headroom", async () => {
    evalSpy = spyOn(redis, "eval").mockResolvedValue(null);
    __resetLocalQuotas();
    for (let i = 0; i < config.maxRequests; i++) {
      await rateLimitIdentifier("user:example", config);
    }
    // A malformed response must not read as "no quota consumed".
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
