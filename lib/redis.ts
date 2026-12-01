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
    commandTimeout: 1_000,
    connectTimeout: 2_000,
    enableOfflineQueue: false,
  });

redis.on("error", (err: Error) => {
  logger.error({ err: err.message }, "redis_error");
});

if (process.env.NODE_ENV !== "production") globalThis.__redis = redis;

export function getClientIdentifier(req: Request): string {
  const ip = clientIpFrom(req.headers.get("x-forwarded-for"));
  return `${ip}:ip`;
}
