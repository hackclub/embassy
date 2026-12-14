import { auditLog } from '@/lib/audit';
import { prisma } from '@/lib/prisma';
import { adjustCreditsWithEntry, getBalance } from '@/lib/services/credits.service';

export type GrantStampsResult =
	{ ok: true; duplicate: boolean; balance: number } | { ok: false; error: string };

class BannedRecipientError extends Error {}

export async function grantStamps(input: {
	userId: string;
	amount: number;
	messageKey: string;
	grantedByUserId: string;
	grantedBySlackId: string;
}): Promise<GrantStampsResult> {
	if (!Number.isInteger(input.amount) || input.amount < 1) {
		return { ok: false, error: 'A grant needs at least one stamp.' };
	}
	let duplicate = false;
	try {
		await prisma.$transaction(async (tx) => {
			const holder = await tx.user.findUnique({
				where: { id: input.userId },
				select: { bannedAt: true }
			});
			if (!holder) throw new BannedRecipientError('missing');
			// addCredits skips banned users silently, so refuse up front
			if (holder.bannedAt) throw new BannedRecipientError('banned');
			// the unique message key makes a retried event fail here, before any money moves
			await tx.stampGrant.create({
				data: {
					userId: input.userId,
					amount: input.amount,
					messageKey: input.messageKey,
					grantedBy: input.grantedByUserId
				}
			});
			await adjustCreditsWithEntry(
				input.userId,
				input.amount,
				`${input.grantedByUserId}: Slack stamp grant`,
				tx
			);
			await auditLog(
				{
					entityType: 'User',
					entityId: input.userId,
					action: 'CREDITS_ADJUSTED',
					actor: input.grantedByUserId,
					actorType: 'ADMIN',
					afterValue: {
						amount: input.amount,
						messageKey: input.messageKey,
						source: 'slack'
					},
					description: `+${input.amount} stamps from Slack (${input.grantedBySlackId})`
				},
				tx
			);
		});
	} catch (error) {
		if (error instanceof BannedRecipientError) {
			return {
				ok: false,
				error:
					error.message === 'banned'
						? "That account is banned, so I didn't give any stamps."
						: "I couldn't find that account."
			};
		}
		const code = error instanceof Error ? (error as { code?: string }).code : undefined;
		if (code !== 'P2002') throw error;
		duplicate = true;
	}
	return { ok: true, duplicate, balance: await getBalance(input.userId) };
}
