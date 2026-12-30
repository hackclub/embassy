import { after, NextResponse, type NextRequest } from "next/server";
import { getActiveUser } from "@/lib/active-user";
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
import { payFirstStamps } from "@/lib/services/firstStamps.service";
import { rateLimit, RATE_LIMITS, createRateLimitResponse } from "@/lib/rate-limit";

function redirectTo(status: string, openNewProject = false): NextResponse {
  const query = `hackatime=${status}${openNewProject ? "&ship=1" : ""}`;
  const res = NextResponse.redirect(new URL(`/me/projects?${query}`, getBaseUrl()));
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
  const user = await getActiveUser();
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
    select: { email: true, slackId: true },
  });
  const userEmail = (storedUser?.email ?? user.email)?.toLowerCase().trim();
  const hackatimeEmails = me.emails.map((email) => email.toLowerCase().trim());
  const emailMatches = userEmail ? hackatimeEmails.includes(userEmail) : false;
  // many hackatime accounts were made with another email but share the Hack Club slack id
  const slackMatches = Boolean(storedUser?.slackId) && storedUser?.slackId === me.slack_id;
  if (!emailMatches && !slackMatches) {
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

  after(() => payFirstStamps(user.id));
  const project = await prisma.project.findFirst({
    where: { userId: user.id, deletedAt: null },
    select: { id: true },
  });
  return redirectTo("linked", !project);
}
