import logger from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { BanError, banUser, unbanUser } from "@/lib/services/ban.service";
import {
  adjustUserCredits,
  CreditAdjustmentError,
} from "@/lib/services/creditAdjustment.service";
import { stampAmount } from "../../currency";
import { conflict, invalid } from "../../errors";
import type { AdminContext } from "../../module";
import { apiServiceActor } from "../../serviceActor";
import { created, ok } from "../../types";
import { apiErrorFor } from "../shared/serviceErrors";
import { balanceSummary } from "./balance";
import { loadUserSummaryRow } from "./detail";
import { ledgerSelect, serializeLedger } from "./ledger";
import { serializeUserHeader } from "./serialize";

// an actor without an account cannot be matched by id, so match their slack id or email
async function assertNotSelfByIdentity(context: AdminContext, userId: string) {
  const { claims } = context;
  if (claims.role === "superadmin") return;
  const resolved = await context.actor();
  if (resolved.userId) return;
  const target = await prisma.user.findUnique({
    where: { id: userId },
    select: { slackId: true, email: true },
  });
  const sameSlack =
    claims.actorSlackId !== "" && target?.slackId === claims.actorSlackId;
  const sameEmail = target?.email?.toLowerCase() === claims.actor.toLowerCase();
  if (sameSlack || sameEmail) throw conflict("You cannot act on yourself.");
}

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
  await assertNotSelfByIdentity(context, userId);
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
  await assertNotSelfByIdentity(context, userId);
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
  // the adjustment is committed, so the answer is best effort and never throws
  try {
    const entry = await prisma.creditTransaction.findUnique({
      where: { id: result.transactionId },
      select: ledgerSelect,
    });
    if (!entry) throw new Error("adjustment row missing");
    const [adjustment] = await serializeLedger([entry], claims.pii);
    return created({
      adjustment,
      balance: await balanceSummary(userId, result.balance),
    });
  } catch (error) {
    logger.error(
      {
        err: error instanceof Error ? error.message : String(error),
        transactionId: result.transactionId,
      },
      "thesis_admin_balance_answer_fallback",
    );
    return created({
      adjustment: {
        id: result.transactionId,
        amount: stampAmount(body.amount),
        kind: "adjusted",
        reason: body.reason,
        by: null,
        ref: null,
        at: new Date().toISOString(),
      },
      balance: { available: stampAmount(result.balance) },
    });
  }
}
