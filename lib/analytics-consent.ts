"use client";

// Browser analytics (Sentry tracing) must not run until the visitor explicitly
// accepts the analytics-cookies banner (security.md #16). Consent is stored in
// a first-party cookie read synchronously at bundle load.

const CONSENT_COOKIE = "embassy_analytics";
const MAX_AGE_SECONDS = 60 * 60 * 24 * 180; // 180 days

export type AnalyticsConsent = "granted" | "denied";

export function getAnalyticsConsent(): AnalyticsConsent | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie
    .split(";")
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${CONSENT_COOKIE}=`));
  if (!match) return null;
  const value = match.slice(CONSENT_COOKIE.length + 1);
  return value === "granted" || value === "denied" ? value : null;
}

export function hasAnalyticsConsent(): boolean {
  return getAnalyticsConsent() === "granted";
}

export function setAnalyticsConsent(consent: AnalyticsConsent): void {
  if (typeof document === "undefined") return;
  document.cookie = `${CONSENT_COOKIE}=${consent};path=/;max-age=${MAX_AGE_SECONDS};samesite=lax`;
}
