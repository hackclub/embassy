import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { iso, requireMcpScope, toolResult, type McpActor } from "./shared";
import { registerCreditReadTools } from "./read/credits";
import { registerJournalReadTools } from "./read/journals";
import { registerPassportReadTools } from "./read/passport";
import { registerProjectReadTools } from "./read/projects";
import { registerShopReadTools } from "./read/shop";
import { registerSubmissionReadTools } from "./read/submissions";
import { registerUserReadTools } from "./read/users";

export function registerReadTools(server: McpServer, actor: McpActor): void {
  requireMcpScope(actor, "admin:read");

  server.registerTool(
    "whoami",
    {
      description: "Show the token owner, role, scopes, expiry and last use.",
      inputSchema: z.object({}),
    },
    async () => {
      const [user, token] = await Promise.all([
        prisma.user.findUnique({
          where: { id: actor.userId },
          select: { displayName: true, email: true, role: true },
        }),
        prisma.mcpToken.findUnique({
          where: { id: actor.tokenId },
          select: { lastUsedAt: true, createdAt: true },
        }),
      ]);
      if (!user) throw new Error("User not found.");
      if (!token) throw new Error("Token not found.");

      return toolResult({
        userId: actor.userId,
        displayName: user.displayName,
        email: user.email,
        role: user.role,
        tokenId: actor.tokenId,
        tokenName: actor.tokenName,
        scopes: actor.scopes,
        expiresAt: iso(actor.expiresAt),
        lastUsedAt: iso(token.lastUsedAt),
        createdAt: iso(token.createdAt),
      });
    },
  );

  registerUserReadTools(server, actor);
  registerProjectReadTools(server, actor);
  registerJournalReadTools(server, actor);
  registerSubmissionReadTools(server, actor);
  registerCreditReadTools(server, actor);
  registerPassportReadTools(server, actor);
  registerShopReadTools(server, actor);
}
