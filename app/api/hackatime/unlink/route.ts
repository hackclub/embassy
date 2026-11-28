import { NextResponse } from "next/server";
import { getActiveUser } from "@/lib/active-user";
import { getBaseUrl, unlinkUser } from "@/lib/hackatime";
import { isSameOrigin } from "@/lib/same-origin";
import { rateLimit, RATE_LIMITS, createRateLimitResponse } from "@/lib/rate-limit";

export async function POST(request: Request) {
  if (!isSameOrigin(request, getBaseUrl())) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const rl = await rateLimit(request, RATE_LIMITS.auth);
  if (!rl.allowed) {
    return createRateLimitResponse(rl, "Too many requests. Try again in a few minutes.");
  }

  const user = await getActiveUser();
  if (!user) {
    return NextResponse.redirect(
      new URL("/api/auth/signin?callbackUrl=%2Fme", getBaseUrl())
    );
  }

  await unlinkUser(user.id);
  return NextResponse.redirect(new URL("/me/projects?hackatime=unlinked", getBaseUrl()));
}
