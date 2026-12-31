import type { Prisma } from '@/generated/prisma/client';
import { prisma } from '@/lib/prisma';
import type { ShoutoutStore } from './dispatch';

const personSelect = { slackId: true, celebrateInSlack: true, bannedAt: true } as const;

export const prismaShoutoutStore: ShoutoutStore = {
	failStuck: async (claimedBefore) => {
		await prisma.slackShoutout.updateMany({
			where: { status: 'SENDING', claimedAt: { lt: claimedBefore } },
			data: { status: 'FAILED', errorCode: 'stuck_sending' }
		});
	},
	loadDue: (now, limit, kind) =>
		prisma.slackShoutout.findMany({
			where: { kind, status: 'QUEUED', nextAttemptAt: { lte: now } },
			// ships wait for their turn, so the newest goes out while it is still news
			orderBy: { createdAt: kind === 'SHIP' ? 'desc' : 'asc' },
			take: limit
		}),
	lastShipSentAt: async () => {
		const last = await prisma.slackShoutout.findFirst({
			where: { kind: 'SHIP', status: 'SENT', sentAt: { not: null } },
			orderBy: { sentAt: 'desc' },
			select: { sentAt: true }
		});
		return last?.sentAt ?? null;
	},
	expireShips: async (createdBefore) => {
		await prisma.slackShoutout.updateMany({
			where: { kind: 'SHIP', status: 'QUEUED', createdAt: { lt: createdBefore } },
			data: { status: 'SKIPPED' }
		});
	},
	loadShip: async (submissionId) => {
		const lead = await prisma.submission.findUnique({
			where: { id: submissionId },
			select: {
				status: true,
				userId: true,
				projectId: true,
				user: { select: personSelect },
				project: {
					select: {
						title: true,
						description: true,
						demoUrl: true,
						githubUrl: true,
						thumbnailUrl: true,
						deletedAt: true,
						permanentlyRejectedAt: true,
						flaggedAt: true
					}
				}
			}
		});
		if (!lead) return null;
		const teammates = await prisma.submission.findMany({
			where: { teamLeadSubmissionId: submissionId },
			orderBy: { createdAt: 'asc' },
			select: { userId: true, user: { select: personSelect } }
		});
		return {
			status: lead.status,
			projectId: lead.projectId,
			project: lead.project,
			people: [lead, ...teammates].map((row) => ({ userId: row.userId, ...row.user }))
		};
	},
	loadPerson: async (userId) => {
		const user = await prisma.user.findUnique({ where: { id: userId }, select: personSelect });
		return user ? { userId, ...user } : null;
	},
	lastStreakText: async () => {
		const last = await prisma.slackShoutout.findFirst({
			where: { kind: 'STREAK', status: 'SENT' },
			orderBy: { sentAt: 'desc' },
			select: { message: true }
		});
		return (last?.message as { text?: string } | null)?.text ?? null;
	},
	claim: async (id, now) => {
		const claimed = await prisma.slackShoutout.updateMany({
			where: { id, status: 'QUEUED' },
			data: { status: 'SENDING', claimedAt: now }
		});
		return claimed.count === 1;
	},
	skip: async (id) => {
		await prisma.slackShoutout.updateMany({
			where: { id, status: 'QUEUED' },
			data: { status: 'SKIPPED' }
		});
	},
	postpone: async (id, nextAttemptAt) => {
		await prisma.slackShoutout.updateMany({
			where: { id, status: 'QUEUED' },
			data: { nextAttemptAt }
		});
	},
	markSent: async (id, sent) => {
		await prisma.slackShoutout.update({
			where: { id },
			data: {
				status: 'SENT',
				channelId: sent.channelId,
				messageTs: sent.messageTs,
				message: sent.message as unknown as Prisma.InputJsonValue,
				errorCode: null,
				sentAt: sent.sentAt
			}
		});
	},
	markFailed: async (id, errorCode) => {
		await prisma.slackShoutout.update({
			where: { id },
			data: { status: 'FAILED', errorCode }
		});
	},
	requeue: async (id, retry) => {
		await prisma.slackShoutout.update({ where: { id }, data: { status: 'QUEUED', ...retry } });
	}
};
