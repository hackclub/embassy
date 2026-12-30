import { type NextRequest } from "next/server";
import { handlers } from "@/auth";
import { retryBrokenSignIn } from "@/lib/signInRetry";
import { rateLimit, RATE_LIMITS, createRateLimitResponse } from "@/lib/rate-limit";

const SIGNIN_FLOW = /\/api\/auth\/(signin|callback)/;

async function guard(req: NextRequest): Promise<Response | null> {
  if (!SIGNIN_FLOW.test(new URL(req.url).pathname)) return null;
  const rl = await rateLimit(req, RATE_LIMITS.auth);
  if (rl.allowed) return null;
  return createRateLimitResponse(rl, "Too many sign-in attempts. Try again in a few minutes.");
}

export async function GET(req: NextRequest) {
  const blocked = await guard(req);
  if (blocked) return blocked;
  return retryBrokenSignIn(req, await handlers.GET(req));
}

export async function POST(req: NextRequest) {
  const blocked = await guard(req);
  if (blocked) return blocked;
  return handlers.POST(req);
}
