"use server";

import { redirect } from "next/navigation";
import { auditLogSafe } from "@/lib/audit";
import { signInPageUrl } from "@/lib/auth-url";
import { hasRole, getCurrentUserWithRole } from "@/lib/org";
import { createAuthorizationCode } from "@/lib/mcp/oauth/codes";
import {
  redirectWithCode,
  redirectWithError,
  validateAuthorizeParams,
} from "@/lib/mcp/oauth/requests";

export type ConsentState = { error?: string } | undefined;

const authorizeKeys = [
  "response_type",
  "client_id",
  "redirect_uri",
  "code_challenge",
  "code_challenge_method",
  "state",
  "resource",
  "scope",
] as const;

function readParams(formData: FormData): Record<string, string> {
  const params: Record<string, string> = {};
  for (const key of authorizeKeys) {
    const value = formData.get(key);
    if (typeof value === "string") params[key] = value;
  }
  return params;
}

function authorizePath(params: Record<string, string>): string {
  const query = new URLSearchParams();
  for (const key of authorizeKeys) {
    const value = params[key];
    if (value) query.set(key, value);
  }
  return `/oauth/authorize?${query.toString()}`;
}

export async function decideOAuthAction(
  _prev: ConsentState,
  formData: FormData,
): Promise<ConsentState> {
  const params = readParams(formData);
  const validation = await validateAuthorizeParams(params);
  if (!validation.ok) {
    return { error: validation.description };
  }

  const user = await getCurrentUserWithRole();
  if (!user) {
    redirect(signInPageUrl(authorizePath(params)));
  }
  if (!hasRole(user.role, "ADMIN")) {
    return { error: "Admin access is required to authorize an MCP client." };
  }

  if (formData.get("decision") !== "approve") {
    redirect(
      redirectWithError(
        validation.request.redirectUri,
        "access_denied",
        "The user denied access.",
        validation.request.state,
      ),
    );
  }

  const code = await createAuthorizationCode(user.id, validation.request);
  await auditLogSafe({
    entityType: "McpOAuthClient",
    entityId: validation.request.clientId,
    action: "MCP_OAUTH_CONSENT_APPROVED",
    actor: user.id,
    actorType: "ADMIN",
    afterValue: {
      clientId: validation.request.clientId,
      resource: validation.request.resource,
      scopes: validation.request.scopes
    },
    description: "Approved OAuth consent for an MCP client"
  });
  redirect(
    redirectWithCode(
      validation.request.redirectUri,
      code,
      validation.request.state,
    ),
  );
}
