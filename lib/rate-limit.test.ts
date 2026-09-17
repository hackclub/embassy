import { afterEach, describe, expect, it, spyOn } from "bun:test";
import { redis } from "./redis";
import { rateLimit, rateLimitIdentifier } from "./rate-limit";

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
});
