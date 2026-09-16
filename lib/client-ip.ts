// Shared client-IP resolution for the rate limiter and audit trail. XFF is only
// trusted behind a known proxy; otherwise every hop is client-controlled.
export function isTrustedProxy(): boolean {
  const v = (process.env.TRUST_PROXY ?? "").trim().toLowerCase();
  return v === "true" || v === "1";
}

// Behind a proxy the rightmost hop is the real client; earlier ones are spoofed.
// Untrusted → collapse to a shared bucket rather than a fake identity.
export function clientIpFrom(forwardedFor: string | null): string {
  if (!isTrustedProxy()) return "unproxied";
  const hops = (forwardedFor ?? "")
    .split(",")
    .map((h) => h.trim())
    .filter(Boolean);
  return (hops[hops.length - 1] ?? "unknown").slice(0, 64);
}
