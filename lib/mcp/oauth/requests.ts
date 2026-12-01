import type { McpScope } from "@/lib/mcp/shared";
import {
  canonicalResource,
  isAllowedResource,
  mcpResourceUrl,
  parseScopes,
} from "./config";
import { findClient, type RegisteredClient } from "./clients";
import { firstParam } from "./http";
import { isPkceChallenge } from "./pkce";

export interface AuthorizeRequest {
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  scopes: McpScope[];
  resource: string;
  state: string | null;
}

export type AuthorizeValidation =
  | {
      ok: true;
      client: RegisteredClient;
      request: AuthorizeRequest;
    }
  | {
      ok: false;
      status: number;
      error: string;
      description: string;
    };

function invalid(
  error: string,
  description: string,
  status = 400,
): AuthorizeValidation {
  return { ok: false, status, error, description };
}

export type ClientLookup = (
  clientId: string,
) => Promise<RegisteredClient | null>;

export async function validateAuthorizeParams(
  params: Record<string, string | string[] | undefined>,
  lookupClient: ClientLookup = findClient,
): Promise<AuthorizeValidation> {
  const responseType = firstParam(params, "response_type");
  if (responseType !== "code") {
    return invalid(
      "unsupported_response_type",
      "Only response_type=code is supported.",
    );
  }

  const clientId = firstParam(params, "client_id");
  if (!clientId) {
    return invalid("invalid_request", "client_id is required.");
  }
  const client = await lookupClient(clientId);
  if (!client) {
    return invalid("invalid_client", "Unknown OAuth client.", 401);
  }

  const redirectUri = firstParam(params, "redirect_uri");
  if (!redirectUri || !client.redirectUris.includes(redirectUri)) {
    return invalid(
      "invalid_request",
      "redirect_uri must exactly match a registered redirect URI.",
    );
  }

  const codeChallenge = firstParam(params, "code_challenge");
  const codeChallengeMethod = firstParam(params, "code_challenge_method");
  if (!codeChallenge || !isPkceChallenge(codeChallenge)) {
    return invalid(
      "invalid_request",
      "A valid PKCE code_challenge is required.",
    );
  }
  if (codeChallengeMethod !== "S256") {
    return invalid(
      "invalid_request",
      "Only PKCE code_challenge_method=S256 is supported.",
    );
  }

  const state = firstParam(params, "state");
  if (state && state.length > 512) {
    return invalid("invalid_request", "state is too long.");
  }

  const requestedResource = firstParam(params, "resource");
  const resource = requestedResource
    ? canonicalResource(requestedResource)
    : canonicalResource(mcpResourceUrl());
  if (!resource || !isAllowedResource(requestedResource ?? mcpResourceUrl())) {
    return invalid(
      "invalid_target",
      "The requested resource is not supported.",
    );
  }

  const scopes = parseScopes(firstParam(params, "scope"));

  return {
    ok: true,
    client,
    request: {
      clientId: client.clientId,
      redirectUri,
      codeChallenge,
      scopes,
      resource,
      state,
    },
  };
}

export function redirectWithError(
  redirectUri: string,
  error: string,
  description: string,
  state: string | null,
): string {
  const url = new URL(redirectUri);
  url.searchParams.set("error", error);
  url.searchParams.set("error_description", description);
  if (state) url.searchParams.set("state", state);
  return url.toString();
}

export function redirectWithCode(
  redirectUri: string,
  code: string,
  state: string | null,
): string {
  const url = new URL(redirectUri);
  url.searchParams.set("code", code);
  if (state) url.searchParams.set("state", state);
  return url.toString();
}
