import { redis } from "@/lib/redis";

const CACHET_BASE = "https://cachet.dunkirk.sh";

export function slackAvatarUrl(slackId: string | null | undefined): string | null {
  if (!slackId) return null;
  return `${CACHET_BASE}/users/${encodeURIComponent(slackId)}/r`;
}

export async function fetchSlackDisplayName(
  slackId: string | null | undefined,
): Promise<string | null> {
  if (!slackId) return null;
  const cacheKey = `slack:name:${slackId}`;
  try {
    const cached = await redis.get(cacheKey);
    if (typeof cached === "string" && cached) return cached;
  } catch {
  }
  try {
    const res = await fetch(
      `${CACHET_BASE}/users/${encodeURIComponent(slackId)}`,
      { cache: "no-store", signal: AbortSignal.timeout(5000) },
    );
    if (!res.ok) return null;
    const data = (await res.json()) as { displayName?: unknown };
    const name =
      typeof data.displayName === "string" ? data.displayName.trim() : "";
    if (!name) return null;
    try {
      await redis.set(cacheKey, name, "EX", 86400);
    } catch {
    }
    return name;
  } catch {
    return null;
  }
}