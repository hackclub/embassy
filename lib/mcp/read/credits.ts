import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { actorNameResolver, actorNameSelect } from "./actorNames";
import { prisma } from "@/lib/prisma";
import { CreditTransactionType } from "@/generated/prisma/enums";
import type { Prisma } from "@/generated/prisma/client";
import { iso, page, pageArgs, toolResult, type McpActor } from "../shared";

const pageFields = {
  limit: z.number().int().min(1).max(100).default(20),
  offset: z.number().int().min(0).default(0),
};

export function registerCreditReadTools(server: McpServer, actor: McpActor): void {
  server.registerTool(
    "list_credit_transactions",
    {
      description: "List credit ledger entries, with the owner's balance when filtered by user.",
      inputSchema: z.object({
        userId: z.string().min(1).optional(),
        type: z.enum(CreditTransactionType).optional(),
        ...pageFields,
      }),
    },
    async ({ userId, type, limit, offset }) => {
      const where: Prisma.CreditTransactionWhereInput = {};
      if (userId) where.userId = userId;
      if (type) where.type = type;

      const { take, skip } = pageArgs(limit, offset);
      const [rows, total, user] = await Promise.all([
        prisma.creditTransaction.findMany({
          where,
          orderBy: { createdAt: "desc" },
          take,
          skip,
          select: {
            id: true,
            userId: true,
            user: { select: actorNameSelect(actor) },
            amount: true,
            type: true,
            description: true,
            submissionId: true,
            shopOrderId: true,
            createdAt: true,
          },
        }),
        prisma.creditTransaction.count({ where }),
        userId
          ? prisma.user.findUnique({ where: { id: userId }, select: { creditsBalance: true } })
          : null,
      ]);
      if (userId && !user) throw new Error("User not found.");

      const nameOf = await actorNameResolver(
        actor,
        rows.map((row) => row.user),
      );
      const items = rows.map((row) => ({
        id: row.id,
        userId: row.userId,
        displayName: nameOf(row.user),
        amount: row.amount,
        type: row.type,
        description: row.description,
        submissionId: row.submissionId,
        shopOrderId: row.shopOrderId,
        createdAt: iso(row.createdAt),
      }));

      return toolResult({
        ...page(items, total, limit, offset),
        ...(user ? { balance: user.creditsBalance } : {}),
      });
    },
  );
}
