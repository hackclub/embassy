import { prisma } from '@/lib/prisma';

export type CampaignResults = {
	sent: number;
	pressed: number;
	linkedHackatime: number;
	startedProject: number;
	shipped: number;
	turnedOff: number;
	rewarded: number;
	stamps: number;
};

const noResults: CampaignResults = {
	sent: 0,
	pressed: 0,
	linkedHackatime: 0,
	startedProject: 0,
	shipped: 0,
	turnedOff: 0,
	rewarded: 0,
	stamps: 0
};

// counts only what each person did after their own message
export async function campaignResults(campaignId: string): Promise<CampaignResults> {
	const [row] = await prisma.$queryRaw<CampaignResults[]>`
		SELECT
			count(*)::int AS sent,
			count(d."pressedAt")::int AS pressed,
			count(*) FILTER (WHERE u."hackatimeLinkedAt" > d."sentAt")::int AS "linkedHackatime",
			count(*) FILTER (WHERE EXISTS (
				SELECT 1 FROM "Project" p WHERE p."userId" = u.id AND p."createdAt" > d."sentAt"
			))::int AS "startedProject",
			count(*) FILTER (WHERE EXISTS (
				SELECT 1 FROM "Submission" s WHERE s."userId" = u.id AND s."createdAt" > d."sentAt"
			))::int AS shipped,
			count(*) FILTER (
				WHERE u."slackDmConsent" = 'DENIED' AND u."slackDmConsentAt" > d."sentAt"
			)::int AS "turnedOff",
			count(r.id)::int AS rewarded,
			COALESCE(sum(r.amount), 0)::int AS stamps
		FROM "SlackCampaignDelivery" d
		JOIN "User" u ON u.id = d."userId"
		LEFT JOIN "FirstStampsReward" r ON r."deliveryId" = d.id
		WHERE d."campaignId" = ${campaignId} AND d.status = 'SENT'
	`;
	return row ?? noResults;
}
