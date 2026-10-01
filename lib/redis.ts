import Redis from "ioredis";
import { clientIpFrom } from "@/lib/client-ip";

declare global {
  var __redis: Redis | undefined;
}

export const redis: Redis =
  globalThis.__redis ??
  new Redis(process.env.REDIS_URL ?? "redis://127.0.0.1:6379", {
    maxRetriesPerRequest: 2,
    lazyConnect: false,
  });

if (process.env.NODE_ENV !== "production") globalThis.__redis = redis;

export function getClientIdentifier(req: Request): string {
  const ip = clientIpFrom(req.headers.get("x-forwarded-for"));
  // User-Agent is client-controlled and must never create a fresh bucket.
  return `${ip}:ip`;
}
