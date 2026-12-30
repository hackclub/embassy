import { redis, getClientIdentifier } from "./redis";
import logger from "./logger";

export interface RateLimitConfig {
  windowMs: number;
  maxRequests: number;
  keyPrefix: string;
  failOpen?: boolean;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetTime: number;
  totalRequests: number;
  degraded?: boolean;
}

const localBuckets = new Map<string, { count: number; resetTime: number }>();
const localBucketSweepMs = 60_000;
let lastSweep = 0;

function consumeLocalQuota(
  key: string,
  windowMs: number,
): { count: number; resetTime: number } {
  const now = Date.now();
  if (now - lastSweep >= localBucketSweepMs) {
    lastSweep = now;
    for (const [bucketKey, bucket] of localBuckets) {
      if (bucket.resetTime <= now) localBuckets.delete(bucketKey);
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

export function resetLocalQuotasForTests(): void {
  localBuckets.clear();
  lastSweep = 0;
}

export const quotaLua = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
local ttl = redis.call('PTTL', KEYS[1])
-- a redis snapshot restored between incr and pexpire can leave the key's ttl
-- at -1. without re-arming, the window never closes and the ttl < 0 check
-- throws, degrading every limit.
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
    quotaLua,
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
    return evaluate(await consumeQuota(key, config.windowMs), config);
  } catch (error) {
    logger.error(
      {
        err: error instanceof Error ? error.message : String(error),
        keyPrefix: config.keyPrefix,
      },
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

export function getRateLimitHeaders(
  result: RateLimitResult,
): Record<string, string> {
  return {
    "X-RateLimit-Limit": String(result.totalRequests + result.remaining),
    "X-RateLimit-Remaining": String(result.remaining),
    "X-RateLimit-Reset": String(Math.ceil(result.resetTime / 1000)),
    "Retry-After": result.allowed
      ? ""
      : String(Math.ceil((result.resetTime - Date.now()) / 1000)),
  };
}

export function createRateLimitResponse(
  result: RateLimitResult,
  message = "Rate limit exceeded",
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
  addressRefresh: { windowMs: 60 * 1000, maxRequests: 5, keyPrefix: "address-refresh" },
  recipient: { windowMs: 60 * 1000, maxRequests: 20, keyPrefix: "recipient" },
  feedback: { windowMs: 60 * 60 * 1000, maxRequests: 5, keyPrefix: "feedback" },
  waitlist: { windowMs: 60 * 60 * 1000, maxRequests: 5, keyPrefix: "waitlist" },
  uploads: { windowMs: 60 * 60 * 1000, maxRequests: 300, keyPrefix: "uploads" },
  uploadUser: {
    windowMs: 24 * 60 * 60 * 1000,
    maxRequests: 100,
    keyPrefix: "upload-user",
  },
  images: { windowMs: 60 * 1000, maxRequests: 120, keyPrefix: "images" },
  optimizedImages: { windowMs: 60 * 1000, maxRequests: 3000, keyPrefix: "optimized-images" },
  avatars: { windowMs: 60 * 1000, maxRequests: 120, keyPrefix: "avatars" },
  hackatimeProjects: {
    windowMs: 60 * 1000,
    maxRequests: 30,
    keyPrefix: "hackatime-projects",
  },
  ariWebhook: {
    windowMs: 60 * 1000,
    maxRequests: 120,
    keyPrefix: "ari-webhook",
  },
  thesisWebhook: {
    windowMs: 60 * 1000,
    maxRequests: 120,
    keyPrefix: "thesis-webhook",
  },
  thesisHackatime: {
    windowMs: 60 * 1000,
    maxRequests: 600,
    keyPrefix: "thesis-hackatime",
    failOpen: true,
  },
  thesisAdminIp: {
    windowMs: 60 * 1000,
    maxRequests: 600,
    keyPrefix: "thesis-admin-ip",
    failOpen: true,
  },
  feedbackRead: {
    windowMs: 60 * 1000,
    maxRequests: 30,
    keyPrefix: "feedback-read",
  },
  submit: { windowMs: 60 * 60 * 1000, maxRequests: 20, keyPrefix: "submit" },
  visits: { windowMs: 60 * 1000, maxRequests: 120, keyPrefix: "visits" },
  shopBuy: { windowMs: 60 * 60 * 1000, maxRequests: 20, keyPrefix: "shop-buy" },
  giftRedeem: { windowMs: 60 * 60 * 1000, maxRequests: 10, keyPrefix: "gift-redeem" },
  projectJoin: {
    windowMs: 60 * 60 * 1000,
    maxRequests: 10,
    keyPrefix: "project-join",
  },
  adminWrite: {
    windowMs: 60 * 60 * 1000,
    maxRequests: 60,
    keyPrefix: "admin-write",
  },
  adminBulk: {
    windowMs: 60 * 60 * 1000,
    maxRequests: 300,
    keyPrefix: "admin-bulk",
  },
  keyRotation: {
    windowMs: 60 * 60 * 1000,
    maxRequests: 10,
    keyPrefix: "key-rotation",
  },
  publicPage: { windowMs: 60 * 1000, maxRequests: 120, keyPrefix: "public-page" },
  queue: { windowMs: 60 * 1000, maxRequests: 120, keyPrefix: "queue" },
  mcp: { windowMs: 60 * 1000, maxRequests: 120, keyPrefix: "mcp" },
  mcpWrite: { windowMs: 60 * 1000, maxRequests: 60, keyPrefix: "mcp-write" },
  mcpRegister: {
    windowMs: 60 * 60 * 1000,
    maxRequests: 20,
    keyPrefix: "mcp-register",
  },
  usernameCheck: { windowMs: 60 * 1000, maxRequests: 30, keyPrefix: "username-check" },
  usernameClaim: { windowMs: 60 * 60 * 1000, maxRequests: 10, keyPrefix: "username-claim" },
  profileSave: { windowMs: 60 * 60 * 1000, maxRequests: 30, keyPrefix: "profile-save" },
  // one search shows up to thirty pictures
  emojiPictures: { windowMs: 60 * 1000, maxRequests: 600, keyPrefix: "emoji-pictures" },
  profileEmojiSearch: { windowMs: 60 * 1000, maxRequests: 60, keyPrefix: "profile-emoji-search" },
  profileSwitch: { windowMs: 10 * 60 * 1000, maxRequests: 60, keyPrefix: "profile-switch" },
  // a class behind one school address can open several pages at once
  profileImages: { windowMs: 60 * 1000, maxRequests: 600, keyPrefix: "profile-images" },
  // chat apps fetch these from a few shared addresses
  profilePreviews: { windowMs: 60 * 1000, maxRequests: 600, keyPrefix: "profile-previews" },
  profileSocial: { windowMs: 10 * 60 * 1000, maxRequests: 60, keyPrefix: "profile-social" },
  profileComment: { windowMs: 10 * 60 * 1000, maxRequests: 5, keyPrefix: "profile-comment" },
  profileReport: { windowMs: 10 * 60 * 1000, maxRequests: 10, keyPrefix: "profile-report" },
  mcpToken: { windowMs: 60 * 1000, maxRequests: 60, keyPrefix: "mcp-token" },
  projectVote: { windowMs: 10 * 60 * 1000, maxRequests: 60, keyPrefix: "project-vote" },
} as const;
