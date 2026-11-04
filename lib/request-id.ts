import { clientIpFrom } from "@/lib/client-ip";

async function getHeaders(request?: Request): Promise<Headers | null> {
  if (request) {
    return request.headers;
  }
  // Try to use next/headers dynamically when available (App Router Server Components)
  // This will fail gracefully in Pages Router or outside app/
  // Using dynamic import to avoid static analysis error about next/headers
  // being only available in App Router Server Components
  try {
    const mod = await import("next/headers");
    const headersFn = mod.headers;
    return await headersFn();
  } catch {
    return null;
  }
}

export async function getRequestId(request?: Request): Promise<string> {
  const headersList = await getHeaders(request);
  return headersList?.get("x-request-id") ?? "unknown";
}

export async function getClientInfo(
  request?: Request,
): Promise<{ ip?: string; userAgent?: string }> {
  const headersList = await getHeaders(request);
  if (!headersList) return {};
  const ip = clientIpFrom(headersList.get("x-forwarded-for"));
  const userAgent = headersList.get("user-agent") ?? undefined;
  return { ip, userAgent };
}
