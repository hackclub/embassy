import { headers } from "next/headers";
import { clientIpFrom } from "@/lib/client-ip";

export async function getRequestId(): Promise<string> {
  const headersList = await headers();
  return headersList.get("x-request-id") ?? "unknown";
}

export async function getClientInfo(): Promise<{ ip?: string; userAgent?: string }> {
  const headersList = await headers();
  const ip = clientIpFrom(headersList.get("x-forwarded-for"));
  const userAgent = headersList.get("user-agent") ?? undefined;
  return { ip, userAgent };
}