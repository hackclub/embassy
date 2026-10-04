import Redis from "ioredis";
import { clientIpFrom } from "@/lib/client-ip";
import logger from "@/lib/logger";

declare global {
  var __redis: Redis | undefined;
}

export const redis: Redis =
  globalThis.__redis ??
  new Redis(process.env.REDIS_URL ?? "redis://127.0.0.1:6379", {
    maxRetriesPerRequest: 2,
    lazyConnect: false,
    // Without these, a Redis that accepts the connection but stops replying
    // parks the caller on the default socket timeout, so an outage becomes both
    // a control bypass and a connection-exhaustion DoS.
    commandTimeout: 1_000,
    connectTimeout: 2_000,
    enableOfflineQueue: false,
  });

// ioredis emits 'error' on every failed reconnect attempt. With no listener
// registered that becomes an unhandled 'error' event, which can take down
// request handling rather than degrading to the rate_limit_degraded path the
// rate limiter carefully implements. Attach before anything can await.
redis.on("error", (err: Error) => {
  logger.error({ err: err.message }, "redis_error");
});

if (process.env.NODE_ENV !== "production") globalThis.__redis = redis;

export function getClientIdentifier(req: Request): string {
  const ip = clientIpFrom(req.headers.get("x-forwarded-for"));
  // User-Agent is client-controlled and must never create a fresh bucket.
  return `${ip}:ip`;
}
