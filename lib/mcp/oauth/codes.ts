import { prisma } from "@/lib/prisma";
import { hashOpaqueToken, randomOpaqueToken } from "./opaque";
import type { AuthorizeRequest } from "./requests";

const codeTtlMs = 5 * 60 * 1000;

export async function createAuthorizationCode(
  userId: string,
  request: AuthorizeRequest,
): Promise<string> {
  const code = randomOpaqueToken("mcp_code_");
  await prisma.mcpOAuthCode.create({
    data: {
      codeHash: hashOpaqueToken(code),
      clientId: request.clientId,
      userId,
      redirectUri: request.redirectUri,
      codeChallenge: request.codeChallenge,
      scopes: request.scopes,
      resource: request.resource,
      expiresAt: new Date(Date.now() + codeTtlMs),
    },
  });
  return code;
}
