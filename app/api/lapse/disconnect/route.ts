import { NextResponse } from "next/server";
import { getActiveUser } from "@/lib/active-user";
import { getBaseUrl } from "@/lib/base-url";
import { disconnectLapse } from "@/lib/lapse";
import { lapseReturnRedirect } from "@/lib/lapse-return";
import { isSameOrigin } from "@/lib/same-origin";
import {
  rateLimit,
  RATE_LIMITS,
  createRateLimitResponse,
} from "@/lib/rate-limit";

export async function POST(request: Request) {
  if (!isSameOrigin(request, getBaseUrl())) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const limit = await rateLimit(request, RATE_LIMITS.auth);
  if (!limit.allowed) {
    return createRateLimitResponse(
      limit,
      "Too many requests. Try again in a few minutes.",
    );
  }

  const user = await getActiveUser();
  if (!user) {
    return NextResponse.redirect(
      new URL("/api/auth/signin?callbackUrl=%2Fme", getBaseUrl()),
      303,
    );
  }

  await disconnectLapse(user.id);
  const form = await request.formData().catch(() => null);
  const returnTo = form?.get("returnTo");
  return lapseReturnRedirect(
    typeof returnTo === "string" ? returnTo : null,
    "unlinked",
    303,
  );
}
