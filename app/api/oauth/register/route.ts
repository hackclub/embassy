import logger from "@/lib/logger";
import { registerClient } from "@/lib/mcp/oauth/clients";
import {
  OAuthError,
  oauthCorsJson,
  oauthError,
  oauthOptions,
} from "@/lib/mcp/oauth/http";
import { getRateLimitHeaders, rateLimit, RATE_LIMITS } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  const limit = await rateLimit(request, RATE_LIMITS.mcpRegister);
  if (!limit.allowed) {
    return oauthError(
      "temporarily_unavailable",
      "Too many client registrations. Try again later.",
      429,
      getRateLimitHeaders(limit),
    );
  }

  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return oauthError("invalid_client_metadata", "Expected a JSON object.");
  }

  try {
    const registered = await registerClient(body as Record<string, unknown>);
    logger.info(
      {
        clientId: registered.client_id,
        clientName: registered.client_name,
        redirectUriCount: registered.redirect_uris.length
      },
      "mcp_oauth_client_registered"
    );
    return oauthCorsJson(registered, 201);
  } catch (err) {
    if (err instanceof OAuthError) {
      return oauthError(err.code, err.message, err.status);
    }
    logger.error(
      { err: err instanceof Error ? err.message : String(err) },
      "mcp_oauth_register_failed",
    );
    return oauthError("server_error", "Could not register the client.", 500);
  }
}

export function OPTIONS(): Response {
  return oauthOptions();
}
