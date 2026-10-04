import { headers } from "next/headers";
import { clientIpFrom } from "@/lib/client-ip";

/**
 * The ambient request headers, or null when there is no request scope.
 *
 * `headers()` throws outside one, which is every CLI script and background job:
 * `set-superadmin.ts`, `scripts/sync-ari.ts`, `scripts/settle-approved.ts`. That
 * made `auditLog` unusable from exactly the places where privileged operations
 * happen, and callers had to work around it with a direct `prisma.auditLog.create`
 * that silently skipped the email redaction. Request context is enrichment, not
 * a precondition -- a missing context must degrade the row, not the write.
 */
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

/**
 * `request` is optional so callers that already hold the Request (route
 * handlers logging a rejection) do not have to re-enter the ambient request
 * scope, and so this stays callable from code that runs outside one.
 */
export async function getClientInfo(
  request?: Request,
): Promise<{ ip?: string; userAgent?: string }> {
  const headersList = request ? request.headers : await ambientHeaders();
  if (!headersList) return {};
  const ip = clientIpFrom(headersList.get("x-forwarded-for"));
  const userAgent = headersList.get("user-agent") ?? undefined;
  return { ip, userAgent };
}
