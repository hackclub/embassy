import { headers } from "next/headers";
import { clientIpFrom } from "@/lib/client-ip";

async function ambientHeaders(): Promise<Headers | null> {
  try {
    return await headers();
  } catch {
    return null;
  }
}

export async function getRequestId(): Promise<string> {
  const headersList = await ambientHeaders();
  return headersList?.get("x-request-id") ?? "unknown";
}

export async function getClientInfo(
  request?: Request,
): Promise<{ ip?: string; userAgent?: string }> {
  const headersList = request ? request.headers : await ambientHeaders();
  if (!headersList) return {};
  const ip = clientIpFrom(headersList.get("x-forwarded-for"));
  const userAgent = headersList.get("user-agent") ?? undefined;
  return { ip, userAgent };
}
