import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { hasAcceptedShopTerms } from "@/lib/shop-terms";
import { nameSelectFor } from "@/lib/viewerNames";
import { spendCredits } from "./credits.service";
import { ShopError } from "./shop.service";

const latestTipCount = 100;
const badKeyMessage =
  "That tip did not go through. Reload the page and try again.";

async function ownTotal(
  client: Prisma.TransactionClient,
  userId: string,
): Promise<number> {
  const sum = await client.reviewerTip.aggregate({
    where: { userId },
    _sum: { amount: true },
  });
  return sum._sum.amount ?? 0;
}

export async function loadOwnTipTotal(userId: string): Promise<number> {
  return ownTotal(prisma, userId);
}

export async function tipReviewers(input: {
  userId: string;
  amount: number;
  tipKey: string;
}): Promise<number> {
  const { userId, amount } = input;
  if (!Number.isSafeInteger(amount) || amount < 1) {
    throw new ShopError(
      "invalid_amount",
      "Pick a whole number of stamps, at least 1.",
    );
  }
  const parsedKey = z.uuid().safeParse(input.tipKey);
  if (!parsedKey.success) throw new ShopError("invalid_key", badKeyMessage);
  const tipKey = parsedKey.data.toLowerCase();

  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;
    const user = await tx.user.findUnique({
      where: { id: userId },
      select: { bannedAt: true, shopTermsVersion: true },
    });
    if (!user || user.bannedAt) {
      throw new ShopError("banned", "Your account can't use the shop.");
    }
    if (!hasAcceptedShopTerms(user.shopTermsVersion)) {
      throw new ShopError("terms", "Agree to the shop terms first.");
    }

    const sent = await tx.reviewerTip.findUnique({
      where: { id: tipKey },
      select: { userId: true },
    });
    if (sent) {
      if (sent.userId !== userId)
        throw new ShopError("invalid_key", badKeyMessage);
      return ownTotal(tx, userId);
    }

    await spendCredits(
      {
        userId,
        amount,
        entryId: `reviewerTip_${tipKey}`,
        description: "Tip for the reviewers",
        actor: { id: userId, actorType: "RECIPIENT" },
      },
      tx,
    );
    await tx.reviewerTip.create({ data: { id: tipKey, userId, amount } });
    return ownTotal(tx, userId);
  });
}

export async function loadTipSummary(canViewNames: boolean) {
  const [totals, people, latest] = await Promise.all([
    prisma.reviewerTip.aggregate({
      _sum: { amount: true },
      _count: { _all: true },
    }),
    prisma.reviewerTip.groupBy({
      by: ["userId"],
      where: { userId: { not: null } },
    }),
    prisma.reviewerTip.findMany({
      orderBy: { createdAt: "desc" },
      take: latestTipCount,
      select: {
        id: true,
        amount: true,
        createdAt: true,
        user: { select: nameSelectFor(canViewNames) },
      },
    }),
  ]);
  return {
    totalStamps: totals._sum.amount ?? 0,
    tipCount: totals._count._all,
    peopleCount: people.length,
    latest,
  };
}
