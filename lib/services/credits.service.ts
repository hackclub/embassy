import { prisma } from "@/lib/prisma";
import { auditLog } from "@/lib/audit";
import type { Prisma } from "@/generated/prisma/client";

export type CreditActorType =
  | "ORGANIZER"
  | "ADMIN"
  | "SYSTEM"
  | "RECIPIENT"
  | "API";

export interface CreditActor {
  id: string;
  actorType: CreditActorType;
}

export const SYSTEM_ACTOR: CreditActor = { id: "system", actorType: "SYSTEM" };

export interface AddCreditsInput {
  userId: string;
  amount: number;
  type: "EARNED" | "ADJUSTED" | "REFUNDED";
  submissionId?: string;
  shopOrderId?: string;
  description?: string;
  actor?: CreditActor;
}

export interface SpendCreditsInput {
  userId: string;
  amount: number;
  shopOrderId?: string;
  description?: string;
  actor?: CreditActor;
  itemId?: string;
  itemName?: string;
  quantity?: number;
  entryId?: string;
}

type TxClient = Prisma.TransactionClient;

export async function getBalance(userId: string): Promise<number> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { creditsBalance: true },
  });
  return user?.creditsBalance ?? 0;
}

export async function addCredits(
  input: AddCreditsInput,
  tx: TxClient = prisma
): Promise<number> {
  if (input.amount <= 0) throw new Error("amount must be +ve");
  const holder = await tx.user.findUnique({
    where: { id: input.userId },
    select: { bannedAt: true, creditsBalance: true },
  });
  // ari webhooks and settlement still land after a ban; skip so they do not retry forever
  if (holder?.bannedAt) return holder.creditsBalance;
  await tx.creditTransaction.create({
    data: {
      userId: input.userId,
      amount: input.amount,
      type: input.type,
      submissionId: input.submissionId ?? null,
      shopOrderId: input.shopOrderId,
      description: input.description ?? null,
    },
  });
  const updated = await tx.user.update({
    where: { id: input.userId },
    data: { creditsBalance: { increment: input.amount } },
    select: { creditsBalance: true },
  });
  const actor = input.actor ?? SYSTEM_ACTOR;
  await auditLog(
    {
      entityType: input.submissionId ? "Submission" : "User",
      entityId: input.submissionId ?? input.userId,
      action: "CREDITS_AWARDED",
      actor: actor.id,
      actorType: actor.actorType,
      afterValue: {
        amount: input.amount,
        balanceBefore: updated.creditsBalance - input.amount,
        balanceAfter: updated.creditsBalance,
        userId: input.userId,
        type: input.type,
      },
      description:
        input.description ?? `Awarded ${input.amount} credits to a maker account`,
    },
    tx,
  );
  return updated.creditsBalance;
}

export async function spendCredits(
  input: SpendCreditsInput,
  tx: TxClient = prisma
): Promise<number> {
  if (input.amount <= 0) throw new Error("amount must be +ve");

  const updated = await tx.user.updateMany({
    where: { id: input.userId, creditsBalance: { gte: input.amount } },
    data: { creditsBalance: { decrement: input.amount } },
  });
  if (updated.count === 0) {
    const err = new Error("Insufficient credits") as Error & { code?: string };
    err.code = "INSUFFICIENT_CREDITS";
    throw err;
  }

  await tx.creditTransaction.create({
    data: {
      id: input.entryId,
      userId: input.userId,
      amount: -input.amount,
      type: "SPENT",
      shopOrderId: input.shopOrderId ?? null,
      description: input.description ?? null,
    },
  });
  const user = await tx.user.findUniqueOrThrow({
    where: { id: input.userId },
    select: { creditsBalance: true },
  });
  const actor = input.actor ?? SYSTEM_ACTOR;
  await auditLog(
    {
      entityType: input.shopOrderId ? "ShopOrder" : "User",
      entityId: input.shopOrderId ?? input.userId,
      action: "CREDITS_SPENT",
      actor: actor.id,
      actorType: actor.actorType,
      afterValue: {
        amount: -input.amount,
        balanceBefore: user.creditsBalance + input.amount,
        balanceAfter: user.creditsBalance,
        userId: input.userId,
        itemId: input.itemId ?? null,
        itemName: input.itemName ?? null,
        quantity: input.quantity ?? null,
      },
      description:
        input.description ??
        (input.itemName
          ? `Spent ${input.amount} credits on ${input.itemName}`
          : `Spent ${input.amount} credits`),
    },
    tx,
  );
  return user.creditsBalance;
}

export interface CreditAdjustment {
  balance: number;
  transactionId: string;
}

export async function adjustCreditsWithEntry(
  userId: string,
  amount: number,
  description?: string,
  tx?: Prisma.TransactionClient
): Promise<CreditAdjustment> {
  if (!Number.isInteger(amount) || amount === 0) {
    throw new Error("amount must be a non-zero integer");
  }
  const run = async (t: Prisma.TransactionClient) => {
    // admin adjustments may take a balance negative; spendCredits still guards purchases
    const user = await t.user.update({
      where: { id: userId },
      data: { creditsBalance: { increment: amount } },
      select: { creditsBalance: true },
    });
    const entry = await t.creditTransaction.create({
      data: {
        userId,
        amount,
        type: "ADJUSTED",
        description: description ?? null,
      },
      select: { id: true },
    });
    return { balance: user.creditsBalance, transactionId: entry.id };
  };
  return tx ? run(tx) : prisma.$transaction(run);
}

export async function adjustCredits(
  userId: string,
  amount: number,
  description?: string,
  tx?: Prisma.TransactionClient
): Promise<number> {
  const adjustment = await adjustCreditsWithEntry(userId, amount, description, tx);
  return adjustment.balance;
}

export async function getTransactionHistory(
  userId: string,
  limit = 50,
): Promise<Awaited<ReturnType<typeof prisma.creditTransaction.findMany>>> {
  return prisma.creditTransaction.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: limit,
  });
}
