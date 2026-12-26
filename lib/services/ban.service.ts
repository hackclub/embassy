import { prisma } from "@/lib/prisma";
import { auditLog } from "@/lib/audit";
import { isSuperadminEmail } from "@/lib/superadmins";
import { expireExplore } from "@/lib/exploreCache";
import { lockSubmissionUser } from "@/lib/submission-accounting";
import { addCredits, adjustCredits } from "@/lib/services/credits.service";
import { withAuditExtra, type ServiceActor } from "@/lib/services/serviceActor";
import logger from "@/lib/logger";

export type BanErrorKind = "conflict" | "notFound";

export class BanError extends Error {
  constructor(
    message: string,
    readonly kind: BanErrorKind = "conflict",
  ) {
    super(message);
  }
}

export type BanActor = ServiceActor;

export interface BanSummary {
  creditsRevoked: number;
  shopOrdersCancelled: number;
  giftsCancelled: number;
  passportOrdersCancelled: number;
  projectsFlagged: number;
  submissionsToWithdraw: string[];
}

const finalOrderStates = ["DELIVERED", "CANCELLED", "ERROR"] as const;

function projectFlagReason(reason: string): string {
  return `Account banned: ${reason}`;
}

export async function banUser(input: {
  actor: BanActor;
  targetId: string;
  reason: string;
}): Promise<BanSummary> {
  const { actor, targetId } = input;
  const reason = input.reason.trim();
  if (!reason) throw new BanError("Give a reason for the ban.");
  if (actor.userId === targetId) throw new BanError("You cannot ban yourself.");

  const summary = await prisma.$transaction(async (transaction) => {
    await lockSubmissionUser(transaction, targetId);
    const target = await transaction.user.findUnique({
      where: { id: targetId },
      select: {
        id: true,
        email: true,
        role: true,
        bannedAt: true,
        creditsBalance: true,
      },
    });
    if (!target) throw new BanError("That user no longer exists.", "notFound");
    if (target.bannedAt) throw new BanError("That user is already banned.");
    if (target.role === "SUPERADMIN" || isSuperadminEmail(target.email)) {
      throw new BanError("Superadmins cannot be banned. Change their role first.");
    }

    const now = new Date();
    await transaction.user.update({
      where: { id: targetId },
      data: { bannedAt: now, bannedReason: reason, bannedById: actor.userId },
    });

    const creditsRevoked = target.creditsBalance;
    if (creditsRevoked > 0) {
      await adjustCredits(
        targetId,
        -creditsRevoked,
        projectFlagReason(reason),
        transaction,
      );
    }

    // no refund: the balance is zeroed above, so cancelled orders stay unpaid
    const pendingShopOrders = await transaction.shopOrder.findMany({
      where: { userId: targetId, status: "PENDING" },
      select: { id: true, itemId: true, quantity: true },
    });
    const cancelled: typeof pendingShopOrders = [];
    for (const order of pendingShopOrders) {
      // an admin can mark it delivered after the read above
      const claimed = await transaction.shopOrder.updateMany({
        where: { id: order.id, status: "PENDING" },
        data: {
          status: "CANCELLED",
          cancelledAt: now,
          cancelledById: actor.userId,
          fulfillmentNote: "Cancelled: account banned.",
        },
      });
      if (claimed.count === 0) continue;
      cancelled.push(order);
      const gift = await transaction.shopGift.findUnique({
        where: { shopOrderId: order.id },
        select: { senderId: true, creditsSpent: true },
      });
      // the sender paid for it, and only the receiver is being banned
      if (gift && gift.senderId !== targetId && gift.creditsSpent > 0) {
        await addCredits(
          {
            userId: gift.senderId,
            amount: gift.creditsSpent,
            type: "REFUNDED",
            shopOrderId: order.id,
            description: "Refund for a gift that could not be delivered",
            actor: { id: actor.auditActor, actorType: "ADMIN" },
          },
          transaction,
        );
      }
      await transaction.shopItem.updateMany({
        where: { id: order.itemId, stock: { gte: 0 } },
        data: { stock: { increment: order.quantity } },
      });
    }

    // unopened gifts go the same way: stock returns, stamps do not
    const open = { redeemedAt: null, canceledAt: null };
    const openGifts = await transaction.shopGift.findMany({
      where: { senderId: targetId, ...open },
      select: { id: true, itemId: true, quantity: true },
    });
    let giftsCancelled = 0;
    for (const gift of openGifts) {
      const claimed = await transaction.shopGift.updateMany({
        where: { id: gift.id, ...open },
        data: { canceledAt: now },
      });
      if (claimed.count === 0) continue;
      giftsCancelled += 1;
      await transaction.shopItem.updateMany({
        where: { id: gift.itemId, stock: { gte: 0 } },
        data: { stock: { increment: gift.quantity } },
      });
    }

    const passportOrders = await transaction.passportOrder.updateMany({
      where: {
        currentState: { notIn: [...finalOrderStates] },
        OR: [
          { createdByUserId: targetId },
          { recipientUserId: targetId },
          { shopOrderId: { in: cancelled.map((order) => order.id) } },
        ],
      },
      data: { currentState: "CANCELLED", note: "Cancelled: account banned." },
    });

    const flagged = await transaction.project.updateMany({
      where: { userId: targetId, flaggedAt: null },
      data: {
        flaggedAt: now,
        flaggedReason: projectFlagReason(reason),
        flaggedById: actor.userId,
      },
    });

    // tokens: the jwt callback rejects the browser session, these cover API access
    await transaction.mcpToken.updateMany({
      where: { userId: targetId, revokedAt: null },
      data: { revokedAt: now },
    });
    await transaction.mcpOAuthRefreshToken.updateMany({
      where: { userId: targetId, revokedAt: null },
      data: { revokedAt: now },
    });
    await transaction.session.deleteMany({ where: { userId: targetId } });

    const forwarded = await transaction.submission.findMany({
      where: { userId: targetId, ariSubmissionId: { not: null } },
      select: { id: true },
    });

    const result: BanSummary = {
      creditsRevoked,
      shopOrdersCancelled: cancelled.length,
      giftsCancelled,
      passportOrdersCancelled: passportOrders.count,
      projectsFlagged: flagged.count,
      submissionsToWithdraw: forwarded.map((submission) => submission.id),
    };

    await auditLog(
      {
        entityType: "User",
        entityId: targetId,
        action: "USER_BANNED",
        actor: actor.auditActor,
        actorType: actor.actorType,
        afterValue: withAuditExtra(actor, {
          reason,
          creditsRevoked: result.creditsRevoked,
          shopOrdersCancelled: result.shopOrdersCancelled,
          giftsCancelled: result.giftsCancelled,
          passportOrdersCancelled: result.passportOrdersCancelled,
          projectsFlagged: result.projectsFlagged,
        }),
        description: `Banned user: ${reason}`,
      },
      transaction,
    );

    return result;
  });

  expireExplore();
  await withdrawFromAri(summary.submissionsToWithdraw);
  return summary;
}

async function withdrawFromAri(submissionIds: string[]): Promise<void> {
  if (submissionIds.length === 0) return;
  const { withdrawSubmissionFromReview } = await import("@/lib/review");
  for (const submissionId of submissionIds) {
    try {
      await withdrawSubmissionFromReview(submissionId);
    } catch (err) {
      logger.warn(
        { submissionId, err: err instanceof Error ? err.message : String(err) },
        "ban_ari_withdraw_failed",
      );
    }
  }
}

// lifts access only; revoked credits, cancelled orders and project flags stay for manual review
export async function unbanUser(input: {
  actor: BanActor;
  targetId: string;
}): Promise<void> {
  const target = await prisma.user.findUnique({
    where: { id: input.targetId },
    select: { bannedAt: true },
  });
  if (!target) throw new BanError("That user no longer exists.", "notFound");
  if (!target.bannedAt) throw new BanError("That user is not banned.");

  await prisma.user.update({
    where: { id: input.targetId },
    data: { bannedAt: null, bannedReason: null, bannedById: null },
  });
  await auditLog({
    entityType: "User",
    entityId: input.targetId,
    action: "USER_UNBANNED",
    actor: input.actor.auditActor,
    actorType: input.actor.actorType,
    afterValue: input.actor.auditExtra,
    description: "Lifted ban. Credits, orders and project flags were not restored.",
  });
}
