import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { redis } from "@/lib/redis";
import { rateLimit, RATE_LIMITS, createRateLimitResponse } from "@/lib/rate-limit";
import {
  isFetchableImageUrl,
  fetchPublicImage,
  resolveAvatarSource,
  avatarRevision,
  avatarCacheKey,
} from "@/lib/avatar";
import logger from "@/lib/logger";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const USER_ID = /^[a-zA-Z0-9_-]{1,64}$/;
const REV = /^[a-f0-9]{10}$/;

const MAX_BYTES = 512 * 1024;
const TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days
const CACHE_CONTROL = "private, max-age=2592000"; // 30 days, without immutable so ETag re-validation works

// Raster only: SVG would run scripts on our origin once a viewer opens it
// directly, so it is never proxied even though CSP blocks script execution.
const RASTER_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/avif",
  "image/bmp",
]);

type CachedAvatar = { t: string; d: string; e: string };

function notFound() {
  return new NextResponse("Not found", { status: 404 });
}

async function readCache(key: string): Promise<CachedAvatar | null> {
  try {
    const raw = await redis.get(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedAvatar;
    if (typeof parsed?.t !== "string" || typeof parsed.d !== "string") return null;
    return parsed;
  } catch {
    return null;
  }
}

async function writeCache(key: string, value: CachedAvatar): Promise<void> {
  try {
    await redis.set(key, JSON.stringify(value), "EX", TTL_SECONDS);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.warn({ err: message }, "avatar_cache_write_failed");
  }
}

function respond(avatar: CachedAvatar, ifNoneMatch: string | null) {
  const headers = {
    "Content-Type": avatar.t,
    ETag: avatar.e,
    "Cache-Control": CACHE_CONTROL,
    "X-Content-Type-Options": "nosniff",
  };
  if (ifNoneMatch && ifNoneMatch === avatar.e) {
    return new NextResponse(null, { status: 304, headers });
  }
  return new NextResponse(Buffer.from(avatar.d, "base64"), { status: 200, headers });
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ userId: string; rev: string }> },
) {
  const rl = await rateLimit(request, RATE_LIMITS.avatars);
  if (!rl.allowed) return createRateLimitResponse(rl);

  const { userId, rev } = await params;
  if (!USER_ID.test(userId) || !REV.test(rev)) return notFound();

  let user: { image: string | null; slackId: string | null } | null;
  try {
    user = await prisma.user.findUnique({
      where: { slackId: userId },
      select: { image: true, slackId: true },
    });
  } catch {
    return new NextResponse("Lookup failed", { status: 503 });
  }
  const source = user ? resolveAvatarSource(user) : null;
  if (!source || !isFetchableImageUrl(source)) return notFound();

  const key = avatarCacheKey(userId, source);
  const cached = await readCache(key);
  if (cached) return respond(cached, request.headers.get("if-none-match"));

  let res: Response | null;
  try {
    res = await fetchPublicImage(source);
  } catch {
    return new NextResponse("Upstream unavailable", { status: 502 });
  }
  if (!res) return notFound();
  const type = res.headers.get("content-type")?.split(";")[0]?.trim() ?? "";
  if (!res.ok || !RASTER_TYPES.has(type)) {
    return new NextResponse("Not found", { status: 404 });
  }
  const declared = Number(res.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > MAX_BYTES) {
    return new NextResponse("Too large", { status: 502 });
  }

  let bytes: Buffer;
  try {
    bytes = Buffer.from(await res.arrayBuffer());
  } catch {
    return new NextResponse("Upstream unavailable", { status: 502 });
  }
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_BYTES) {
    return new NextResponse("Not found", { status: 404 });
  }

  const avatar: CachedAvatar = {
    t: type,
    d: bytes.toString("base64"),
    e: `"${avatarRevision(bytes.toString("base64"))}"`,
  };
  await writeCache(key, avatar);
  return respond(avatar, request.headers.get("if-none-match"));
}