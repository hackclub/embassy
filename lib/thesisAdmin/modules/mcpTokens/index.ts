import { prisma } from "@/lib/prisma";
import { McpTokenError, revokeMcpTokenAs } from "@/lib/mcp/token-service";
import { notFound } from "../../errors";
import { defineModule, defineRoute } from "../../module";
import { buildPage, pageFields, pageWindow } from "../../pagination";
import { apiServiceActor } from "../../serviceActor";
import { ok } from "../../types";
import { peopleById, unknownPerson } from "../shared/people";
import { apiErrorFor } from "../shared/serviceErrors";

const tokenSelect = {
  id: true,
  userId: true,
  name: true,
  tokenDisplay: true,
  scopes: true,
  createdAt: true,
  expiresAt: true,
  lastUsedAt: true,
  revokedAt: true,
} as const;

type TokenRow = {
  id: string;
  userId: string;
  name: string;
  tokenDisplay: string;
  scopes: string[];
  createdAt: Date;
  expiresAt: Date | null;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
};

const iso = (date: Date | null) => (date ? date.toISOString() : null);

async function serializeTokens(rows: readonly TokenRow[], pii: boolean) {
  const owners = await peopleById(
    rows.map((row) => row.userId),
    pii,
  );
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    owner: owners.get(row.userId) ?? unknownPerson(row.userId),
    scopes: row.scopes,
    display: row.tokenDisplay,
    created_at: row.createdAt.toISOString(),
    expires_at: iso(row.expiresAt),
    last_used_at: iso(row.lastUsedAt),
    revoked_at: iso(row.revokedAt),
  }));
}

export const mcpTokensModule = defineModule({
  key: "mcp_tokens",
  actions: ["list", "revoke"],
  routes: [
    defineRoute({
      method: "GET",
      pattern: "/mcp_tokens",
      action: "list",
      query: pageFields,
      handler: async (context) => {
        const { claims, query } = context;
        const window = pageWindow(query);
        // admins manage their own tokens, superadmins see every token
        const resolved = await context.actor();
        const where =
          claims.role === "superadmin"
            ? {}
            : { userId: resolved.userId ?? "no-account" };
        const [rows, total] = await Promise.all([
          prisma.mcpToken.findMany({
            where,
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            skip: window.offset,
            take: window.limit + 1,
            select: tokenSelect,
          }),
          prisma.mcpToken.count({ where }),
        ]);
        const page = buildPage(rows, window, total);
        return ok({
          ...page,
          data: await serializeTokens(page.data, claims.pii),
        });
      },
    }),
    defineRoute({
      method: "DELETE",
      pattern: "/mcp_tokens/:id",
      action: "revoke",
      handler: async (context) => {
        const tokenId = context.params.id as string;
        const actor = await apiServiceActor(context);
        try {
          await revokeMcpTokenAs(
            {
              ...actor,
              canRevokeAny: context.claims.role === "superadmin",
            },
            tokenId,
          );
        } catch (error) {
          if (error instanceof McpTokenError) {
            throw apiErrorFor(error.kind, error.message);
          }
          throw error;
        }
        const row = await prisma.mcpToken.findUnique({
          where: { id: tokenId },
          select: tokenSelect,
        });
        if (!row) throw notFound("That token no longer exists.");
        const [token] = await serializeTokens([row], context.claims.pii);
        return ok({ token });
      },
    }),
  ],
});
