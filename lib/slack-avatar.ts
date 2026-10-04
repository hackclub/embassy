import { redis } from "@/lib/redis";

/**
 * Slack profile pictures via Cachet, the Hack Club community's avatar cache
 * (see https://cachet.dunkirk.sh/swagger.json). Reads need no auth: user
 * data is cached server-side for 7 days, unknown IDs get a placeholder.
 *
 * The `/r` redirect form is embedded directly, so there is no per-render
 * lookup and no local caching to maintain. Makers without a Slack ID linked
 * still fall back to the initials placeholder.
 */
const CACHET_BASE = "https://cachet.dunkirk.sh";

export function slackAvatarUrl(slackId: string | null | undefined): string | null {
  if (!slackId) return null;
  return `${CACHET_BASE}/users/${encodeURIComponent(slackId)}/r`;
}

/** Slack display name via Cachet, cached locally for a day. Null when the
    maker has no linked Slack ID or the lookup fails. */
export async function fetchSlackDisplayName(
  slackId: string | null | undefined,
): Promise<string | null> {
  if (!slackId) return null;
  const cacheKey = `slack:name:${slackId}`;
  try {
    const cached = await redis.get(cacheKey);
    if (typeof cached === "string" && cached) return cached;
  } catch {
    // Redis down, fall through to a live lookup.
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
      // Cache write failing must never break the read path.
    }
    return name;
  } catch {
    return null;
  }
}