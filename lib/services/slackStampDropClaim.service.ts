import { auditLog } from '@/lib/audit';
import { prisma } from '@/lib/prisma';
import { adjustCreditsWithEntry } from '@/lib/services/credits.service';

export type StampDropClaimInput = {
  dropId: string;
  slackId: string;
  channelId?: string;
  messageTs?: string;
  now?: Date;
};

export type StampDropClaimOutcome =
  | {
      kind: 'claimed';
      dropId: string;
      amount: number;
      balance: number;
      channelId: string;
      messageTs: string | null;
      winnerSlackId: string;
    }
  | {
      kind: 'alreadyClaimed';
      dropId: string;
      amount: number;
      channelId: string;
      messageTs: string | null;
      winnerSlackId: string | null;
    }
  | { kind: 'unlinked'; dropId: string }
  | { kind: 'banned'; dropId: string }
  | { kind: 'unavailable'; dropId: string };

const claimDropSelect = {
  id: true,
  channelId: true,
  amount: true,
  status: true,
  messageTs: true,
  claimedAt: true,
  claimedBySlackId: true,
} as const;

export async function claimStampDrop(input: StampDropClaimInput): Promise<StampDropClaimOutcome> {
  return prisma.$transaction(async (tx) => {
    const drop = await tx.slackStampDrop.findUnique({
      where: { id: input.dropId },
      select: claimDropSelect,
    });
    if (
      !drop ||
      drop.status !== 'SENT' ||
      (input.channelId && input.channelId !== drop.channelId) ||
      (input.messageTs && input.messageTs !== drop.messageTs)
    ) {
      return { kind: 'unavailable', dropId: input.dropId };
    }

    if (drop.claimedAt || drop.claimedBySlackId) {
      return {
        kind: 'alreadyClaimed',
        dropId: drop.id,
        amount: drop.amount,
        channelId: drop.channelId,
        messageTs: drop.messageTs,
        winnerSlackId: drop.claimedBySlackId,
      };
    }

    const user = await tx.user.findUnique({
      where: { slackId: input.slackId },
      select: { id: true, bannedAt: true },
    });
    if (!user) return { kind: 'unlinked', dropId: drop.id };
    if (user.bannedAt) return { kind: 'banned', dropId: drop.id };

    const claimed = await tx.slackStampDrop.updateMany({
      where: { id: drop.id, status: 'SENT', claimedAt: null },
      data: {
        claimedAt: input.now ?? new Date(),
        claimedByUserId: user.id,
        claimedBySlackId: input.slackId,
      },
    });
    if (claimed.count !== 1) {
      const winner = await tx.slackStampDrop.findUnique({
        where: { id: drop.id },
        select: claimDropSelect,
      });
      return {
        kind: 'alreadyClaimed',
        dropId: drop.id,
        amount: drop.amount,
        channelId: drop.channelId,
        messageTs: drop.messageTs,
        winnerSlackId: winner?.claimedBySlackId ?? null,
      };
    }

    const messageKey = `stamp-drop:${drop.id}`;
    await tx.stampGrant.create({
      data: {
        userId: user.id,
        amount: drop.amount,
        messageKey,
        grantedBy: 'system',
      },
    });
    const adjustment = await adjustCreditsWithEntry(
      user.id,
      drop.amount,
      'system: Slack stamp drop',
      tx,
    );
    await auditLog(
      {
        entityType: 'User',
        entityId: user.id,
        action: 'CREDITS_ADJUSTED',
        actor: 'system',
        actorType: 'SYSTEM',
        afterValue: {
          amount: drop.amount,
          messageKey,
          source: 'slack_stamp_drop',
          dropId: drop.id,
        },
        description: `+${drop.amount} stamps from Slack stamp drop`,
      },
      tx,
    );

    return {
      kind: 'claimed',
      dropId: drop.id,
      amount: drop.amount,
      balance: adjustment.balance,
      channelId: drop.channelId,
      messageTs: drop.messageTs,
      winnerSlackId: input.slackId,
    };
  });
}
