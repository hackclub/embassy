import { isTrustedProxy } from "@/lib/client-ip";

export function isSameOrigin(request: Request, baseUrl: string): boolean {
  if (request.headers.get("sec-fetch-site") === "cross-site") return false;

  const origin = request.headers.get("origin");
  if (!origin) return true;

  const trustedProxy = isTrustedProxy();

  const forwardedHost = trustedProxy ? request.headers.get("x-forwarded-host") : null;
  const forwardedProto = trustedProxy ? request.headers.get("x-forwarded-proto") : null;

  const host = (forwardedHost ?? request.headers.get("host") ?? "").split(",")[0]?.trim();
  const proto = (
    forwardedProto ??
    (new URL(request.url).protocol === "https:" ? "https" : "http")
  )
    .split(",")[0]
    ?.trim();

  const anchored = host ? `${proto}://${host}` : new URL(request.url).origin;
  return origin === anchored || origin === baseUrl;
}
