import { prisma } from "@/lib/prisma";
import { BanError, banUser, unbanUser } from "@/lib/services/ban.service";
import {
  adjustUserCredits,
  CreditAdjustmentError,
} from "@/lib/services/creditAdjustment.service";
import { invalid, notFound } from "../../errors";
import type { AdminContext } from "../../module";
import { apiServiceActor } from "../../serviceActor";
import { created, ok } from "../../types";
import { apiErrorFor } from "../shared/serviceErrors";
import { balanceSummary } from "./balance";
import { loadUserSummaryRow } from "./detail";
import { ledgerSelect, serializeLedger } from "./ledger";
import { serializeUserHeader } from "./serialize";

async function userAnswer(userId: string, pii: boolean) {
  const row = await loadUserSummaryRow(userId, pii);
  return { user: await serializeUserHeader(row, pii) };
}

export async function banHandler(
  context: AdminContext<object, { reason: string; expiresAt?: Date | null }>,
) {
  const { claims, params, body } = context;
  const userId = params.id as string;
  if (body.expiresAt) {
    throw invalid("Embassy bans do not expire.", "expires_at");
  }
  const actor = await apiServiceActor(context);
  try {
    await banUser({ actor, targetId: userId, reason: body.reason });
  } catch (error) {
    if (error instanceof BanError) throw apiErrorFor(error.kind, error.message);
    throw error;
  }
  return ok(await userAnswer(userId, claims.pii));
}

export async function unbanHandler(context: AdminContext) {
  const userId = context.params.id as string;
  const actor = await apiServiceActor(context);
  try {
    await unbanUser({ actor, targetId: userId });
  } catch (error) {
    if (error instanceof BanError) throw apiErrorFor(error.kind, error.message);
    throw error;
  }
  return ok(await userAnswer(userId, context.claims.pii));
}

export async function adjustBalanceHandler(
  context: AdminContext<
    object,
    { amount: number; reason: string; kind: "manual" | "correction" }
  >,
) {
  const { claims, params, body } = context;
  const userId = params.id as string;
  const actor = await apiServiceActor(context);
  let result;
  try {
    result = await adjustUserCredits({
      actor,
      actorIsSuperadmin: claims.role === "superadmin",
      targetId: userId,
      amount: body.amount,
      reason: body.reason,
      kind: body.kind,
    });
  } catch (error) {
    if (error instanceof CreditAdjustmentError) {
      throw apiErrorFor(error.kind, error.message);
    }
    throw error;
  }
  const entry = await prisma.creditTransaction.findUnique({
    where: { id: result.transactionId },
    select: ledgerSelect,
  });
  if (!entry) throw notFound("The adjustment was not found.");
  const [adjustment] = await serializeLedger([entry], claims.pii);
  return created({
    adjustment,
    balance: await balanceSummary(userId, result.balance),
  });
}
