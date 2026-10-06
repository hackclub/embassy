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
  it("still enforces the quota when quota storage is unavailable", async () => {
    evalSpy = spyOn(redis, "eval").mockRejectedValue(new Error("offline"));
    __resetLocalQuotas();

    const underQuota = [];
    for (let i = 0; i < config.maxRequests; i++) {
      underQuota.push(await rateLimitIdentifier("user:example", config));
    }
    expect(underQuota.every((r) => r.allowed)).toBe(true);
    expect(underQuota.every((r) => r.degraded)).toBe(true);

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
    expect((await rateLimitIdentifier("user:example", config)).allowed).toBe(false);
  });

  it("re-arms a quota window that has no expiry", async () => {
    const reachable = await redis
      .ping()
      .then(() => true)
      .catch(() => false);
    if (!reachable) return;

    const key = "ratelimit:test:no-ttl-window";
    await redis.del(key);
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
    expect(await redis.pttl(key)).toBeGreaterThan(0);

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
