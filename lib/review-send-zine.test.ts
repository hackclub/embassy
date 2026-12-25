import { beforeEach, describe, expect, mock, test } from 'bun:test';

const base = 'https://cdn.example.test';
process.env.R2_PUBLIC_URL = base;
const zineBy = (uploader: string) =>
	`${base}/zines/${uploader}/${'0'.repeat(32)}.webp`;

const sent: { platform: string; meta: Record<string, unknown> }[] = [];
let zineUrl: string | null;

const row = () => ({
	id: 's1',
	userId: 'mate',
	projectId: 'p1',
	title: 'Fixture',
	status: 'SUBMITTED',
	creditsAwarded: null,
	hackatimeSourceUid: 'uid',
	hackatimeSourceProjects: ['game'],
	hackatimeSourceStartDate: '2026-09-01',
	createdAt: new Date('2026-09-20T00:00:00Z'),
	ariSubmissionId: null,
	reviewPlatform: null,
	user: { email: 'mate@example.test', displayName: 'Mate', slackId: 'U_TEST' },
	project: {
		githubUrl: 'https://example.test/code',
		demoUrl: 'https://example.test/demo',
		thumbnailUrl: 'https://example.test/image',
		flaggedAt: null,
		journalEntries: [],
		zineUrl,
		userId: 'maker',
		members: [{ userId: 'maker' }, { userId: 'mate' }]
	}
});

mock.module('@/lib/prisma', () => ({
	prisma: {
		submission: {
			findMany: async () => [],
			findUnique: async () => row(),
			updateMany: async () => ({ count: 1 })
		}
	}
}));
mock.module('@/lib/repoConflict', () => ({
	findRepoConflictMessage: async () => null
}));
mock.module('@hackclub/ari', () => ({
	AriApiError: class extends Error {},
	Ari: class {
		ships: Record<string, unknown>;
		constructor(options: { baseUrl?: string }) {
			const platform = options.baseUrl ? 'thesis' : 'ari';
			this.ships = {
				create: async (payload: { meta: Record<string, unknown> }) => {
					sent.push({ platform, meta: payload.meta });
					return { id: 'ship-1', status: 'accepted' };
				},
				status: async () => ({ id: 'ship-1', phase: 'review' })
			};
		}
	}
}));

const isolatedModule = './review?isolated=zine';
const { sendSubmissionToReview } = (await import(
	isolatedModule
)) as typeof import('./review');

function configure(thesis: boolean): void {
	process.env.FEATURE_THESIS = thesis ? 'true' : 'false';
	process.env.THESIS_URL = 'https://thesis.example.test';
	process.env.THESIS_PROGRAM_ID = 'thesis-program';
	process.env.THESIS_SIGNING_SECRET = 'thesis-signing';
	process.env.THESIS_WEBHOOK_SECRET = 'thesis-webhook';
	process.env.FEATURE_ARI = 'true';
	process.env.ARI_PROGRAM_ID = 'ari-program';
	process.env.ARI_SIGNING_SECRET = 'ari-signing';
	process.env.ARI_WEBHOOK_SECRET = 'ari-webhook';
}

async function sendWith(url: string | null) {
	zineUrl = url;
	expect((await sendSubmissionToReview('s1')).ok).toBe(true);
	return sent[0]!;
}

beforeEach(() => {
	sent.length = 0;
	configure(true);
});

describe('the zine a ship tells the reviewer about', () => {
	for (const [name, url] of [
		["the owner's upload", zineBy('maker')],
		["a member's upload", zineBy('mate')]
	] as const) {
		test(`${name} is sent, trimmed`, async () => {
			const { platform, meta } = await sendWith(` ${url} `);
			expect(platform).toBe('thesis');
			expect(meta.zine_url).toBe(url);
		});
	}

	for (const [name, url] of [
		['an upload by someone who is no member', zineBy('stranger')],
		['a link from somewhere else', 'https://example.test/z.webp'],
		['no zine', null]
	] as const) {
		test(`${name} leaves the key out`, async () => {
			expect((await sendWith(url)).meta).not.toHaveProperty('zine_url');
		});
	}

	test('ari gets it too', async () => {
		configure(false);
		const { platform, meta } = await sendWith(zineBy('maker'));
		expect(platform).toBe('ari');
		expect(meta.zine_url).toBe(zineBy('maker'));
	});
});
