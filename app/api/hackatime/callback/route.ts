import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import {
  exchangeCodeForToken,
  fetchMe,
  getBaseUrl,
  HackatimeAlreadyLinkedException,
  linkUser,
  logLinkRejection,
  readBoundState,
  stateCookieName,
} from "@/lib/hackatime";
import { rateLimit, RATE_LIMITS, createRateLimitResponse } from "@/lib/rate-limit";

function redirectTo(status: string): NextResponse {
  const res = NextResponse.redirect(new URL(`/me/projects?hackatime=${status}`, getBaseUrl()));
  res.cookies.delete(stateCookieName());
  return res;
}

async function reject(
  request: NextRequest,
  status: string,
  userId: string,
): Promise<NextResponse> {
  await logLinkRejection({ provider: "hackatime", userId, reason: status, request });
  return redirectTo(status);
}

export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.redirect(
      new URL("/api/auth/signin?callbackUrl=%2Fme", getBaseUrl())
    );
  }

  const rl = await rateLimit(request, RATE_LIMITS.auth);
  if (!rl.allowed) {
    return createRateLimitResponse(rl, "Too many link attempts. Try again in a few minutes.");
  }

  const params = request.nextUrl.searchParams;
  const code = params.get("code");
  const state = params.get("state");
  const bound = readBoundState(request.cookies.get(stateCookieName())?.value);

  if (!state || !bound || state !== bound.state) {
    return reject(request, "state_mismatch", user.id);
  }

  if (bound.userId !== user.id) {
    return reject(request, "state_mismatch", user.id);
  }

  if (params.get("error") || !code) {
    return redirectTo("denied");
  }

  const token = await exchangeCodeForToken(code);
  if (!token) {
    return reject(request, "token_error", user.id);
  }

  const me = await fetchMe(token.access_token);
  if (!me) {
    return reject(request, "token_error", user.id);
  }

  // the session email is frozen at sign-in, so read the current one
  const storedUser = await prisma.user.findUnique({
    where: { id: user.id },
    select: { email: true },
  });
  const userEmail = (storedUser?.email ?? user.email)?.toLowerCase().trim();
  const meEmails = me.emails.map((e) => e.toLowerCase().trim());
  if (!userEmail || !meEmails.includes(userEmail)) {
    return reject(request, "email_mismatch", user.id);
  }

  try {
    await linkUser(user.id, String(me.id), token, me.github_username ?? null);
  } catch (e) {
    if (e instanceof HackatimeAlreadyLinkedException) {
      return reject(request, "already_linked", user.id);
    }
    return reject(request, "token_error", user.id);
  }

  return redirectTo("linked");
}
