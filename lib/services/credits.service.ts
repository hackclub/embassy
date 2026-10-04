import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";

export interface AddCreditsInput {
  userId: string;
  amount: number;
  type: "EARNED" | "ADJUSTED" | "REFUNDED";
  submissionId?: string;
  description?: string;
}

export interface SpendCreditsInput {
  userId: string;
  amount: number;
  shopOrderId?: string;
  description?: string;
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
  await tx.creditTransaction.create({
    data: {
      userId: input.userId,
      amount: input.amount,
      type: input.type,
      submissionId: input.submissionId ?? null,
      description: input.description ?? null,
    },
  });
  const updated = await tx.user.update({
    where: { id: input.userId },
    data: { creditsBalance: { increment: input.amount } },
    select: { creditsBalance: true },
  });
  return updated.creditsBalance;
}

export async function spendCredits(
  input: SpendCreditsInput,
  tx: TxClient = prisma
): Promise<number> {
  if (input.amount <= 0) throw new Error("amount must be +ve");

  // conditional update so concurrent spends can't overdraw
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
  return user.creditsBalance;
}

/**
 * Move credits and record the ledger row atomically.
 *
 * Pass `tx` to compose this into a larger transaction -- specifically so the
 * caller's audit write can join the same transaction. Previously the mutation
 * committed on its own and the audit insert was a separate statement, so a
 * transient failure between them returned a 500 for an adjustment that had
 * already been applied; the admin's natural response was to retry, and because
 * the action is not idempotent that applied the adjustment twice (up to the
 * ±100k ceiling).
 *
 * With `tx` supplied, the caller owns commit/rollback: either the balance moves
 * and the audit row exists, or neither happened.
 */
export async function adjustCredits(
  userId: string,
  amount: number,
  description?: string,
  tx?: Prisma.TransactionClient
): Promise<number> {
  if (!Number.isInteger(amount) || amount === 0) {
    throw new Error("amount must be a non-zero integer");
  }
  const run = async (t: Prisma.TransactionClient) => {
    const updated = await t.user.updateMany({
      where: {
        id: userId,
        ...(amount < 0 ? { creditsBalance: { gte: -amount } } : {}),
      },
      data: { creditsBalance: { increment: amount } },
    });
    if (updated.count === 0) {
      const err = new Error("Cannot adjust below zero") as Error & { code?: string };
      err.code = "INSUFFICIENT_CREDITS";
      throw err;
    }
    await t.creditTransaction.create({
      data: {
        userId,
        amount,
        type: "ADJUSTED",
        description: description ?? null,
      },
    });
    const user = await t.user.findUniqueOrThrow({
      where: { id: userId },
      select: { creditsBalance: true },
    });
    return user.creditsBalance;
  };
  return tx ? run(tx) : prisma.$transaction(run);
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
