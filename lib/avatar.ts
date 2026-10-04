import { createHash } from "node:crypto";
import { slackAvatarUrl } from "@/lib/slack-avatar";

/** The upstream a maker's avatar is served from: their auth profile photo
    first, then the Slack cache by linked Slack ID. Mirrors the order the
    leaderboard already used, so moving through the proxy changes nothing
    about which picture a maker sees. */
export function resolveAvatarSource(user: {
  image: string | null;
  slackId: string | null;
}): string | null {
  return user.image ?? slackAvatarUrl(user.slackId);
}

/** Only http(s) is proxied. `image` is written by the OAuth sign-in profile
    (auth.ts) and is not user-editable, but a `javascript:` or `file:` value
    must never become an outbound fetch target. */
export function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

/**
 * Cache-buster derived from the upstream URL. Both Slack avatars (a redirect
 * off Cachet) and OAuth photos can change without the URL changing, so
 * immutability is only safe when it is scoped to a specific source: once the
 * source changes the revision changes with it, which is what makes the
 * year-long `Cache-Control` on /api/avatar correct rather than a lie.
 */
export function avatarRevision(source: string): string {
  return createHash("sha1").update(source).digest("hex").slice(0, 10);
}

/**
 * Same-origin avatar URL. Upstream avatars arrive with cache headers that force
 * a revalidation on every hard reload (and Slack's own CDN is a second DNS +
 * TLS + redirect hop for the Cachet form), so every leaderboard paint paid for
 * twenty of them. Serving them ourselves means the browser keeps the bytes and
 * a hard reload paints from the HTTP cache, and it keeps the picture inside
 * the app's own CSP `img-src 'self'`.
 */
export function avatarProxyUrl(userId: string, source: string): string {
  return `/api/avatar/${encodeURIComponent(userId)}/${avatarRevision(source)}`;
}