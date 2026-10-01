// XFF is trusted only behind a known proxy.
export function isTrustedProxy(): boolean {
  const v = (process.env.TRUST_PROXY ?? "").trim().toLowerCase();
  return v === "true" || v === "1";
}

// Rightmost hop is the client; untrusted IPs share one bucket.
export function clientIpFrom(forwardedFor: string | null): string {
  if (!isTrustedProxy()) return "unproxied";
  const hops = (forwardedFor ?? "")
    .split(",")
    .map((h) => h.trim())
    .filter(Boolean);
  return (hops[hops.length - 1] ?? "unknown").slice(0, 64);
}
