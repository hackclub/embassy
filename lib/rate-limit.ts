import { redis, getClientIdentifier } from "./redis";
import logger from "./logger";

export interface RateLimitConfig {
  windowMs: number;
  maxRequests: number;
  keyPrefix: string;
  /**
   * Allow the request through when the quota store is unreachable.
   *
   * Defaults to **false**. This was `failClosed?: boolean`, which defaulted to
   * fail-*open*: a Redis blip silently removed the throttle from every limit
   * that had not opted in, which was all but three of them.
   */
  failOpen?: boolean;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetTime: number;
  totalRequests: number;
  /** set when the quota store was unavailable */
  degraded?: boolean;
}


/**
 * In-process fallback quota, used when Redis is unreachable.
 *
 * Failing closed outright turns a Redis blip into a total outage; failing open
 * removes the limit entirely. So we keep enforcing, just per process: across N
 * replicas the ceiling during an outage is maxRequests * N rather than unbounded.
 * Degraded accuracy instead of absent control.
 */
const localBuckets = new Map<string, { count: number; resetTime: number }>();
const LOCAL_BUCKET_SWEEP_MS = 60_000;
let lastSweep = 0;

function consumeLocalQuota(
  key: string,
  windowMs: number,
): { count: number; resetTime: number } {
  const now = Date.now();
  if (now - lastSweep >= LOCAL_BUCKET_SWEEP_MS) {
    lastSweep = now;
    for (const [k, b] of localBuckets) {
      if (b.resetTime <= now) localBuckets.delete(k);
    }
  }
  const existing = localBuckets.get(key);
  if (!existing || existing.resetTime <= now) {
    const bucket = { count: 1, resetTime: now + windowMs };
    localBuckets.set(key, bucket);
    return bucket;
  }
  existing.count += 1;
  return existing;
}

/** Exported for tests: clears the in-process fallback state. */
export function __resetLocalQuotas(): void {
  localBuckets.clear();
  lastSweep = 0;
}

/** Exported so the window-repair path can be tested against real Redis. */
export const QUOTA_LUA = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
local ttl = redis.call('PTTL', KEYS[1])
-- PTTL is -1 when the key exists with no expiry. That happens if the key was
-- restored from a snapshot taken between INCR and PEXPIRE, or written by other
-- tooling sharing the key prefix. Left alone the window never closes, the
-- counter grows without bound, and the ttl < 0 check in TS throws — which
-- callers treat as fail-open for every limit that is not failClosed. Re-arm the
-- window instead.
if ttl < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  ttl = tonumber(ARGV[1])
end
return {count, ttl}
`;

function quotaKey(keyPrefix: string, identifier: string): string {
  return `ratelimit:${keyPrefix}:${identifier}`;
}

async function consumeQuota(
  key: string,
  windowMs: number,
): Promise<{ count: number; resetTime: number }> {
  const [count, ttl] = (await redis.eval(
    QUOTA_LUA,
    1,
    key,
    String(windowMs),
  )) as [number, number];
  if (typeof count !== "number" || typeof ttl !== "number" || ttl < 0) {
    throw new Error("quota_store_unavailable");
  }
  return { count, resetTime: Date.now() + Math.max(ttl, 0) };
}

function evaluate(
  { count, resetTime }: { count: number; resetTime: number },
  config: RateLimitConfig,
): RateLimitResult {
  const allowed = count <= config.maxRequests;
  return {
    allowed,
    remaining: Math.max(0, config.maxRequests - count),
    resetTime,
    totalRequests: count,
  };
}

export async function rateLimitIdentifier(
  identifier: string,
  config: RateLimitConfig,
): Promise<RateLimitResult> {
  const key = quotaKey(config.keyPrefix, identifier);
  try {
    return evaluate(
      await consumeQuota(key, config.windowMs),
      config,
    );
  } catch (e) {
    logger.error(
      { err: e instanceof Error ? e.message : String(e), keyPrefix: config.keyPrefix },
      "rate_limit_degraded",
    );
    if (config.failOpen) {
      return {
        allowed: true,
        remaining: config.maxRequests,
        resetTime: Date.now() + config.windowMs,
        totalRequests: 0,
        degraded: true,
      };
    }
    // Keep enforcing per-process rather than dropping the limit entirely.
    return {
      ...evaluate(consumeLocalQuota(key, config.windowMs), config),
      degraded: true,
    };
  }
}

export async function rateLimit(
  req: Request,
  config: RateLimitConfig,
): Promise<RateLimitResult> {
  return rateLimitIdentifier(getClientIdentifier(req), config);
}

export function getRateLimitHeaders(result: RateLimitResult): HeadersInit {
  return {
    "X-RateLimit-Limit": String(result.totalRequests + result.remaining),
    "X-RateLimit-Remaining": String(result.remaining),
    "X-RateLimit-Reset": String(Math.ceil(result.resetTime / 1000)),
    "Retry-After": result.allowed ? "" : String(Math.ceil((result.resetTime - Date.now()) / 1000)),
  };
}

export function createRateLimitResponse(
  result: RateLimitResult,
  message = "Rate limit exceeded"
): Response {
  const headers = getRateLimitHeaders(result);
  return new Response(JSON.stringify({ error: message }), {
    status: 429,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

export const RATE_LIMITS = {
  auth: { windowMs: 15 * 60 * 1000, maxRequests: 20, keyPrefix: "auth" },
  orders: { windowMs: 60 * 1000, maxRequests: 30, keyPrefix: "orders" },
  recipient: { windowMs: 60 * 1000, maxRequests: 20, keyPrefix: "recipient" },
  feedback: { windowMs: 60 * 60 * 1000, maxRequests: 5, keyPrefix: "feedback" },
  waitlist: { windowMs: 60 * 60 * 1000, maxRequests: 5, keyPrefix: "waitlist" },
  uploads: { windowMs: 60 * 60 * 1000, maxRequests: 30, keyPrefix: "uploads" },
  uploadUser: { windowMs: 24 * 60 * 60 * 1000, maxRequests: 20, keyPrefix: "upload-user" },
  images: { windowMs: 60 * 1000, maxRequests: 120, keyPrefix: "images" },
  avatars: { windowMs: 60 * 1000, maxRequests: 120, keyPrefix: "avatars" },
  hackatimeProjects: { windowMs: 60 * 1000, maxRequests: 30, keyPrefix: "hackatime-projects" },
  lapseTimelapses: { windowMs: 60 * 1000, maxRequests: 30, keyPrefix: "lapse-timelapses" },
  ariWebhook: { windowMs: 60 * 1000, maxRequests: 120, keyPrefix: "ari-webhook" },
  feedbackRead: { windowMs: 60 * 1000, maxRequests: 30, keyPrefix: "feedback-read" },
  submit: { windowMs: 60 * 60 * 1000, maxRequests: 10, keyPrefix: "submit" },
  journal: { windowMs: 60 * 60 * 1000, maxRequests: 30, keyPrefix: "journal" },
  shopBuy: { windowMs: 60 * 60 * 1000, maxRequests: 20, keyPrefix: "shop-buy" },
  adminWrite: { windowMs: 60 * 60 * 1000, maxRequests: 60, keyPrefix: "admin-write" },
  keyRotation: { windowMs: 60 * 60 * 1000, maxRequests: 10, keyPrefix: "key-rotation" },
} as const;
