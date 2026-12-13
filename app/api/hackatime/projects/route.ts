import { NextResponse } from "next/server";
import { getCurrentUserWithRole } from "@/lib/org";
import { getLinkedAccount, readProjectNames } from "@/lib/hackatime";
import { redis } from "@/lib/redis";
import { rateLimit, rateLimitIdentifier, RATE_LIMITS, createRateLimitResponse } from "@/lib/rate-limit";

const PROJECTS_TTL_SECONDS = 60;

export async function GET(request: Request) {
  const user = await getCurrentUserWithRole();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const ipLimit = await rateLimit(request, RATE_LIMITS.hackatimeProjects);
  if (!ipLimit.allowed) return createRateLimitResponse(ipLimit);
  const userLimit = await rateLimitIdentifier(`user:${user.id}`, RATE_LIMITS.hackatimeProjects);
  if (!userLimit.allowed) return createRateLimitResponse(userLimit);

  const linked = await getLinkedAccount(user.id);
  if (!linked) return NextResponse.json({ projects: [], linked: false });

  const cacheKey = `hackatime:projects:${user.id}`;
  try {
    const cached = await redis.get(cacheKey);
    if (cached) {
      const projects: unknown = JSON.parse(cached);
      if (
        Array.isArray(projects) &&
        projects.every((p) => typeof p === "string")
      ) {
        return NextResponse.json({ projects, linked: true });
      }
    }
  } catch {
  }

  const read = await readProjectNames(linked.accessToken);
  if (read.kind === "expired") {
    return NextResponse.json({ projects: [], linked: true, expired: true });
  }
  if (read.kind === "unavailable") {
    return NextResponse.json({ projects: [], linked: true, unreadable: true });
  }
  try {
    await redis.set(
      cacheKey,
      JSON.stringify(read.projects),
      "EX",
      PROJECTS_TTL_SECONDS,
    );
  } catch {
  }
  return NextResponse.json({ projects: read.projects, linked: true });
}
