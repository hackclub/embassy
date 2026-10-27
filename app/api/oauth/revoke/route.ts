import logger from "@/lib/logger";
import {
  OAuthError,
  oauthCorsEmpty,
  oauthError,
  oauthOptions,
  readOAuthParams,
} from "@/lib/mcp/oauth/http";
import { revokeOAuthToken } from "@/lib/mcp/oauth/tokens";
import { getRateLimitHeaders, rateLimit, RATE_LIMITS } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  const limit = await rateLimit(request, RATE_LIMITS.mcpToken);
  if (!limit.allowed) {
    return oauthError(
      "temporarily_unavailable",
      "Too many revocation requests. Try again shortly.",
      429,
      getRateLimitHeaders(limit),
    );
  }

  let params: Record<string, string>;
  try {
    params = await readOAuthParams(request);
  } catch (err) {
    if (err instanceof OAuthError) {
      return oauthError(err.code, err.message, err.status);
    }
    return oauthError("invalid_request", "Could not read the request body.");
  }

  const token = params.token?.trim() ?? "";
  const clientId = params.client_id?.trim() ?? "";
  if (!token || !clientId) {
    return oauthError("invalid_request", "token and client_id are required.");
  }

  try {
    await revokeOAuthToken(token, clientId);
  } catch (err) {
    logger.error(
      { err: err instanceof Error ? err.message : String(err) },
      "mcp_oauth_revoke_failed",
    );
    return oauthError("server_error", "Could not revoke the token.", 500);
  }

  return oauthCorsEmpty();
}

export function OPTIONS(): Response {
  return oauthOptions();
}
