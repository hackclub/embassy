/**
 * Canonical origin of this deployment, derived from AUTH_URL / NEXTAUTH_URL.
 *
 * Kept in its own module (rather than living in `lib/hackatime.ts`) so code
 * that only needs the base URL — the Slack review notifier, for example — does
 * not pull in the Hackatime OAuth machinery just to build a link.
 */
export function getBaseUrl(origin?: string): string {
  const envUrl = process.env.AUTH_URL ?? process.env.NEXTAUTH_URL;
  if (envUrl) {
    try {
      return new URL(envUrl).origin;
    } catch {
    }
  }
  if (origin) {
    try {
      return new URL(origin).origin;
    } catch {
    }
  }
  return "http://localhost:3000";
}
