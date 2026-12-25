import { beforeEach, describe, expect, mock, test } from 'bun:test';
import type { AriWebhookEvent } from '@hackclub/ari';
import type { ReviewSource } from './shared';

type Row = Record<string, unknown> & {
	id: string;
	userId: string;
	status: string;
	aiProject: boolean;
	creditsAwarded: number | null;
};

let rows: Row[];
let hold: boolean;
const paid: Row[] = [];
const seenDeliveries = new Set<string>();

const find = (id: string) => rows.find((row) => row.id === id);

const tx = {
	ariWebhookDelivery: {
		createMany: async ({ data }: { data: Array<{ deliveryId: string }> }) => {
			const key = data.map((entry) => entry.deliveryId).join();
			if (seenDeliveries.has(key)) return { count: 0 };
			seenDeliveries.add(key);
			return { count: 1 };
		}
	},
	auditLog: { findFirst: async () => null },
	submission: {
		findUnique: async ({ where }: { where: { id: string } }) =>
			structuredClone(find(where.id) ?? null),
		findMany: async ({ where }: { where: Record<string, unknown> }) =>
			structuredClone(
				rows.filter((row) =>
					where.userId
						? row.userId === where.userId && row.status === where.status
						: row.teamLeadSubmissionId === where.teamLeadSubmissionId
				)
			),
		update: async ({ where, data }: { where: { id: string }; data: Partial<Row> }) =>
			Object.assign(find(where.id)!, data)
	}
};

mock.module('@/lib/prisma', () => ({
	prisma: {
		...tx,
		user: { findUnique: async () => ({ hackatimeUid: null }) },
		$transaction: async (run: (client: typeof tx) => unknown) => run(tx)
	}
}));
mock.module('@/lib/audit', () => ({ auditLog: async () => {} }));
mock.module('next/cache', () => ({ revalidatePath: () => {} }));
mock.module('@/lib/services/review-notify.service', () => ({
	notifyMakerOfReview: async () => {}
}));
mock.module('@/lib/unified', () => ({ pushFinalSubmission: async () => ({ ok: true }) }));
mock.module('@/lib/services/credits.service', () => ({
	addCredits: async (input: Row) => {
		paid.push(input);
	}
}));
mock.module('@/lib/zineBonus', () => ({
	unmarkedZineNote: '',
	zineBonusFor: async () => false,
	zineLeftUnmarked: async () => false
}));
mock.module('@/lib/shipLinks', () => ({
	publishShipLinks: async () => {},
	takeBackShipLinks: async () => {}
}));
const accounting = await import('@/lib/submission-accounting');
mock.module('@/lib/submission-accounting', () => ({
	...accounting,
	lockSubmissionUser: async () => {},
	assertSubmissionCanBeAwarded: async () => {},
	reverseSubmissionCredits: async () => {}
}));
const cap = await import('@/lib/reshipCap');
mock.module('@/lib/reshipCap', () => ({
	...cap,
	awardHourLimit: async () => {
		if (hold) throw new accounting.SubmissionHeldError('held for an hours check');
		return null;
	},
	recordHoursHold: async () => {}
}));

const { deliverReviewEvent } = await import('./deliver');
const { badgeFacts } = await import('@/lib/profile/badgeFacts');
const { earnedAwardBadges } = await import('@/lib/profile/awardBadges');

const source = {
	platform: 'thesis',
	actor: 'thesis',
	label: 'Thesis',
	log: { warn: () => {}, error: () => {}, info: () => {} }
} as unknown as ReviewSource;

let sequence = 0;
function send(name: string, extra: Record<string, unknown> = {}) {
	sequence += 1;
	const event = {
		event: name,
		id: 'TH-1',
		external_id: 'lead',
		sequence,
		collaborators: [{ email: 'mate@example.test', approved_hours: 2 }],
		review: { approved_hours: 3, note_to_maker: 'nice', fields: [], justification: null },
		...extra
	} as unknown as AriWebhookEvent;
	return deliverReviewEvent(event, `delivery-${sequence}`, source);
}

const approve = (extra: Record<string, unknown> = {}) => send('review.approved', extra);
const claude = async (userId: string) =>
	earnedAwardBadges(await badgeFacts(userId)).includes('claude');

beforeEach(() => {
	hold = false;
	paid.length = 0;
	seenDeliveries.clear();
	const row = {
		projectId: 'p1',
		title: 'Fixture',
		status: 'SUBMITTED',
		creditsAwarded: null,
		hackatimeWaived: true,
		hackatimeHours: 6,
		aiProject: false,
		reviewPlatform: 'thesis',
		reviewSequence: null,
		project: { standoutAt: null }
	};
	rows = [
		{
			...row,
			id: 'lead',
			userId: 'maker',
			ariSubmissionId: 'TH-1',
			teamLeadSubmissionId: null,
			user: { email: 'maker@example.test', slackId: null }
		},
		{
			...row,
			id: 'mateRow',
			userId: 'mate',
			ariSubmissionId: null,
			teamLeadSubmissionId: 'lead',
			user: { email: 'mate@example.test', slackId: null }
		}
	];
});

describe('the ai project label on an approval', () => {
	test('counts for each approved teammate', async () => {
		await approve({ ai_project: true });
		expect(rows.map((row) => [row.status, row.aiProject])).toEqual([
			['ACCEPTED', true],
			['ACCEPTED', true]
		]);
		expect(await claude('maker')).toBe(true);
		expect(await claude('mate')).toBe(true);
	});

	test('leaves the pay the same', async () => {
		await approve();
		const plain = paid.map((entry) => [entry.submissionId, entry.amount]);
		expect(await claude('maker')).toBe(false);
		paid.length = 0;
		for (const row of rows) Object.assign(row, { status: 'SUBMITTED', creditsAwarded: null });
		await approve({ ai_project: true });
		expect(paid.map((entry) => [entry.submissionId, entry.amount])).toEqual(plain);
	});

	test('is kept through an hours hold and counts once paid', async () => {
		hold = true;
		await approve({ ai_project: true });
		expect(rows.map((row) => [row.status, row.aiProject])).toEqual([
			['SUBMITTED', true],
			['SUBMITTED', true]
		]);
		expect(paid).toHaveLength(0);
		expect(await claude('maker')).toBe(false);

		hold = false;
		await approve({ ai_project: true });
		expect(await claude('maker')).toBe(true);
		expect(await claude('mate')).toBe(true);
	});

	test('is removed when the same ship is approved again without it', async () => {
		await approve({ ai_project: true });
		await send('review.requeued');
		await approve();
		expect(rows.map((row) => [row.status, row.aiProject])).toEqual([
			['ACCEPTED', false],
			['ACCEPTED', false]
		]);
		expect(await claude('maker')).toBe(false);
		expect(await claude('mate')).toBe(false);
	});

	test('does not come back with an older delivery that arrives late', async () => {
		await approve({ ai_project: true });
		const old = sequence;
		await send('review.requeued');
		await approve();
		await approve({ ai_project: true, sequence: old });
		expect(rows.map((row) => row.aiProject)).toEqual([false, false]);
		expect(await claude('maker')).toBe(false);
	});

	test('is left alone by an approval without a sequence', async () => {
		rows[0]!.aiProject = true;
		await approve({ sequence: undefined });
		expect(find('lead')!.status).toBe('ACCEPTED');
		expect(find('lead')!.aiProject).toBe(true);
	});

	test('of another submission is never touched', async () => {
		rows.push({ ...rows[0]!, id: 'other', status: 'ACCEPTED', aiProject: true });
		await approve();
		expect(find('other')!.aiProject).toBe(true);
		expect(await claude('maker')).toBe(true);
	});

	test('stops counting when the approval is reverted', async () => {
		await approve({ ai_project: true });
		await send('review.reverted');
		expect(find('lead')!.status).toBe('REJECTED');
		expect(await claude('maker')).toBe(false);
		expect(await claude('mate')).toBe(false);
	});
});
