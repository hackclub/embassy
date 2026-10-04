import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/org";
import { getBaseUrl, unlinkUser } from "@/lib/lapse";
import { isSameOrigin } from "@/lib/same-origin";
import { rateLimit, RATE_LIMITS, createRateLimitResponse } from "@/lib/rate-limit";

export async function POST(request: Request) {
  // `isSameOrigin` rather than an inline `origin !== new URL(request.url).origin`
  // comparison: Next.js rebuilds request.url from AUTH_URL, so behind Caddy the
  // two name different origins and the inline check rejects every real request
  // while accepting a forged Host.
  if (!isSameOrigin(request, getBaseUrl())) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const rl = await rateLimit(request, RATE_LIMITS.auth);
  if (!rl.allowed) {
    return createRateLimitResponse(rl, "Too many requests — try again in a few minutes.");
  }

  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.redirect(
      new URL("/api/auth/signin?callbackUrl=%2Fme", getBaseUrl())
    );
  }

  // Same reasoning as the Hackatime unlink: an audited, rate-limited POST.
  await unlinkUser(user.id);
  return NextResponse.redirect(new URL("/me?lapse=unlinked", getBaseUrl()));
}
