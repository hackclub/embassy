import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { redis } from "@/lib/redis";
import { rateLimit, RATE_LIMITS, createRateLimitResponse } from "@/lib/rate-limit";
import { isHttpUrl, resolveAvatarSource, avatarRevision } from "@/lib/avatar";
import logger from "@/lib/logger";

export const runtime = "nodejs";
// The source URL is read from the database per request: an avatar change has to
// be visible without a deploy, and this route must never be prerendered.
export const dynamic = "force-dynamic";

const USER_ID = /^[a-zA-Z0-9_-]{1,64}$/;
const REV = /^[a-f0-9]{10}$/;

// Slack's largest avatar is a few hundred KB; anything larger is not a profile
// picture and must not be buffered or held in Redis.
const MAX_BYTES = 512 * 1024;
// Cachet refreshes the Slack data it serves after 7 days, so holding the bytes
// for the same window never serves a staler picture than the source would.
const TTL_SECONDS = 7 * 24 * 60 * 60;
// `private`, not `public`: /api/avatar sits behind the proxy's session gate, so
// a shared cache in front of the app must never store it. Browsers still keep
// it, which is the entire point — a hard reload repaints from the HTTP cache
// instead of re-fetching twenty Slack avatars.
const CACHE_CONTROL = "private, max-age=31536000, immutable";

type CachedAvatar = { t: string; d: string; e: string };

function notFound() {
  return new NextResponse("Not found", { status: 404 });
}

/** Redis being down must degrade to a live upstream fetch, never to a 500. */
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
  // Conditional GET on top of the immutable cache: a client that revalidates
  // anyway gets a 304 rather than a full body.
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
      where: { id: userId },
      select: { image: true, slackId: true },
    });
  } catch {
    return new NextResponse("Lookup failed", { status: 503 });
  }
  const source = user ? resolveAvatarSource(user) : null;
  if (!source || !isHttpUrl(source)) return notFound();

  const key = `avatar:v2:${userId}:${avatarRevision(source)}`;
  const cached = await readCache(key);
  if (cached) return respond(cached, request.headers.get("if-none-match"));

  let res: Response;
  try {
    res = await fetch(source, {
      redirect: "follow",
      signal: AbortSignal.timeout(6000),
      headers: { accept: "image/*" },
    });
  } catch {
    return new NextResponse("Upstream unavailable", { status: 502 });
  }
  const type = res.headers.get("content-type")?.split(";")[0]?.trim() ?? "";
  // A profile picture that answers with HTML or JSON is an auth wall or a dead
  // host, not an image. Never pass that through as a 200.
  if (!res.ok || !type.startsWith("image/")) {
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