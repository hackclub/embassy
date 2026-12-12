import { prisma } from "@/lib/prisma";
import type { LedgerTransaction } from "@/lib/userLedger";
import { nameSelectFor } from "@/lib/viewerNames";

export async function loadUserLedger(
  userId: string,
  canViewNames: boolean,
): Promise<LedgerTransaction[]> {
  const personSelect = { id: true, ...nameSelectFor(canViewNames) } as const;
  return prisma.creditTransaction.findMany({
    where: { userId },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: {
      id: true,
      amount: true,
      type: true,
      description: true,
      createdAt: true,
      submission: {
        select: {
          id: true,
          title: true,
          status: true,
          createdAt: true,
          reviewedAt: true,
          ariDecision: true,
          ariApprovedHours: true,
          reviewer: { select: personSelect },
          project: { select: { id: true, title: true } },
        },
      },
      shopOrder: {
        select: {
          id: true,
          quantity: true,
          status: true,
          createdAt: true,
          fulfilledAt: true,
          fulfillmentNote: true,
          cancelledAt: true,
          item: { select: { name: true } },
          fulfilledBy: { select: personSelect },
          cancelledBy: { select: personSelect },
        },
      },
    },
  });
}
