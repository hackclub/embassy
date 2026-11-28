import logger from "@/lib/logger";
import {
  OAuthError,
  oauthCorsJson,
  oauthError,
  oauthOptions,
  readOAuthParams,
} from "@/lib/mcp/oauth/http";
import {
  exchangeAuthorizationCode,
  exchangeRefreshToken,
} from "@/lib/mcp/oauth/tokens";
import { getRateLimitHeaders, rateLimit, RATE_LIMITS } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  const limit = await rateLimit(request, RATE_LIMITS.mcpToken);
  if (!limit.allowed) {
    return oauthError(
      "temporarily_unavailable",
      "Too many token requests. Try again shortly.",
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

  const clientId = params.client_id?.trim() ?? "";
  if (!clientId) {
    return oauthError("invalid_request", "client_id is required.");
  }

  try {
    if (params.grant_type === "authorization_code") {
      const code = params.code?.trim() ?? "";
      const redirectUri = params.redirect_uri?.trim() ?? "";
      const codeVerifier = params.code_verifier?.trim() ?? "";
      if (!code || !redirectUri || !codeVerifier) {
        return oauthError(
          "invalid_request",
          "code, redirect_uri and code_verifier are required.",
        );
      }
      const tokens = await exchangeAuthorizationCode({
        code,
        clientId,
        redirectUri,
        codeVerifier,
        resource: params.resource?.trim() || null,
      });
      return oauthCorsJson({ ...tokens });
    }

    if (params.grant_type === "refresh_token") {
      const refreshToken = params.refresh_token?.trim() ?? "";
      if (!refreshToken) {
        return oauthError("invalid_request", "refresh_token is required.");
      }
      const tokens = await exchangeRefreshToken({
        refreshToken,
        clientId,
        resource: params.resource?.trim() || null,
        scope: params.scope?.trim() || null,
      });
      return oauthCorsJson({ ...tokens });
    }

    return oauthError(
      "unsupported_grant_type",
      "Supported grant types are authorization_code and refresh_token.",
    );
  } catch (err) {
    if (err instanceof OAuthError) {
      logger.warn(
        {
          errorCode: err.code,
          status: err.status,
          clientId,
          grantType: params.grant_type
        },
        "mcp_oauth_token_rejected"
      );
      return oauthError(err.code, err.message, err.status);
    }
    logger.error(
      { err: err instanceof Error ? err.message : String(err) },
      "mcp_oauth_token_failed",
    );
    return oauthError("server_error", "Could not issue a token.", 500);
  }
}

export function OPTIONS(): Response {
  return oauthOptions();
}
