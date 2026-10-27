import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { hasRole } from "@/lib/org";
import { Role } from "@/generated/prisma/enums";
import type { Prisma } from "@/generated/prisma/client";
import { iso, page, pageArgs, toolResult, type McpActor } from "../shared";

const pageFields = {
  limit: z.number().int().min(1).max(100).default(20),
  offset: z.number().int().min(0).default(0),
};

export function registerUserReadTools(server: McpServer, actor: McpActor): void {
  server.registerTool(
    "list_users",
    {
      description: "List users with role, credit balance, project and shop-order counts.",
      inputSchema: z.object({
        role: z.enum(Role).optional(),
        query: z.string().trim().min(1).optional(),
        ...pageFields,
      }),
    },
    async ({ role, query, limit, offset }) => {
      const where: Prisma.UserWhereInput = {};
      if (role) where.role = role;
      if (query) {
        where.OR = [
          { displayName: { contains: query, mode: "insensitive" } },
          { email: { contains: query, mode: "insensitive" } },
        ];
      }

      const { take, skip } = pageArgs(limit, offset);
      const [rows, total] = await Promise.all([
        prisma.user.findMany({
          where,
          orderBy: { createdAt: "desc" },
          take,
          skip,
          select: {
            id: true,
            displayName: true,
            email: true,
            role: true,
            creditsBalance: true,
            createdAt: true,
            _count: { select: { projects: true, shopOrders: true } },
          },
        }),
        prisma.user.count({ where }),
      ]);

      const items = rows.map((row) => ({ ...row, createdAt: iso(row.createdAt) }));
      return toolResult(page(items, total, limit, offset));
    },
  );

  server.registerTool(
    "get_user",
    {
      description: "Fetch one user with linked accounts, eligibility and record counts.",
      inputSchema: z.object({ id: z.string().min(1) }),
    },
    async ({ id }) => {
      const user = await prisma.user.findUnique({
        where: { id },
        select: {
          id: true,
          name: true,
          displayName: true,
          email: true,
          role: true,
          creditsBalance: true,
          createdAt: true,
          slackId: true,
          hcaId: true,
          hackatimeUid: true,
          hackatimeGithubUsername: true,
          hackatimeLinkedAt: true,
          yswsEligible: true,
          verificationStatus: true,
          _count: {
            select: {
              projects: true,
              journalEntries: true,
              submissions: true,
              shopOrders: true,
              createdOrders: true,
              receivedOrders: true,
            },
          },
        },
      });
      if (!user) throw new Error("User not found.");

      const { name, createdAt, hackatimeLinkedAt, ...rest } = user;
      return toolResult({
        ...rest,
        ...(hasRole(actor.role, "SUPERADMIN") ? { name } : {}),
        createdAt: iso(createdAt),
        hackatimeLinkedAt: iso(hackatimeLinkedAt),
      });
    },
  );
}
