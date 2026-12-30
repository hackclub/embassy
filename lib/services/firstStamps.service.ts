import { auditLog } from '@/lib/audit';
import { createLogger } from '@/lib/logger';
import { prisma } from '@/lib/prisma';
import { adjustCreditsWithEntry } from '@/lib/services/credits.service';
import { sendDirectDm } from '@/lib/services/slack-direct.service';

export const firstStampsAmount = 5;

const rewardLog = createLogger({ component: 'first-stamps' });

type DuePerson = {
	userId: string;
	slackId: string;
	hackatimeUid: string;
	deliveryId: string;
};

function findDuePeople(userId: string | null, limit: number): Promise<DuePerson[]> {
	return prisma.$queryRaw<DuePerson[]>`
		SELECT DISTINCT ON (u.id)
			u.id AS "userId", u."slackId", u."hackatimeUid", d.id AS "deliveryId"
		FROM "SlackCampaignDelivery" d
		JOIN "SlackCampaign" c ON c.id = d."campaignId" AND c."givesFirstStamps"
		JOIN "User" u ON u.id = d."userId"
		WHERE d.status = 'SENT'
			AND NOT d."noReward"
			AND (${userId}::text IS NULL OR u.id = ${userId}::text)
			AND u."bannedAt" IS NULL
			AND u."slackId" IS NOT NULL
			AND u."hackatimeUid" IS NOT NULL
			AND EXISTS (
				SELECT 1 FROM "Project" p
				WHERE p."userId" = u.id AND p."deletedAt" IS NULL AND p."createdAt" > d."sentAt"
			)
			AND NOT EXISTS (
				SELECT 1 FROM "FirstStampsReward" r
				WHERE r."userId" = u.id OR r."hackatimeUid" = u."hackatimeUid"
			)
		ORDER BY u.id, d."sentAt"
		LIMIT ${limit}
	`;
}

function isDuplicate(error: unknown): boolean {
	return (error as { code?: string } | null)?.code === 'P2002';
}

async function payPerson(person: DuePerson): Promise<boolean> {
	try {
		await prisma.$transaction(async (tx) => {
			// the unique user and hackatime account make a second payment fail before any stamps move
			await tx.firstStampsReward.create({
				data: {
					userId: person.userId,
					hackatimeUid: person.hackatimeUid,
					deliveryId: person.deliveryId,
					amount: firstStampsAmount
				}
			});
			await adjustCreditsWithEntry(
				person.userId,
				firstStampsAmount,
				'Linked Hackatime and started a project',
				tx
			);
			await auditLog(
				{
					entityType: 'User',
					entityId: person.userId,
					action: 'CREDITS_ADJUSTED',
					actor: 'system',
					actorType: 'SYSTEM',
					afterValue: { amount: firstStampsAmount, source: 'firstStamps' },
					description: `+${firstStampsAmount} stamps for a first project`
				},
				tx
			);
		});
	} catch (error) {
		if (isDuplicate(error)) return false;
		throw error;
	}
	return true;
}

async function tellPerson(person: DuePerson): Promise<void> {
	await sendDirectDm({
		slackId: person.slackId,
		message: `you got ${firstStampsAmount} stamps! ship your project to earn more.`
	});
}

async function payAll(people: DuePerson[]): Promise<number> {
	let paid = 0;
	for (const person of people) {
		try {
			if (!(await payPerson(person))) continue;
			paid += 1;
			await tellPerson(person);
		} catch (error) {
			rewardLog.error({ err: error, userId: person.userId }, 'first stamps step failed');
		}
	}
	return paid;
}

export async function payFirstStamps(userId: string): Promise<number> {
	try {
		return await payAll(await findDuePeople(userId, 1));
	} catch (error) {
		// the slack job looks for unpaid people again, so making a project never fails over this
		rewardLog.error({ err: error, userId }, 'could not check first stamps');
		return 0;
	}
}

export async function payMissedFirstStamps(limit = 100): Promise<number> {
	return payAll(await findDuePeople(null, limit));
}
