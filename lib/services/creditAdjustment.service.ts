import { auditLog } from "@/lib/audit";
import { MAX_CREDIT_ADJUSTMENT } from "@/lib/constants";
import { prisma } from "@/lib/prisma";
import { adjustCreditsWithEntry } from "@/lib/services/credits.service";
import { withAuditExtra, type ServiceActor } from "@/lib/services/serviceActor";

export type CreditAdjustmentErrorKind = "invalid" | "conflict" | "notFound";

export class CreditAdjustmentError extends Error {
  constructor(
    message: string,
    readonly kind: CreditAdjustmentErrorKind,
  ) {
    super(message);
  }
}

export interface CreditAdjustmentResult {
  transactionId: string;
  balance: number;
  email: string | null;
}

// ledger notes start with who made the adjustment: a user id, or this tag for an actor without an account
export const unknownActorTag = "thesis";

export function adjustmentNote(actor: ServiceActor, reason: string): string {
  return `${actor.userId ?? unknownActorTag}: ${reason}`;
}

export async function adjustUserCredits(input: {
  actor: ServiceActor;
  actorIsSuperadmin: boolean;
  targetId: string;
  amount: number;
  reason: string;
  kind?: string;
}): Promise<CreditAdjustmentResult> {
  const { actor, targetId, amount } = input;
  if (!Number.isInteger(amount) || amount === 0) {
    throw new CreditAdjustmentError("Amount cannot be zero.", "invalid");
  }
  if (Math.abs(amount) > MAX_CREDIT_ADJUSTMENT) {
    throw new CreditAdjustmentError(
      `Adjustments are capped at ${MAX_CREDIT_ADJUSTMENT} credits.`,
      "invalid",
    );
  }
  const target = await prisma.user.findUnique({
    where: { id: targetId },
    select: { id: true, email: true },
  });
  if (!target) {
    throw new CreditAdjustmentError(
      "No account found with that id.",
      "notFound",
    );
  }
  // admins can spend credits themselves, so a self-grant is a conflict of interest
  if (actor.userId === target.id && !input.actorIsSuperadmin) {
    throw new CreditAdjustmentError(
      "You cannot adjust your own credits. Ask a superadmin.",
      "conflict",
    );
  }

  const sign = amount > 0 ? "+" : "";
  const result = await prisma.$transaction(async (tx) => {
    const entry = await adjustCreditsWithEntry(
      target.id,
      amount,
      adjustmentNote(actor, input.reason),
      tx,
    );
    await auditLog(
      {
        entityType: "User",
        entityId: target.id,
        action: "CREDITS_ADJUSTED",
        actor: actor.auditActor,
        actorType: actor.actorType,
        afterValue: withAuditExtra(actor, {
          amount,
          reason: input.reason,
          ...(input.kind ? { kind: input.kind } : {}),
        }),
        description: `${sign}${amount} credits to ${target.email}: ${input.reason}`,
      },
      tx,
    );
    return entry;
  });
  return {
    transactionId: result.transactionId,
    balance: result.balance,
    email: target.email,
  };
}
