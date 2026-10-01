import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/org";
import { fetchMyTimelapses, getLinkedAccount, isLapseConfigured } from "@/lib/lapse";
import { rateLimit, rateLimitIdentifier, RATE_LIMITS, createRateLimitResponse } from "@/lib/rate-limit";

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "signin_required" }, { status: 401 });
  const ipLimit = await rateLimit(request, RATE_LIMITS.lapseTimelapses);
  if (!ipLimit.allowed) return createRateLimitResponse(ipLimit);
  const userLimit = await rateLimitIdentifier(`user:${user.id}`, RATE_LIMITS.lapseTimelapses);
  if (!userLimit.allowed) return createRateLimitResponse(userLimit);

  if (!isLapseConfigured()) {
    return NextResponse.json({ error: "unconfigured" }, { status: 503 });
  }

  const linked = await getLinkedAccount(user.id);
  if (!linked) return NextResponse.json({ error: "link_required" }, { status: 409 });

  const url = new URL(request.url);
  const rawCursor = url.searchParams.get("cursor") ?? undefined;
  if (rawCursor && (rawCursor.length > 512 || !/^[A-Za-z0-9_-]+$/.test(rawCursor))) {
    return NextResponse.json({ error: "Invalid cursor" }, { status: 400 });
  }
  const page = await fetchMyTimelapses(linked.accessToken, {
    cursor: rawCursor,
    limit: 24,
  });
  if (!page) return NextResponse.json({ error: "Couldn't reach Lapse. Try again." }, { status: 502 });

  return NextResponse.json({ timelapses: page.timelapses, nextCursor: page.nextCursor }, { status: 200 });
}
